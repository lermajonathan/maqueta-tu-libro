import { strToU8, unzipSync, zipSync } from 'fflate'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { makeBook, Trouble, type Settings } from '../src/engine'

const SETTINGS: Settings = { size: 'a5', title: '', author: '', credits: '', notChapters: [] }
const WORD = new File([new Uint8Array([80, 75, 3, 4])], 'la-casa.docx')
const BOOK = { title: 'La casa', author: 'Nora', pages: 20, chapters: [{ title: 'Uno', page: 5 }], warnings: [], pdf: btoa('%PDF') }
const answer = (status: number, body: unknown, headers = {}) => new Response(JSON.stringify(body), { status, headers })

const send = vi.fn<typeof fetch>()
beforeEach(() => { vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 50 }); vi.stubGlobal('fetch', send) })
afterEach(() => { vi.useRealTimers(); send.mockReset() })

const codeOf = (promise: Promise<unknown>) => promise.then(() => 'no trouble', (error) => (error instanceof Trouble ? error.code : `not a Trouble: ${error}`))

test('sends the Word inside the body, never in the address', async () => {
  send.mockResolvedValue(answer(200, BOOK))
  await makeBook(WORD, { ...SETTINGS, title: 'Secreto' })
  const [address, request] = send.mock.calls[0]!
  expect(address).toBe('/api/book')
  expect(JSON.parse(request!.body as string)).toEqual({ docx: 'UEsDBA==', settings: { ...SETTINGS, title: 'Secreto' } })
})

test('gives back the book with its PDF as bytes', async () => {
  send.mockResolvedValue(answer(200, BOOK))
  const book = await makeBook(WORD, SETTINGS)
  expect(new TextDecoder().decode(book.pdf)).toBe('%PDF')
  expect(book.pages).toBe(20)
})

test.each([[422, 'not-word'], [422, 'damaged'], [422, 'empty'], [413, 'too-large'], [504, 'too-slow'], [500, 'failed'], [400, 'bad-request']])('a %i with "%s" is a trouble with that name', async (status, code) => {
  send.mockResolvedValue(answer(status, { error: code }))
  expect(await codeOf(makeBook(WORD, SETTINGS))).toBe(code)
})

test('an answer that is not from the engine counts as a failure', async () => {
  send.mockResolvedValue(new Response('<h1>Bad gateway</h1>', { status: 502 }))
  expect(await codeOf(makeBook(WORD, SETTINGS))).toBe('failed')
})

test('the pictures of the Word never leave the browser, and the book says how many there were', async () => {
  send.mockResolvedValue(answer(200, BOOK))
  const illustrated = new File([zipSync({ 'word/document.xml': strToU8('texto'), 'word/media/image1.png': new Uint8Array(900) }) as BlobPart], 'x.docx')
  const book = await makeBook(illustrated, SETTINGS)
  const { docx } = JSON.parse(send.mock.calls[0]![1]!.body as string)
  expect(Object.keys(unzipSync(Uint8Array.from(atob(docx), (c) => c.charCodeAt(0))))).toEqual(['word/document.xml'])
  expect(book.pictures).toBe(1)
})

test('a text that does not fit in one request is refused before sending it', async () => {
  const endless = new File([new Uint8Array(3_500_000)], 'x.docx')
  expect(await codeOf(makeBook(endless, SETTINGS))).toBe('too-large')
  expect(send).not.toHaveBeenCalled()
})

test('a 413 from whoever stands before the server is also "too large"', async () => {
  send.mockResolvedValue(new Response('FUNCTION_PAYLOAD_TOO_LARGE', { status: 413 }))
  expect(await codeOf(makeBook(WORD, SETTINGS))).toBe('too-large')
})

test('without a connection it says so', async () => {
  send.mockRejectedValue(new TypeError('Failed to fetch'))
  expect(await codeOf(makeBook(WORD, SETTINGS))).toBe('offline')
})

test('when every seat is taken it waits what the server asks and tries again', async () => {
  send.mockResolvedValueOnce(answer(503, { error: 'busy' }, { 'Retry-After': '15' })).mockResolvedValueOnce(answer(200, BOOK))
  const made = makeBook(WORD, SETTINGS)
  await vi.advanceTimersByTimeAsync(14_000)
  expect(send).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(2_000)
  expect((await made).pages).toBe(20)
})

test('it does not wait for ever', async () => {
  send.mockImplementation(async () => answer(503, { error: 'busy' }, { 'Retry-After': '1' }))
  const code = codeOf(makeBook(WORD, SETTINGS))
  await vi.advanceTimersByTimeAsync(10_000)
  expect(await code).toBe('busy')
  expect(send).toHaveBeenCalledTimes(4)
})

test('a file that the browser can no longer read is explained', async () => {
  const gone = new File(['x'], 'x.docx')
  gone.arrayBuffer = () => Promise.reject(new DOMException('gone', 'NotReadableError'))
  expect(await codeOf(makeBook(gone, SETTINGS))).toBe('unreadable')
})
