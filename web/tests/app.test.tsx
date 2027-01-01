import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { App } from '../src/app'
import { createBookmaker, FIRST_SETTINGS, type Bookmaker } from '../src/bookmaker'
import { Trouble, type Book, type Settings, type TroubleCode } from '../src/engine'

const WORD = new File(['x'], 'la-casa-del-faro.docx')
const CHAPTERS = [{ title: 'La casa', page: 5 }, { title: 'La llave', page: 15 }, { title: 'Punta Sorda', page: 41 }]
const BOOK: Book = { title: 'La casa del faro', author: 'Nora Villalba', pages: 124, chapters: CHAPTERS, warnings: [], pictures: 0, pdf: new Uint8Array([1]) }

const make = vi.fn<(file: File, settings: Settings) => Promise<Book>>()
const draw = vi.fn(async () => {})
const openPdf = async () => ({ ratio: 1.4, draw, close: () => {} })
const isOutdated = vi.fn(async () => false), reload = vi.fn()
let maker: Bookmaker

/** Answers like the engine: what was unchecked comes back without a page. */
const engineAnswer = async (_: File, s: Settings): Promise<Book> => ({
  ...BOOK, title: s.title || BOOK.title, author: s.author || BOOK.author,
  chapters: CHAPTERS.map((c, n) => ({ ...c, page: s.notChapters.includes(n) ? null : c.page })),
})

beforeEach(() => { make.mockReset().mockImplementation(engineAnswer); draw.mockClear(); isOutdated.mockReset().mockResolvedValue(false); reload.mockReset(); vi.spyOn(document, 'hasFocus').mockReturnValue(true); location.hash = '' })
afterEach(() => vi.restoreAllMocks())

function visit() {
  maker = createBookmaker(make, 0)
  render(<App maker={maker} openPdf={openPdf} version={{ isOutdated, reload }} />)
  return userEvent.setup({ applyAccept: false })
}
const title = (name: string) => screen.findByRole('heading', { level: 1, name })
const chooser = () => screen.getByLabelText(/Tu manuscrito/, { selector: 'input' })
async function review() {
  const user = visit()
  await user.upload(chooser(), WORD)
  await title('Así se ve tu libro')
  return user
}
async function finished() {
  const user = await review()
  await user.click(screen.getByRole('button', { name: 'Crear el PDF' }))
  await title('Tu libro está listo')
  return user
}

// ── Upload ──────────────────────────────────────────────────────────────────────────────────────────

test('before choosing a file, the person knows what happens with it', () => {
  visit()
  expect(screen.getByRole('heading', { name: 'Tu manuscrito es solo tuyo' })).toBeVisible()
  expect(screen.getByText(/No guardamos, no analizamos y no usamos tu información para nada/)).toBeVisible()
  expect(screen.getByRole('link', { name: /^Visita el repositorio público/ })).toHaveAttribute('href', 'https://github.com/lermajonathan/maqueta-tu-libro')
})

test('it is said from the start that the Word goes without pictures, and what happens if it has them', () => {
  visit()
  const notice = screen.getByRole('region', { name: 'Sube tu Word sin imágenes' })
  expect(notice).toHaveTextContent(/El libro solo lleva texto/)
  expect(notice).toHaveTextContent(/las quitamos en tu navegador, antes de enviarlo/)
  expect(chooser()).toHaveAccessibleDescription(/sin imágenes/)
  expect(notice.compareDocumentPosition(chooser()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})

test('choosing a Word is enough: the book is made and shown', async () => {
  await review()
  expect(make).toHaveBeenCalledWith(WORD, FIRST_SETTINGS)
  expect(document.title).toMatch(/^Así se ve tu libro/)
  expect(await title('Así se ve tu libro')).toHaveFocus()
})

test('while the book is made it says so, and it can be stopped', async () => {
  make.mockReturnValue(new Promise(() => {}))
  const user = visit()
  await user.upload(chooser(), WORD)
  expect(screen.getByRole('heading', { name: 'Componiendo tu libro' })).toHaveFocus()
  expect(screen.queryByLabelText(/Tu manuscrito/, { selector: 'input' })).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Cancelar' }))
  expect(chooser()).toBeInTheDocument()
  expect(maker.state().file).toBeNull()
})

test('a file that is not a .docx is refused before sending it, and says how to fix it', async () => {
  const user = visit()
  await user.upload(chooser(), new File(['x'], 'novela.doc'))
  expect(screen.getByText(/novela\.doc no es un Word actual.*guárdalo como \.docx/)).toBeVisible()
  expect(make).not.toHaveBeenCalled()
})

test('a file over 100 MB is refused before sending it', async () => {
  const user = visit()
  const heavy = new File(['x'], 'pesado.docx')
  Object.defineProperty(heavy, 'size', { value: 101 * 1024 * 1024 })
  await user.upload(chooser(), heavy)
  expect(screen.getByText(/pesado\.docx pesa más de/)).toBeVisible()
  expect(make).not.toHaveBeenCalled()
})

const EXPLAINED: [TroubleCode, RegExp, boolean][] = [
  ['not-word', /no es un Word/, false], ['damaged', /está dañado/, false], ['empty', /no tiene texto/, false], ['too-large', /demasiado largo/, false],
  ['unreadable', /No pudimos leer/, false], ['too-slow', /tardó demasiado/, true], ['busy', /otros libros/, true], ['offline', /No hay conexión/, true],
  ['failed', /No pudimos componer/, true], ['bad-request', /No pudimos componer/, true],
]
test.each(EXPLAINED)('the trouble "%s" is explained, with a way out', async (code, words, again) => {
  make.mockRejectedValueOnce(new Trouble(code))
  const user = visit()
  await user.upload(chooser(), WORD)
  const alert = await screen.findByRole('alert')
  expect(alert).toHaveTextContent(words)
  expect(alert).not.toHaveTextContent(code)
  expect(chooser()).toBeInTheDocument()
  const retry = within(alert).queryByRole('button', { name: 'Volver a intentar' })
  expect(Boolean(retry)).toBe(again)
  if (retry) { await user.click(retry); await title('Así se ve tu libro') }
})

// ── Review ──────────────────────────────────────────────────────────────────────────────────────────

test('the book opens at its first page and its pages can be turned', async () => {
  const user = await review()
  expect(screen.getByText('Página 1 de 124')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Páginas anteriores' })).toBeDisabled()
  await user.click(screen.getByRole('button', { name: 'Páginas siguientes' }))
  expect(screen.getByText('Páginas 2 y 3 de 124')).toBeInTheDocument()
  expect(screen.getByRole('img', { name: 'Página 3' })).toBeInTheDocument()
  await waitFor(() => expect(draw).toHaveBeenCalledWith(3, expect.any(HTMLCanvasElement), expect.anything()))
})

const untitled = async (_: File, s: Settings): Promise<Book> => ({ ...BOOK, title: s.title, author: s.author, chapters: [{ title: 'La casa', page: 3 }, { title: 'La llave', page: 15 }] })

test('without a title the first page is empty, so the book opens where its text begins', async () => {
  make.mockImplementation(untitled)
  const user = await review()
  expect(screen.getByText('Páginas 2 y 3 de 124')).toBeInTheDocument()
  expect(screen.queryByText(/página 1 está vacía/)).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Páginas anteriores' }))
  expect(screen.getByText('Página 1 de 124')).toBeInTheDocument()
  expect(screen.getByText('La página 1 está vacía porque falta el título.')).toBeVisible()
  await user.type(screen.getByLabelText('Título'), 'La llave')
  await waitFor(() => expect(screen.queryByText(/página 1 está vacía/)).toBeNull())
})

test('without a title the finished book shows a page with text, not an empty one', async () => {
  make.mockImplementation(untitled)
  await finished()
  expect(screen.getByRole('img', { name: 'Página 3 del libro' })).toBeInTheDocument()
})

test('the fields bring what the Word says, and what is written there goes into the book', async () => {
  const user = await review()
  const name = screen.getByLabelText('Título')
  expect(name).toHaveValue('La casa del faro')
  expect(screen.getByLabelText('Autora o autor')).toHaveValue('Nora Villalba')
  await user.clear(name); await user.type(name, 'Once inviernos')
  await user.type(screen.getByLabelText(/Créditos/), '© 2027')
  await user.click(screen.getByRole('radio', { name: /Novela/ }))
  await waitFor(() => expect(make).toHaveBeenLastCalledWith(WORD, { size: 'novel', title: 'Once inviernos', author: 'Nora Villalba', credits: '© 2027', notChapters: [] }))
})

test('an empty title says that the one in the Word will be used', async () => {
  const user = await review()
  await user.clear(screen.getByLabelText('Título'))
  expect(screen.getByLabelText('Título')).toHaveAccessibleDescription(/se usa el del Word/)
})

test('when the Word has no title or author, the fields ask for them instead of promising them', async () => {
  make.mockImplementation(async (_, s) => ({ ...BOOK, title: s.title, author: s.author }))
  const user = await review()
  expect(screen.getByLabelText('Título')).toHaveAccessibleDescription('Tu Word no lo trae: escríbelo aquí para que salga en el libro.')
  expect(screen.getByLabelText('Autora o autor')).toHaveAccessibleDescription(/Tu Word no lo trae/)
  await user.type(screen.getByLabelText('Título'), 'La llave')
  await waitFor(() => expect(make.mock.lastCall![1].title).toBe('La llave'))
  await user.clear(screen.getByLabelText('Título'))
  expect(screen.getByLabelText('Título')).toHaveAccessibleDescription(/Tu Word no lo trae/)
})

test('what is not a chapter can be unchecked and checked again', async () => {
  const user = await review()
  const group = screen.getByRole('group', { name: '3 capítulos encontrados' })
  await user.click(within(group).getByRole('checkbox', { name: 'La llave' }))
  await waitFor(() => expect(make.mock.lastCall![1].notChapters).toEqual([1]))
  expect(await within(group).findByRole('checkbox', { name: 'La llave' })).not.toBeChecked()
  await waitFor(() => expect(within(group).queryByRole('button', { name: /La llave/ })).toBeNull())
  await user.click(within(group).getByRole('checkbox', { name: 'La llave' }))
  await waitFor(() => expect(make.mock.lastCall![1].notChapters).toEqual([]))
})

test('the first chapter always stays', async () => {
  await review()
  expect(screen.getByRole('checkbox', { name: 'La casa' })).toBeDisabled()
  expect(screen.getByRole('checkbox', { name: 'La casa' })).toBeChecked()
})

test('a chapter takes the person to its page', async () => {
  const user = await review()
  await user.click(screen.getByRole('button', { name: 'Ver La llave, página 15' }))
  expect(screen.getByText('Páginas 14 y 15 de 124')).toBeInTheDocument()
})

test('what the engine could not do is told where the book is reviewed', async () => {
  make.mockResolvedValue({ ...BOOK, chapters: [{ title: '', page: 3 }], warnings: ['images', 'tables', 'no-chapters', 'missing-letters'] })
  await review()
  const notice = screen.getByRole('region', { name: 'Revisa esto' })
  expect(notice).toHaveTextContent(/imágenes quedaron fuera/)
  expect(notice).toHaveTextContent(/tablas/)
  expect(notice).toHaveTextContent(/Título 1/)
  expect(notice).toHaveTextContent(/letras/)
  expect(screen.queryByRole('group', { name: /capítulos? encontrados?/ })).toBeNull()
})

test.each([[1, /Quitamos 1 imagen de tu Word/], [12, /Quitamos 12 imágenes de tu Word/]])('with %i pictures in the Word, the review tells it', async (pictures, words) => {
  make.mockResolvedValue({ ...BOOK, pictures })
  await review()
  const notice = screen.getByRole('region', { name: 'Tu libro va sin imágenes' })
  expect(notice).toHaveTextContent(words)
  expect(notice).toHaveTextContent(/en tu navegador/)
})

test('without pictures, the review says nothing about them', async () => {
  await review()
  expect(screen.queryByRole('region', { name: 'Tu libro va sin imágenes' })).toBeNull()
})

test('the PDF cannot be taken while it does not match the fields', async () => {
  const user = await review()
  make.mockReturnValueOnce(new Promise(() => {}))
  await user.click(screen.getByRole('radio', { name: /Grande/ }))
  expect(screen.getByRole('button', { name: /Crear el PDF/ })).toBeDisabled()
  expect(screen.getByText('Componiendo de nuevo…')).toBeInTheDocument()
})

test('if a change fails, the book stays on screen and it can be tried again', async () => {
  const user = await review()
  make.mockRejectedValueOnce(new Trouble('offline'))
  await user.click(screen.getByRole('radio', { name: /Grande/ }))
  const alert = await screen.findByRole('alert')
  expect(alert).toHaveTextContent(/No hay conexión/)
  expect(screen.getByRole('button', { name: 'Crear el PDF' })).toBeDisabled()
  await user.click(within(alert).getByRole('button', { name: 'Volver a intentar' }))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Crear el PDF' })).toBeEnabled())
})

test('going back to the start keeps the book at hand', async () => {
  const user = await review()
  await user.click(screen.getByRole('link', { name: 'Cambiar archivo' }))
  await title('Sube tu Word y llévate la maqueta de tu libro lista para impresión')
  await user.click(screen.getByRole('link', { name: 'Volver a tu libro' }))
  await title('Así se ve tu libro')
})

// ── Download ────────────────────────────────────────────────────────────────────────────────────────

test('the finished book says what it is and what the printer needs', async () => {
  await finished()
  expect(screen.getByText('124 páginas interiores, 14,8 × 21 cm.')).toBeVisible()
  expect(screen.getByText('Interior de 124 páginas, 14,8 × 21 cm, una tinta (negro).')).toBeVisible()
  for (const check of ['Capítulos en página impar', 'Texto en negro puro', 'Sangrado de 3 mm', 'Fuentes incrustadas', 'Formato PDF/X-4']) expect(screen.getByText(check)).toBeVisible()
})

test('the PDF is saved with the title of the book', async () => {
  const saved: string[] = []
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { saved.push(this.download) })
  URL.createObjectURL = vi.fn(() => 'blob:x'); URL.revokeObjectURL = vi.fn()
  const user = await finished()
  await user.click(screen.getByRole('button', { name: 'Descargar el PDF' }))
  expect(saved).toEqual(['La casa del faro, interior.pdf'])
  expect((vi.mocked(URL.createObjectURL).mock.calls[0]![0] as Blob).type).toBe('application/pdf')
})

test('the facts for the cover can be copied', async () => {
  const user = await finished()
  await user.click(screen.getByRole('button', { name: 'Copiar los datos' }))
  expect(await navigator.clipboard.readText()).toBe('Interior de 124 páginas, 14,8 × 21 cm, una tinta (negro).')
  expect(await screen.findByText('Datos copiados')).toBeInTheDocument()
})

test('closing the tab with a book that was not saved asks first; once saved, it does not', async () => {
  const leaving = () => { const event = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(event); return event.defaultPrevented }
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  URL.createObjectURL = vi.fn(() => 'blob:x'); URL.revokeObjectURL = vi.fn()
  const user = visit()
  expect(leaving()).toBe(false)
  await user.upload(chooser(), WORD)
  await title('Así se ve tu libro')
  expect(leaving()).toBe(true)
  await user.click(screen.getByRole('button', { name: 'Crear el PDF' }))
  await user.click(await screen.findByRole('button', { name: 'Descargar el PDF' }))
  expect(leaving()).toBe(false)
})

test('starting another book forgets this one', async () => {
  const user = await finished()
  await user.click(screen.getByRole('link', { name: 'Empezar otro libro' }))
  await title('Sube tu Word y llévate la maqueta de tu libro lista para impresión')
  expect(maker.state().book).toBeNull()
})

test('the back button of the browser goes one screen back, without losing the book', async () => {
  await finished()
  act(() => history.back())
  await title('Así se ve tu libro')
})

test('an address of a later screen, without a book, opens the start', async () => {
  location.hash = '#descargar'
  visit()
  await title('Sube tu Word y llévate la maqueta de tu libro lista para impresión')
})

test('every screen is signed', async () => {
  visit()
  const footer = screen.getByRole('contentinfo')
  expect(footer).toHaveTextContent('Diseñado y construido por Jonathan Lerma')
  expect(within(footer).getByRole('link', { name: /Jonathan Lerma/ })).toHaveAttribute('href', 'https://ux.jonathanlerma.com')
  expect(within(footer).getByRole('link', { name: /Kafka DS/ })).toHaveAttribute('href', 'https://kafka-ds.jonathanlerma.com')
})

// ── A new version, published while the page was open ────────────────────────────────────────────────

const comeBack = () => act(async () => { window.dispatchEvent(new Event('focus')) })

test('coming back to the page brings the new version, if there is one', async () => {
  visit()
  expect(isOutdated).not.toHaveBeenCalled() // it has just arrived
  await comeBack()
  expect(reload).not.toHaveBeenCalled()
  isOutdated.mockResolvedValue(true)
  await comeBack()
  expect(reload).toHaveBeenCalledOnce()
})

test('starting another book brings the new version too', async () => {
  const user = await finished()
  isOutdated.mockResolvedValue(true)
  await user.click(screen.getByRole('button', { name: 'Descargar el PDF' }))
  await user.click(screen.getByRole('link', { name: 'Empezar otro libro' }))
  await waitFor(() => expect(reload).toHaveBeenCalledOnce())
})

test('a book that is open is never lost to a new version: the person decides', async () => {
  const user = await review()
  isOutdated.mockClear().mockResolvedValue(true)
  await comeBack()
  expect(isOutdated).not.toHaveBeenCalled()
  await user.click(screen.getByRole('link', { name: 'Cambiar archivo' }))
  expect(await screen.findByText('Hay una versión nueva de esta página')).toBeVisible()
  await comeBack()
  expect(reload).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Actualizar' }))
  expect(reload).toHaveBeenCalledOnce()
})

test('a file chosen while the version is being checked is not lost', async () => {
  let answer = (_: boolean) => {}
  isOutdated.mockImplementation(() => new Promise((done) => { answer = done }))
  const user = visit()
  await comeBack()
  await user.upload(chooser(), WORD)
  await act(async () => answer(true))
  await title('Así se ve tu libro')
  expect(reload).not.toHaveBeenCalled()
})

test('the page does not change under the window where the file is chosen', async () => {
  isOutdated.mockResolvedValue(true)
  visit()
  vi.mocked(document.hasFocus).mockReturnValue(false) // that window has the focus
  await comeBack()
  expect(reload).not.toHaveBeenCalled()
})
