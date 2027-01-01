import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

/** A Word with real footnotes and three chapters, made by the same helper as the tests of the engine. */
const word = () => execFileSync(process.env.PYTHON ?? 'python', ['-c', 'import sys; sys.path.insert(0, "../tests"); from manuscripts import novel; sys.stdout.buffer.write(novel(3, 30))'])
const FILE = { name: 'la-casa-del-faro.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: word() }

/** A long novel of 12 MB: two photographs and a lot of text. */
const HEAVY = { ...FILE, name: 'con-fotos.docx', buffer: execFileSync(process.env.PYTHON ?? 'python', ['-c', `
import io, os, sys, zipfile
sys.path.insert(0, "../tests")
from manuscripts import novel
whole = io.BytesIO(novel(12, 60))
with zipfile.ZipFile(whole, "a") as word:
    for n in (1, 2): word.writestr(f"word/media/image{n}.png", os.urandom(6_000_000))
sys.stdout.buffer.write(whole.getvalue())`], { maxBuffer: 50_000_000 }) }

/** What most people have: chapters, and no title in the Word. */
const UNTITLED = { ...FILE, buffer: execFileSync(process.env.PYTHON ?? 'python', ['-c', 'import sys; sys.path.insert(0, "../tests"); from manuscripts import from_markdown, paragraph; sys.stdout.buffer.write(from_markdown("\\n\\n".join(["# La casa"] + [paragraph(n, 5) for n in range(12)])))']) }

const title = (page: Page, name: string) => expect(page.getByRole('heading', { level: 1, name })).toBeVisible({ timeout: 30_000 })
async function review(page: Page) {
  await page.goto('/')
  await page.setInputFiles('input[type=file]', FILE)
  await title(page, 'Así se ve tu libro')
}
async function finish(page: Page) {
  await page.getByRole('button', { name: 'Crear el PDF' }).click()
  await title(page, 'Tu libro está listo')
}
/** Share of light and of dark pixels in the page that is shown. */
const inkOf = (page: Page, name: string) => page.getByRole('img', { name, exact: true }).evaluate((element) => {
  const canvas = element as HTMLCanvasElement
  const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
  let light = 0, dark = 0
  for (let at = 0; at < data.length; at += 4) { if (data[at + 3] === 0) continue; if (data[at]! > 240) light++; else if (data[at]! < 90) dark++ } // transparent: not drawn yet
  return { light: light / (data.length / 4), dark: dark / (data.length / 4) }
})

let complaints: string[]
test.beforeEach(({ page }) => {
  complaints = []
  page.on('console', (message) => { if (['error', 'warning'].includes(message.type()) && !message.text().includes('willReadFrequently')) complaints.push(message.text()) }) // but for the one that these tests provoke when they look at the ink
  page.on('pageerror', (error) => complaints.push(error.message))
})
test.afterEach(() => expect(complaints, 'the browser complained').toEqual([]))

test('from a Word to a PDF, talking only to this server', async ({ page, baseURL }) => {
  const elsewhere: string[] = []
  page.on('request', (request) => { if (!/^(blob|data):/.test(request.url()) && !request.url().startsWith(baseURL!)) elsewhere.push(request.url()) })
  await review(page)
  await finish(page)
  const saving = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Descargar el PDF' }).click()
  const saved = await saving
  expect(saved.suggestedFilename()).toBe('La casa del faro, interior.pdf')
  expect(readFileSync(await saved.path()).subarray(0, 8).toString()).toBe('%PDF-1.6')
  expect(elsewhere).toEqual([])
})

test('the pictures of a heavy Word never leave the browser', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('region', { name: 'Sube tu Word sin imágenes' })).toBeInViewport()
  const sent = page.waitForRequest('**/api/book')
  await page.setInputFiles('input[type=file]', HEAVY)
  expect(HEAVY.buffer.length).toBeGreaterThan(12_000_000)
  expect((await sent).postDataBuffer()!.length).toBeLessThan(500_000)
  await title(page, 'Así se ve tu libro')
  await expect(page.getByText(/Quitamos 2 imágenes de tu Word/)).toBeVisible()
})

test('the pages on screen are ink on paper, in the light and in the dark', async ({ page }) => {
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme })
    await review(page)
    await page.getByRole('button', { name: /^Ver Capítulo de prueba 2/ }).click()
    const shown = (await page.locator('.where').textContent())!.match(/\d+/g)!
    const name = `Página ${shown.length === 3 ? shown[1] : shown[0]}`
    await expect.poll(async () => (await inkOf(page, name)).light).toBeGreaterThan(0.6)
    expect((await inkOf(page, name)).dark).toBeGreaterThan(0.005)
    page.once('dialog', (dialog) => dialog.accept())
  }
})

test('the page on screen is cut where the printer cuts', async ({ page }) => {
  await review(page)
  const ratio = () => page.getByRole('img', { name: 'Página 1', exact: true }).evaluate((c) => (c as HTMLCanvasElement).height / (c as HTMLCanvasElement).width)
  await expect.poll(ratio).toBeCloseTo(210 / 148, 2)
  await page.getByRole('radio', { name: /Grande/ }).check({ force: true })
  await expect.poll(ratio, { timeout: 20_000 }).toBeCloseTo(240 / 170, 2)
})

test('a Word without a title never opens on an empty page', async ({ page }, { project }) => {
  await page.goto('/')
  await page.setInputFiles('input[type=file]', UNTITLED)
  await title(page, 'Así se ve tu libro')
  await expect(page.locator('.where')).toHaveText(project.name === 'phone' ? /^Página 3 de/ : /^Páginas 2 y 3 de/)
  await expect.poll(async () => (await inkOf(page, 'Página 3')).dark).toBeGreaterThan(0.005)
})

test('a page that stands alone is in the middle, not to one side', async ({ page }, { project }) => {
  test.skip(project.name !== 'wide')
  await review(page)
  const middle = async (name: string) => { const box = (await page.getByRole('img', { name, exact: true }).boundingBox())!; return { at: box.x + box.width / 2, width: box.width } }
  const desk = (await page.locator('.desk').boundingBox())!
  const alone = await middle('Página 1')
  expect(Math.abs(alone.at - (desk.x + desk.width / 2))).toBeLessThan(2)
  await page.getByRole('button', { name: 'Páginas siguientes' }).click()
  expect(Math.abs((await middle('Página 2')).width - alone.width)).toBeLessThan(2) // the same size as in the open book
})

/** From now on the server answers with a page that names another program, but for the navigations: those still work. */
const publish = (page: Page) => page.route((url) => url.pathname === '/', async (route) => {
  if (route.request().isNavigationRequest()) return route.continue()
  const answer = await route.fetch()
  await route.fulfill({ response: answer, body: (await answer.text()).replace(/index-[\w-]+\.js/, 'index-NEW.js') })
})
const comeBack = (page: Page) => page.evaluate(() => { window.dispatchEvent(new Event('focus')) })

test('a page that was left open changes to the new version by itself', async ({ page }) => {
  await page.goto('/')
  const visits: string[] = []
  page.on('request', (request) => { if (request.isNavigationRequest()) visits.push(request.url()) })
  const asked = page.waitForResponse((answer) => new URL(answer.url()).pathname === '/')
  await comeBack(page)
  await asked
  expect(visits).toEqual([]) // the same version: nothing changes
  await publish(page)
  await comeBack(page)
  await expect.poll(() => visits.length).toBe(1)
  await title(page, 'Sube tu Word y llévate la maqueta de tu libro lista para impresión')
})

test('with a book open, the new version waits for the person', async ({ page }) => {
  await review(page)
  await publish(page)
  await page.getByRole('link', { name: 'Cambiar archivo' }).click()
  await expect(page.getByText('Hay una versión nueva de esta página')).toBeVisible()
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])
  await page.getByRole('link', { name: 'Volver a tu libro' }).click()
  await title(page, 'Así se ve tu libro')
})

test('nothing is stored in the browser but the theme', async ({ page, context }) => {
  await review(page)
  await finish(page)
  expect(await context.cookies()).toEqual([])
  const stored = await page.evaluate(async () => ({ local: Object.keys(localStorage), session: Object.keys(sessionStorage), bases: (await indexedDB.databases()).length, caches: (await caches.keys()).length }))
  expect(stored).toEqual({ local: stored.local.filter((key) => key.startsWith('maqueta-theme')), session: [], bases: 0, caches: 0 })
})

test('no screen is wider than the window, and every target can be touched', async ({ page }) => {
  const check = async () => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
    const small = await page.locator('button:visible, input:not([type=file]):visible').evaluateAll((all) => all.map((e) => ({ box: (e.closest('label') ?? e).getBoundingClientRect(), text: e.textContent || e.getAttribute('aria-label') })).filter(({ box }) => box.height < 43.5 || box.width < 24).map(({ box, text }) => `${text} ${box.width}×${box.height}`))
    expect(small).toEqual([])
  }
  await page.goto('/'); await check()
  await review(page); await check()
  await finish(page); await check()
})

test('the header of a phone takes at most two rows', async ({ page }, { project }) => {
  test.skip(project.name !== 'phone')
  await review(page)
  expect((await page.getByRole('banner').boundingBox())!.height).toBeLessThan(130)
})

test('on a phone the theme is chosen from a menu in the header, on every screen', async ({ page }, { project }) => {
  test.skip(project.name !== 'phone')
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto('/')
  const header = page.getByRole('banner')
  const root = page.locator('html')
  await expect(page.getByRole('contentinfo').getByRole('radio')).toHaveCount(0)
  await expect(header.getByText('Maqueta tu libro')).toBeInViewport()

  await header.getByRole('button', { name: 'Tema: Sistema' }).tap()
  const panel = page.getByRole('dialog', { name: 'Tema' })
  await expect(panel.getByRole('radio', { name: 'Sistema' })).toBeChecked()
  const box = (await panel.boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(8)
  expect(box.x + box.width).toBeLessThanOrEqual(390 - 8)

  await panel.getByText('Oscuro').tap()
  await expect(root).toHaveAttribute('data-theme', 'dark')
  await expect(panel).toBeHidden()
  await expect(header.getByRole('button', { name: 'Tema: Oscuro' })).toBeFocused()

  await header.getByRole('button', { name: 'Tema: Oscuro' }).tap()
  await panel.getByText('Oscuro').tap() // the one already chosen closes it too
  await expect(panel).toBeHidden()

  await header.getByRole('button', { name: 'Tema: Oscuro' }).tap()
  await page.keyboard.press('Escape')
  await expect(panel).toBeHidden()

  await review(page)
  await expect(header.getByRole('button', { name: 'Tema: Oscuro' })).toBeInViewport()
  await finish(page)
  await expect(header.getByRole('button', { name: 'Tema: Oscuro' })).toBeInViewport()
})

test('the arrows try each theme without closing the menu', async ({ page }, { project }) => {
  test.skip(project.name !== 'phone')
  await page.goto('/')
  await page.getByRole('button', { name: 'Tema: Sistema' }).focus()
  await page.keyboard.press('Enter')
  const panel = page.getByRole('dialog', { name: 'Tema' })
  await panel.getByRole('radio', { name: 'Claro' }).focus()
  await page.keyboard.press('ArrowDown')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(panel).toBeVisible()
})

test('all of it can be done with the keyboard', async ({ page }, { project }) => {
  test.skip(project.name !== 'wide')
  await review(page)
  const reach = async (name: RegExp) => {
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press('Tab')
      if (name.test(await page.evaluate(() => (document.activeElement as HTMLElement).ariaLabel || document.activeElement!.textContent || ''))) return
    }
    throw new Error(`The keyboard did not reach ${name}`)
  }
  await reach(/^Páginas siguientes$/)
  await page.keyboard.press('Enter')
  await expect(page.getByText('Páginas 2 y 3 de')).toBeVisible()
  await reach(/^Ver Capítulo de prueba 3/)
  await page.keyboard.press('Enter')
  await expect(page.getByText('Páginas 2 y 3 de')).toBeHidden()
  await page.keyboard.press('Control+Home')
  await page.evaluate(() => (document.activeElement as HTMLElement).blur())
  await reach(/^Crear el PDF/)
  await page.keyboard.press('Enter')
  await title(page, 'Tu libro está listo')
})

for (const colorScheme of ['light', 'dark'] as const) for (const contrast of ['no-preference', 'more'] as const) {
  test(`axe finds nothing: ${colorScheme}, contrast ${contrast}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme, contrast, reducedMotion: 'reduce' })
    const check = async () => expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze()).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' | ')}`)).toEqual([])
    await page.goto('/'); await check()
    if ((page.viewportSize()!.width) < 720) { await page.getByRole('button', { name: /^Tema: / }).click(); await check(); await page.keyboard.press('Escape') }
    await page.setInputFiles('input[type=file]', { name: 'falso.docx', mimeType: FILE.mimeType, buffer: Buffer.from('no') })
    await expect(page.getByRole('alert')).toBeVisible()
    complaints = [] // the browser writes the 422 of the server in its console
    await check()
    await review(page); await check()
    await finish(page); await check()
  })
}
