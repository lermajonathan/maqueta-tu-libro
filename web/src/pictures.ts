// The book has no pictures, so they never leave the browser: what is sent is the Word without them.
import { unzipSync, zipSync, type Unzipped } from 'fflate'

export interface LeanWord { bytes: Uint8Array; pictures: number }

/** Inside a Word: pictures and sounds, attached files, its own fonts and the thumbnail. None of them is text. */
const NOT_TEXT = /^(word\/(media|embeddings|fonts)\/|docProps\/thumbnail)/i
const PICTURE = /^word\/media\/.+\.(png|jpe?g|jfif|gif|bmp|tiff?|webp|avif|heic|svg|emf|wmf|wdp)$/i

const done = new WeakMap<File, Promise<LeanWord>>()

/** Opens each file once, however many times its book is made. */
export function withoutPictures(file: File): Promise<LeanWord> {
  if (!done.has(file)) done.set(file, file.arrayBuffer().then((buffer) => lighten(new Uint8Array(buffer))))
  return done.get(file)!
}

function lighten(original: Uint8Array): LeanWord {
  const removed: string[] = []
  const kept = open(original, (name) => { if (NOT_TEXT.test(name)) removed.push(name); return !NOT_TEXT.test(name) })
  if (!kept || !removed.length) return { bytes: original, pictures: 0 }
  return { bytes: zipSync(kept), pictures: removed.filter((name) => PICTURE.test(name)).length }
}

/** Null when it is not a Word: it goes as it is, because the server knows how to explain what is wrong.
 *  What is not wanted is never unpacked. The asynchronous version of the library opens workers that our own policy forbids. */
function open(bytes: Uint8Array, wanted: (name: string) => boolean): Unzipped | null {
  try {
    return unzipSync(bytes, { filter: ({ name }) => wanted(name) })
  } catch {
    return null
  }
}
