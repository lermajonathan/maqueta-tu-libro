import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createBookmaker, FIRST_SETTINGS, type Bookmaker } from '../src/bookmaker'
import { Trouble, type Book, type Settings } from '../src/engine'

const WORD = new File(['x'], 'la-casa.docx')
const book = (title = 'La casa', author = 'Nora'): Book => ({ title, author, pages: 20, chapters: [], warnings: [], pictures: 0, pdf: new Uint8Array() })

/** An engine whose books are finished by hand. */
function engine() {
  const orders: { file: File; settings: Settings; finish: (b?: Book) => Promise<void>; fail: (code: 'busy' | 'too-slow' | 'not-word') => Promise<void> }[] = []
  const make = (file: File, settings: Settings) => new Promise<Book>((done, fail) => {
    orders.push({ file, settings, finish: async (b = book()) => { done(b); await vi.advanceTimersByTimeAsync(0) }, fail: async (code) => { fail(new Trouble(code)); await vi.advanceTimersByTimeAsync(0) } })
  })
  return { orders, make }
}

let desk: ReturnType<typeof engine>, maker: Bookmaker
beforeEach(() => { vi.useFakeTimers(); desk = engine(); maker = createBookmaker(desk.make, 500) })
afterEach(() => vi.useRealTimers())

test('starts with nothing', () => {
  expect(maker.state()).toEqual({ file: null, settings: FIRST_SETTINGS, fromWord: { title: '', author: '' }, book: null, working: false, trouble: null })
})

test('a Word is made into a book at once, and its title and author fill the fields', async () => {
  maker.open(WORD)
  expect(maker.state().working).toBe(true)
  await desk.orders[0]!.finish()
  expect(maker.state()).toMatchObject({ working: false, settings: { title: 'La casa', author: 'Nora' }, book: { pages: 20 } })
})

test('changes made one after another are sent once, when the person stops', async () => {
  maker.open(WORD); await desk.orders[0]!.finish()
  maker.change({ title: 'L' }); vi.advanceTimersByTime(300)
  maker.change({ title: 'La' }); vi.advanceTimersByTime(300)
  expect(desk.orders).toHaveLength(1)
  expect(maker.state().working).toBe(true) // what is on screen no longer matches the fields
  vi.advanceTimersByTime(200)
  expect(desk.orders).toHaveLength(2)
  expect(desk.orders[1]!.settings.title).toBe('La')
})

test('there is never more than one book of the same person being made', async () => {
  maker.open(WORD); await desk.orders[0]!.finish()
  maker.change({ size: 'novel' }); vi.advanceTimersByTime(500)
  maker.change({ size: 'large' }); vi.advanceTimersByTime(5000)
  expect(desk.orders).toHaveLength(2)
  await desk.orders[1]!.finish()
  expect(maker.state().working).toBe(true)
  expect(desk.orders).toHaveLength(3)
  expect(desk.orders[2]!.settings.size).toBe('large')
  await desk.orders[2]!.finish()
  expect(maker.state().working).toBe(false)
})

test('a book that was made later does not overwrite what the person wrote', async () => {
  maker.open(WORD); await desk.orders[0]!.finish()
  maker.change({ title: '' }); vi.advanceTimersByTime(500)
  await desk.orders[1]!.finish()
  expect(maker.state().settings.title).toBe('')
})

test('when a change fails, the last good book stays and the change can be tried again', async () => {
  maker.open(WORD); await desk.orders[0]!.finish()
  maker.change({ size: 'large' }); vi.advanceTimersByTime(500)
  await desk.orders[1]!.fail('busy')
  expect(maker.state()).toMatchObject({ trouble: 'busy', working: false, book: { pages: 20 }, settings: { size: 'large' } })
  maker.retry()
  expect(maker.state()).toMatchObject({ trouble: null, working: true })
  expect(desk.orders[2]!.settings.size).toBe('large')
})

test('a Word that cannot be read leaves its name and its trouble', async () => {
  maker.open(WORD); await desk.orders[0]!.fail('not-word')
  expect(maker.state()).toMatchObject({ file: WORD, book: null, trouble: 'not-word', working: false })
})

test('another Word starts from zero, and the book of the first one is ignored', async () => {
  const other = new File(['y'], 'otro.docx')
  maker.open(WORD)
  maker.open(other)
  await desk.orders[0]!.finish(book('Vieja'))
  expect(maker.state().book).toBeNull()
  expect(desk.orders[1]!.file).toBe(other)
  await desk.orders[1]!.finish(book('Nueva'))
  expect(maker.state()).toMatchObject({ file: other, settings: { title: 'Nueva' } })
})

test('closing forgets the Word, the book and the settings', async () => {
  maker.open(WORD); await desk.orders[0]!.finish()
  maker.change({ title: 'x' })
  maker.close(); vi.advanceTimersByTime(5000)
  expect(maker.state()).toEqual({ file: null, settings: FIRST_SETTINGS, fromWord: { title: '', author: '' }, book: null, working: false, trouble: null })
  expect(desk.orders).toHaveLength(1)
})

test('whoever listens hears every change', () => {
  const heard = vi.fn()
  const stop = maker.subscribe(heard)
  maker.open(WORD)
  expect(heard).toHaveBeenCalled()
  stop(); heard.mockClear(); maker.close()
  expect(heard).not.toHaveBeenCalled()
})
