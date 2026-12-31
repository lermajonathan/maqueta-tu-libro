import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { isOutdated } from '../src/version'

const page = (script: string) => `<!doctype html><head><script src="/theme.js"></script><script type="module" crossorigin src="${script}"></script></head>`
const serverSends = (body: string, status = 200) => vi.stubGlobal('fetch', vi.fn(async () => new Response(body, { status })))

beforeEach(() => { document.head.innerHTML = page('/assets/index-OLD.js') })
afterEach(() => { vi.unstubAllGlobals(); document.head.innerHTML = '' })

test('the page is outdated when the server sends another program', async () => {
  serverSends(page('/assets/index-NEW.js'))
  expect(await isOutdated()).toBe(true)
  expect(fetch).toHaveBeenCalledWith('/', { cache: 'no-store' })
})

test('the same program is the same version', async () => {
  serverSends(page('/assets/index-OLD.js'))
  expect(await isOutdated()).toBe(false)
})

test.each([['an error', page('/assets/index-NEW.js'), 503], ['a page that is not ours', '<h1>Conéctate al wifi</h1>', 200]])('%s is not a new version', async (_, body, status) => {
  serverSends(body, status)
  expect(await isOutdated()).toBe(false)
})

test('without a connection nothing happens', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline') }))
  expect(await isOutdated()).toBe(false)
})
