import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { KafkaProvider, labelsEs, SkipLink, ThemeProvider } from '@kafka-ds/react'
import type { Bookmaker } from './bookmaker'
import { Download } from './download'
import { Footer } from './frame'
import { usePdf, type OpenPdf } from './open-pdf'
import { Review } from './review'
import { Upload } from './upload'
import { useNewVersion, type Version } from './version'

declare const THEME_KEY: string

const LABELS = {
  ...labelsEs,
  chooseFiles: 'Elegir archivo',
  dropFiles: 'o suéltalo aquí',
  fileTypeNotAllowed: (name: string) => `${name} no es un Word actual. Ábrelo en Word o en Google Docs y guárdalo como .docx.`,
}

const STEPS = { subir: 'Sube tu Word', revisar: 'Así se ve tu libro', descargar: 'Tu libro está listo' }
type Step = keyof typeof STEPS

export function App({ maker, openPdf, version }: { maker: Bookmaker; openPdf: OpenPdf; version: Version }) {
  const state = useSyncExternalStore(maker.subscribe, maker.state)
  const { book } = state
  const pdf = usePdf(openPdf, book?.pdf)
  const [saved, setSaved] = useState<Uint8Array | null>(null)
  const wanted = useStep()
  const step: Step = book ? wanted : 'subir'

  const hadBook = useRef(false)
  useEffect(() => {
    if (book && !hadBook.current) goTo('revisar')
    hadBook.current = Boolean(book)
  }, [book])
  useArrival(step)
  const outdated = useNewVersion(version, step === 'subir' && !state.working, !state.file)
  useAskBeforeLeaving(Boolean(book) && saved !== book?.pdf)

  return (
    <KafkaProvider labels={LABELS}>
      <ThemeProvider storageKey={THEME_KEY}>
        <SkipLink href="#contenido" />
        <div className="screen">
          {step === 'subir' && <Upload maker={maker} state={state} onUpdate={outdated ? version.reload : undefined} />}
          {step === 'revisar' && <Review maker={maker} state={state} book={book!} pdf={pdf} onDone={() => goTo('descargar')} />}
          {step === 'descargar' && <Download book={book!} size={state.settings.size} pdf={pdf} onSaved={() => setSaved(book!.pdf)} onRestart={maker.close} />}
          <Footer />
        </div>
      </ThemeProvider>
    </KafkaProvider>
  )
}

// ── Steps: they live in the address, so that the back button of the browser works ──

const goTo = (step: Step) => { location.hash = step }
const stepInAddress = (): Step | null => { const name = location.hash.slice(1); return name in STEPS ? (name as Step) : name ? null : 'subir' }

function useStep(): Step {
  const [step, setStep] = useState<Step>(() => stepInAddress() ?? 'subir')
  useEffect(() => {
    const follow = () => setStep((now) => stepInAddress() ?? now) // "#contenido" is not a step
    window.addEventListener('hashchange', follow)
    return () => window.removeEventListener('hashchange', follow)
  }, [])
  return step
}

/** A new screen is announced: its title goes to the tab and takes the focus. The first one does not take it. */
function useArrival(step: Step) {
  const before = useRef(step)
  useEffect(() => {
    document.title = `${STEPS[step]} · Maqueta tu libro`
    if (before.current === step) return
    before.current = step
    window.scrollTo(0, 0)
    document.querySelector('h1')?.focus({ preventScroll: true })
  }, [step])
}

function useAskBeforeLeaving(ask: boolean) {
  useEffect(() => {
    if (!ask) return
    const stop = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', stop)
    return () => window.removeEventListener('beforeunload', stop)
  }, [ask])
}
