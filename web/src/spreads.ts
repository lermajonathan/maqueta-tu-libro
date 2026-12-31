// Which pages are seen together. In a book, odd pages are always on the right.

/** Two pages when the book is open, one on a phone. */
export type PagesAtOnce = 1 | 2
/** From left to right. Null is the outside of the cover: there is no page there. */
export type Sheet = (number | null)[]

export function sheetWith(page: number, total: number, atOnce: PagesAtOnce): Sheet {
  const shown = Math.min(Math.max(page, 1), total)
  if (atOnce === 1) return [shown]
  const left = shown - (shown % 2)
  return [left || null, left < total ? left + 1 : null]
}

/** Where to open a book. Without a title the first page is empty, and an empty page looks like a mistake: the text begins on page 3. */
export const firstToShow = (title: string) => (title ? 1 : 3)

/** The first page of the next sheet, or null when there is none. */
export function turn(page: number, step: 1 | -1, total: number, atOnce: PagesAtOnce): number | null {
  const pages = sheetWith(page, total, atOnce).filter((p) => p !== null)
  const next = step === 1 ? pages.at(-1)! + 1 : pages[0]! - 1
  return next < 1 || next > total ? null : sheetWith(next, total, atOnce).find((p) => p !== null)!
}

export function nameOf(sheet: Sheet, total: number): string {
  const pages = sheet.filter((p) => p !== null)
  return `${pages.length === 1 ? 'Página' : 'Páginas'} ${pages.join(' y ')} de ${total}`
}
