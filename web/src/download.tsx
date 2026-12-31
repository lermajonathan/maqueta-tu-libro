import { useState } from 'react'
import { Check, Copy, DownloadSimple, LockKey } from '@phosphor-icons/react'
import { Button, Link } from '@kafka-ds/react'
import type { Book, Size } from './engine'
import { Header } from './frame'
import { Page } from './open-pdf'
import type { PdfBook } from './pdf'
import { measureOf } from './sizes'
import { firstToShow } from './spreads'

const CHECKS = ['Capítulos en página impar', 'Texto en negro puro', 'Sangrado de 3 mm', 'Fuentes incrustadas', 'Formato PDF/X-4']

export function Download({ book, size, pdf, onSaved, onRestart }: { book: Book; size: Size; pdf: PdfBook | null; onSaved: () => void; onRestart: () => void }) {
  const [saved, setSaved] = useState(false)
  const measure = measureOf(size)
  const shown = firstToShow(book.title)
  const facts = `Interior de ${book.pages} páginas, ${measure}, una tinta (negro).`
  const take = () => { save(book); setSaved(true); onSaved() }
  return (
    <>
      <Header><Link variant="standalone" href="#revisar">Volver a revisar</Link><Link variant="standalone" href="#subir" onClick={onRestart}>Empezar otro libro</Link></Header>
      <main id="contenido" tabIndex={-1} className="wide done">
        <div className="cover"><Page pdf={pdf} number={shown} label={book.title ? `Portadilla: ${book.title}` : `Página ${shown} del libro`} /></div>
        <div>
          <h1 className="title" tabIndex={-1}>Tu libro está listo</h1>
          <p className="lead">{book.pages} páginas interiores, {measure}.</p>
          <div className="take">
            <Button Icon={DownloadSimple} onClick={take}>Descargar el PDF</Button>
            <p role="status">{saved ? 'Listo: búscalo en tus descargas.' : 'Descárgalo antes de cerrar: solo existe en tu navegador.'}</p>
          </div>
          <div className="advice">
            <section>
              <h2 className="heading">Lo que pide la imprenta</h2>
              <ul className="checks">{CHECKS.map((check) => <li key={check}><Check aria-hidden="true" size={20} weight="bold" /><span>{check}</span></li>)}</ul>
            </section>
            <Cover facts={facts} />
          </div>
          <section className="privacy privacy-row" aria-labelledby="borrado">
            <LockKey aria-hidden="true" size={28} />
            <div><h2 id="borrado" className="heading">Tu Word y tu PDF ya no están en el servidor</h2><p>No guardamos, no analizamos y no usamos tu información para nada.</p></div>
          </section>
        </div>
      </main>
    </>
  )
}

function Cover({ facts }: { facts: string }) {
  const [told, setTold] = useState('')
  const copy = () => navigator.clipboard.writeText(facts).then(() => setTold('Datos copiados'), () => setTold('No se pudo copiar. Selecciona el texto.'))
  return (
    <section>
      <h2 className="heading">Falta la cubierta</h2>
      <p>El ancho del lomo depende del papel. Pídeselo a tu imprenta con estos datos:</p>
      <p className="reminder">{facts}</p>
      <div className="copy"><Button variant="outline" Icon={Copy} onClick={copy}>Copiar los datos</Button><span role="status">{told}</span></div>
    </section>
  )
}

function save(book: Book) {
  const address = URL.createObjectURL(new Blob([book.pdf], { type: 'application/pdf' }))
  const link = document.createElement('a')
  link.href = address
  link.download = `${fileName(book.title)}, interior.pdf`
  link.click()
  setTimeout(() => URL.revokeObjectURL(address), 60_000) // some phones read it after the click
}

/** Without the characters that Windows, macOS or Android refuse in a name. */
const fileName = (title: string) => title.replace(/[\\/:*?"<>|\p{Cc}]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Libro'
