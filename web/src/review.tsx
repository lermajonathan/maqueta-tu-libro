import { useState } from 'react'
import { ArrowRight, CaretLeft, CaretRight } from '@phosphor-icons/react'
import { Alert, Button, Checkbox, Field, Fieldset, IconButton, Input, Link, RadioCardGroup, Spinner, Textarea } from '@kafka-ds/react'
import type { Bookmaker, State } from './bookmaker'
import type { Book, Chapter, Settings, Warning } from './engine'
import { Header, usePhone } from './frame'
import { Page } from './open-pdf'
import type { PdfBook } from './pdf'
import { SIZES } from './sizes'
import { firstToShow, nameOf, sheetWith, turn } from './spreads'
import { TroubleAlert } from './trouble'
import { picturesRemoved, WARNINGS } from './words'

const NO_PICTURES = 'Tu libro va sin imágenes'
const whenEmpty = (inWord: string) => (inWord ? 'Si lo dejas vacío, se usa el del Word.' : 'Tu Word no lo trae: escríbelo aquí para que salga en el libro.')

export function Review({ maker, state, book, pdf, onDone }: { maker: Bookmaker; state: State; book: Book; pdf: PdfBook | null; onDone: () => void }) {
  const [page, setPage] = useState(() => firstToShow(book.title))
  const { file, settings, fromWord, working, trouble } = state
  return (
    <>
      <Header action={<Button TrailingIcon={ArrowRight} loading={working} disabled={Boolean(trouble)} onClick={onDone}>Crear el PDF</Button>}>
        <span className="file-name">{file!.name}</span>
        <Link variant="standalone" href="#subir">Cambiar archivo</Link>
      </Header>
      <main id="contenido" tabIndex={-1} className="review">
        <OpenBook book={book} pdf={pdf} page={page} onTurn={setPage} working={working} />
        <section className="panel" aria-label="Datos del libro">
          {trouble && <TroubleAlert code={trouble} onRetry={maker.retry} />}
          {book.pictures > 0 && <section aria-label={NO_PICTURES}><Alert title={NO_PICTURES}>{picturesRemoved(book.pictures)}</Alert></section>}
          {book.warnings.length > 0 && <Warnings codes={book.warnings} />}
          <Texts settings={settings} fromWord={fromWord} onChange={maker.change} />
          <RadioCardGroup label="Tamaño del libro" className="sizes" value={settings.size} onChange={(size) => maker.change({ size })} options={SIZES.map(({ value, label, measure }) => ({ value, label, description: measure }))} />
          {book.chapters.length > 1 && <Chapters chapters={book.chapters} not={settings.notChapters} onChange={(notChapters) => maker.change({ notChapters })} onVisit={setPage} />}
          <p className="reminder">Tu Word sigue en tu navegador. No guardamos ninguna copia.</p>
        </section>
      </main>
    </>
  )
}

// ── The book ──

function OpenBook({ book, pdf, page, onTurn, working }: { book: Book; pdf: PdfBook | null; page: number; onTurn: (page: number) => void; working: boolean }) {
  const atOnce = usePhone() ? 1 : 2
  const sheet = sheetWith(page, book.pages, atOnce)
  const before = turn(page, -1, book.pages, atOnce), after = turn(page, 1, book.pages, atOnce)
  const what = atOnce === 1 ? 'Página' : 'Páginas'
  const which = atOnce === 1 ? ['anterior', 'siguiente'] : ['anteriores', 'siguientes']
  return (
    <section className="desk" aria-labelledby="libro">
      <div className="desk-inner">
        <h1 className="title title-sm" id="libro" tabIndex={-1}>Así se ve tu libro</h1>
        <div className="sheet" data-pages={sheet.filter(Boolean).length} data-at-once={atOnce} data-old={working}>
          {sheet.map((number, side) => number && <Page key={side} pdf={pdf} number={number} label={`Página ${number}`} />)}
        </div>
        <div className="turning">
          <IconButton Icon={CaretLeft} label={`${what} ${which[0]}`} variant="outline" disabled={!before} onClick={() => onTurn(before!)} />
          <p className="where" aria-live="polite">{nameOf(sheet, book.pages)}</p>
          <IconButton Icon={CaretRight} label={`${what} ${which[1]}`} variant="outline" disabled={!after} onClick={() => onTurn(after!)} />
        </div>
        {sheet.includes(1) && !book.title && !book.author && <p className="empty">La página 1 está vacía porque falta el título.</p>}
        <div className="again" role="status">{working && <><Spinner size="sm" aria-hidden="true" /><span>Componiendo de nuevo…</span></>}</div>
      </div>
    </section>
  )
}

// ── What the person decides ──

function Warnings({ codes }: { codes: Warning[] }) {
  return (
    <section aria-label="Revisa esto">
      <Alert tone="warning" title="Revisa esto"><ul className="warnings">{codes.map((code) => <li key={code}>{WARNINGS[code]}</li>)}</ul></Alert>
    </section>
  )
}

function Texts({ settings, fromWord, onChange }: { settings: Settings; fromWord: State['fromWord']; onChange: (texts: Partial<Settings>) => void }) {
  return (
    <div className="texts">
      <Field label="Título" hint={!settings.title && whenEmpty(fromWord.title)}><Input value={settings.title} autoComplete="off" onChange={(e) => onChange({ title: e.target.value })} /></Field>
      <Field label="Autora o autor" hint={!settings.author && whenEmpty(fromWord.author)}><Input value={settings.author} autoComplete="off" onChange={(e) => onChange({ author: e.target.value })} /></Field>
      <Field label="Créditos" optional hint="Derechos, ISBN, edición. Van en la página 2."><Textarea rows={3} value={settings.credits} onChange={(e) => onChange({ credits: e.target.value })} /></Field>
    </div>
  )
}

function Chapters({ chapters, not, onChange, onVisit }: { chapters: Chapter[]; not: number[]; onChange: (not: number[]) => void; onVisit: (page: number) => void }) {
  const flip = (index: number) => onChange(not.includes(index) ? not.filter((n) => n !== index) : [...not, index].sort((a, b) => a - b))
  return (
    <Fieldset legend={`${chapters.length} capítulos encontrados`} hint="Desmarca lo que no sea un capítulo. El primero siempre queda.">
      <ul className="chapters">
        {chapters.map(({ title, page }, index) => {
          const name = title || 'Sin título'
          return (
            <li key={index}>
              <Checkbox label={name} checked={!not.includes(index)} disabled={index === 0} onChange={() => flip(index)} />
              {page && <Button variant="link" aria-label={`Ver ${name}, página ${page}`} onClick={() => onVisit(page)}>{page}</Button>}
            </li>
          )
        })}
      </ul>
    </Fieldset>
  )
}
