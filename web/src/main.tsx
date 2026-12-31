import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@kafka-ds/react/styles.css'
import './screens.css'
import { App } from './app'
import { createBookmaker } from './bookmaker'
import { makeBook } from './engine'
import type { OpenPdf } from './open-pdf'
import { isOutdated } from './version'

/** The reader of PDF files is heavy, so it arrives when there is a book to show. */
const openPdf: OpenPdf = async (bytes) => (await import('./pdf')).openPdf(bytes)

const version = { isOutdated, reload: () => location.reload() }

createRoot(document.getElementById('root')!).render(<StrictMode><App maker={createBookmaker(makeBook)} openPdf={openPdf} version={version} /></StrictMode>)
