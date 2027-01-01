import { useEffect, useRef } from 'react'
import { LockKey } from '@phosphor-icons/react'
import { Alert, Button, Field, FileUpload, Link, Spinner } from '@kafka-ds/react'
import type { Bookmaker, State } from './bookmaker'
import { Header, REPO } from './frame'
import { TroubleAlert } from './trouble'

const NO_PICTURES = 'Sube tu Word sin imágenes'
const MAX_BYTES = 100 * 1024 * 1024
const WORD = '.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document' // phones look for the second one

export function Upload({ maker, state, onUpdate }: { maker: Bookmaker; state: State; onUpdate?: () => void }) {
  const { file, book, working, trouble } = state
  const composing = working && !book
  const drop = useFocusBack(composing)
  return (
    <>
      <Header />
      <main id="contenido" tabIndex={-1} className="wide">
        <h1 className="title" tabIndex={-1}>Sube tu Word y llévate la maqueta de tu libro lista para impresión</h1>
        <p className="lead">Componemos los capítulos, las notas y los folios, y te entregamos el PDF que pide la imprenta.</p>
        {book && file && <div className="notice"><StillOpen name={file.name} onUpdate={onUpdate} /></div>}
        {trouble && !book && <div className="notice"><TroubleAlert code={trouble} onRetry={maker.retry} /></div>}
        <div className="upload">
          {composing
            ? <Composing name={file!.name} onCancel={maker.close} />
            : (
              <section className="drop" ref={drop} aria-label="Subir el manuscrito">
                <section aria-label={NO_PICTURES}><Alert title={NO_PICTURES}>El libro solo lleva texto. Si tu Word tiene imágenes, las quitamos en tu navegador, antes de enviarlo.</Alert></section>
                <Field label="Tu manuscrito">
                  <FileUpload files={[]} onFilesChange={([word]) => word && maker.open(word)} accept={WORD} maxSize={MAX_BYTES} hint="Un archivo de Word (.docx) sin imágenes, hasta 100 MB." />
                </Field>
              </section>
            )}
          <Privacy />
        </div>
        <div className="advice">
          <section>
            <h2 className="heading">Cómo preparar tu Word</h2>
            <ul>
              <li>Marca cada capítulo con el estilo <strong>Título 1</strong>.</li>
              <li>Escribe las notas con <strong>Insertar nota al pie</strong>.</li>
              <li>Deja las cursivas y las negritas como están.</li>
            </ul>
          </section>
          <section>
            <h2 className="heading">Para qué libros sirve</h2>
            <ul>
              <li>Novela, cuento, ensayo y poesía.</li>
              <li>La cubierta va aparte: te damos los datos para pedirla.</li>
              <li>Si las imágenes son parte de tu libro, necesitas un diseñador.</li>
            </ul>
          </section>
        </div>
      </main>
    </>
  )
}

function StillOpen({ name, onUpdate }: { name: string; onUpdate?: () => void }) {
  const back = <Link variant="standalone" href="#revisar">Volver a tu libro</Link>
  if (!onUpdate) return <Alert title={`${name} sigue abierto`} action={back}>Si eliges otro archivo, empiezas de cero.</Alert>
  return (
    <Alert title="Hay una versión nueva de esta página" action={<span className="choices"><Button variant="outline" onClick={onUpdate}>Actualizar</Button>{back}</span>}>
      Actualiza antes de elegir otro archivo. Se cerrará {name}: si te falta su PDF, descárgalo primero.
    </Alert>
  )
}

/** When the wait ends without a book, the keyboard goes back to where it was. */
function useFocusBack(composing: boolean) {
  const drop = useRef<HTMLElement>(null)
  const before = useRef(composing)
  useEffect(() => {
    if (before.current && !composing) drop.current?.querySelector('input')?.focus()
    before.current = composing
  }, [composing])
  return drop
}

function Composing({ name, onCancel }: { name: string; onCancel: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => heading.current?.focus(), [])
  return (
    <section className="composing">
      <Spinner size="lg" label="Componiendo" />
      <h2 className="heading" ref={heading} tabIndex={-1}>Componiendo tu libro</h2>
      <p>{name}</p>
      <p>Un libro corto tarda unos segundos; uno largo, un poco más.</p>
      <Button variant="outline" onClick={onCancel}>Cancelar</Button>
    </section>
  )
}

function Privacy() {
  return (
    <section className="privacy" aria-labelledby="privacidad">
      <LockKey aria-hidden="true" size={32} />
      <h2 className="heading" id="privacidad">Tu manuscrito es solo tuyo</h2>
      <p>No guardamos, no analizamos y no usamos tu información para nada. Tampoco la compartimos.</p>
      <p>Tu Word solo se usa para componer tu PDF y se borra al terminar. No necesitas crear una cuenta.</p>
      <p className="privacy-end"><Link href={REPO} external>Visita el repositorio público</Link></p>
    </section>
  )
}
