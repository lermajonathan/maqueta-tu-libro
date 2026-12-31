// The PDF of the current book, ready to be drawn, and the page that draws it.
import { useEffect, useRef, useState } from 'react'
import type { PdfBook } from './pdf'

export type OpenPdf = (bytes: Uint8Array) => Promise<PdfBook>

/** Opens the PDF and closes the one before. While the new one opens, the old one stays on screen. */
export function usePdf(open: OpenPdf, bytes: Uint8Array | undefined): PdfBook | null {
  const [pdf, setPdf] = useState<PdfBook | null>(null)
  const last = useRef<PdfBook | null>(null)
  useEffect(() => {
    if (!bytes) return
    let left = false
    void open(bytes).then((next) => {
      if (left) return next.close()
      last.current?.close()
      last.current = next
      setPdf(next)
    })
    return () => { left = true }
  }, [open, bytes])
  useEffect(() => () => { last.current?.close(); last.current = null }, [])
  return pdf
}

/** One page of the book, at the size it has on screen. Paper stays paper in the dark theme. */
export function Page({ pdf, number, label }: { pdf: PdfBook | null; number: number; label: string }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    if (!pdf) return
    const show = () => void pdf.draw(number, canvas.current!, Math.max(1, canvas.current!.clientWidth) * window.devicePixelRatio)
    show()
    window.addEventListener('resize', show)
    return () => window.removeEventListener('resize', show)
  }, [pdf, number])
  return <canvas ref={canvas} className="page" role="img" aria-label={label} style={{ aspectRatio: `1 / ${pdf?.ratio ?? 1.42}` }} />
}
