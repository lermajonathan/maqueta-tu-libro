// Talks to the server that makes the books. The Word travels in the body of the request and nowhere else.

export type Size = 'a5' | 'novel' | 'large'

/** What the person decides. An empty title or author is taken from the Word. */
export interface Settings { size: Size; title: string; author: string; credits: string; notChapters: number[] }

/** `page` is null when the person said it is not a chapter. */
export interface Chapter { title: string; page: number | null }
export type Warning = 'images' | 'tables' | 'no-chapters' | 'missing-letters'
export interface Book { title: string; author: string; pages: number; chapters: Chapter[]; warnings: Warning[]; pdf: Uint8Array<ArrayBuffer> }

const SERVER_TROUBLES = ['not-word', 'damaged', 'empty', 'too-large', 'too-slow', 'busy', 'bad-request', 'failed'] as const
export type TroubleCode = (typeof SERVER_TROUBLES)[number] | 'offline' | 'unreadable'

export class Trouble extends Error {
  readonly code: TroubleCode
  constructor(code: TroubleCode) { super(code); this.code = code }
}

const MAX_TRIES = 4
const pause = (seconds: number) => new Promise((done) => setTimeout(done, seconds * 1000))

export async function makeBook(file: File, settings: Settings): Promise<Book> {
  const body = JSON.stringify({ docx: await asText(file), settings })
  for (let tries = 1; ; tries++) {
    const answer = await post(body)
    const content = await answer.json().catch(() => ({}))
    if (answer.ok) return { ...content, pdf: asBytes(content.pdf) }
    const code: TroubleCode = SERVER_TROUBLES.includes(content.error) ? content.error : 'failed'
    if (code !== 'busy' || tries === MAX_TRIES) throw new Trouble(code)
    await pause(Number(answer.headers.get('Retry-After')) || 15)
  }
}

const post = (body: string) =>
  fetch('/api/book', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body }).catch(() => { throw new Trouble('offline') })

// ── Base64, by pieces: a whole book does not fit in the arguments of one call ──

const PIECE = 0x8000

async function asText(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer().catch(() => { throw new Trouble('unreadable') }))
  let binary = ''
  for (let at = 0; at < bytes.length; at += PIECE) binary += String.fromCharCode(...bytes.subarray(at, at + PIECE))
  return btoa(binary)
}

function asBytes(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text)
  const bytes = new Uint8Array(binary.length)
  for (let at = 0; at < binary.length; at++) bytes[at] = binary.charCodeAt(at)
  return bytes
}
