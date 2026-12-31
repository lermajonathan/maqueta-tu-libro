import { strToU8, unzipSync, zipSync } from 'fflate'
import { expect, test } from 'vitest'
import { withoutPictures } from '../src/pictures'

const noise = (size: number) => Uint8Array.from({ length: size }, (_, n) => (n * 7919) % 251)
const word = (extra: Record<string, Uint8Array> = {}) => zipSync({ '[Content_Types].xml': strToU8('<Types/>'), 'word/document.xml': strToU8('<w:t>La llave</w:t>'), ...extra })
const file = (bytes: Uint8Array) => new File([bytes as BlobPart], 'la-casa.docx')
const names = (bytes: Uint8Array) => Object.keys(unzipSync(bytes)).sort()

test('the pictures stay in the browser and the text is not touched', async () => {
  const { bytes, pictures } = await withoutPictures(file(word({ 'word/media/image1.png': noise(50_000), 'word/media/image2.JPEG': noise(50_000), 'word/styles.xml': strToU8('<s/>') })))
  expect(pictures).toBe(2)
  expect(names(bytes)).toEqual(['[Content_Types].xml', 'word/document.xml', 'word/styles.xml'])
  expect(new TextDecoder().decode(unzipSync(bytes)['word/document.xml'])).toBe('<w:t>La llave</w:t>')
  expect(bytes.length).toBeLessThan(2_000)
})

test('what else is heavy and is not text stays too, but it is not counted as a picture', async () => {
  const { bytes, pictures } = await withoutPictures(file(word({ 'docProps/thumbnail.jpeg': noise(9_000), 'word/embeddings/hoja.xlsx': noise(9_000), 'word/fonts/font1.odttf': noise(9_000), 'word/media/nota.m4a': noise(9_000) })))
  expect(pictures).toBe(0)
  expect(names(bytes)).toEqual(['[Content_Types].xml', 'word/document.xml'])
})

test('a Word without pictures goes as it is', async () => {
  const original = word()
  expect(await withoutPictures(file(original))).toEqual({ bytes: original, pictures: 0 })
})

test('what is not a Word goes as it is: the server knows how to explain it', async () => {
  const { bytes, pictures } = await withoutPictures(file(strToU8('esto no es un Word')))
  expect(new TextDecoder().decode(bytes)).toBe('esto no es un Word')
  expect(pictures).toBe(0)
})

test('the same file is opened once, however many times the book is made', async () => {
  const once = file(word({ 'word/media/image1.png': noise(100) }))
  expect(await withoutPictures(once)).toBe(await withoutPictures(once))
})
