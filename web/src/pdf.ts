// Draws the pages of the finished PDF. What the person reviews is the same file that goes to the printer, without its bleed.
import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy, type RenderTask } from 'pdfjs-dist/legacy/build/pdf.mjs'
import worker from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'

GlobalWorkerOptions.workerSrc = worker

const BLEED = (3 / 25.4) * 72 // 3 mm, in points

export interface PdfBook {
  /** Height of the cut page, for a width of 1. */
  ratio: number
  /** `width` in real pixels. A newer drawing on the same canvas cancels the one before. */
  draw: (page: number, canvas: HTMLCanvasElement, width: number) => Promise<void>
  close: () => void
}

export async function openPdf(bytes: Uint8Array): Promise<PdfBook> {
  const loading = getDocument({ data: bytes.slice() }) // a copy: the worker keeps what it receives
  const pdf = await loading.promise
  const [left, bottom, right, top] = (await pdf.getPage(1)).view as [number, number, number, number]
  const cut = { width: right - left - 2 * BLEED, height: top - bottom - 2 * BLEED }
  const drawing = new WeakMap<HTMLCanvasElement, RenderTask>()
  return {
    ratio: cut.height / cut.width,
    draw: (page, canvas, width) => draw(pdf, drawing, page, canvas, width, cut),
    close: () => void loading.destroy(),
  }
}

async function draw(pdf: PDFDocumentProxy, drawing: WeakMap<HTMLCanvasElement, RenderTask>, number: number, canvas: HTMLCanvasElement, width: number, cut: { width: number; height: number }) {
  drawing.get(canvas)?.cancel()
  const scale = width / cut.width
  const page = await pdf.getPage(number)
  // Drawn apart and shown when it is done, so that the page never blinks.
  const sheet = document.createElement('canvas')
  sheet.width = Math.round(width)
  sheet.height = Math.round(cut.height * scale)
  const task = page.render({ canvas: sheet, viewport: page.getViewport({ scale, offsetX: -BLEED * scale, offsetY: -BLEED * scale }), background: getComputedStyle(canvas).backgroundColor })
  drawing.set(canvas, task)
  try {
    await task.promise
  } catch (error) {
    if ((error as Error).name === 'RenderingCancelledException') return
    throw error
  }
  if (drawing.get(canvas) !== task) return
  canvas.width = sheet.width
  canvas.height = sheet.height
  canvas.getContext('2d')!.drawImage(sheet, 0, 0)
}
