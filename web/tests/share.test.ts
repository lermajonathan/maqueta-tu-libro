// What other places show when somebody shares the address: a title, a sentence and a picture.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test } from 'vitest'

const ADDRESS = 'https://maqueta-tu-libro.jonathanlerma.com/'
const WEB = resolve(import.meta.dirname, '..')
const page = readFileSync(resolve(WEB, 'index.html'), 'utf8')

const meta = (name: string) => page.match(new RegExp(`<meta (?:property|name)="${name}" content="([^"]*)"`))?.[1]

test('the shared address has a title, a sentence and one true address', () => {
  expect(meta('og:title')).toBe('Maqueta tu libro')
  expect(meta('og:description')).toBe(meta('description'))
  expect(meta('og:url')).toBe(ADDRESS)
  expect(page).toContain(`<link rel="canonical" href="${ADDRESS}" />`)
})

test('the picture is asked for with its whole address, is large, and is described', () => {
  expect(meta('og:image')).toBe(`${ADDRESS}compartir.png`)
  expect(meta('twitter:card')).toBe('summary_large_image')
  expect(meta('og:image:alt')).toContain('Sube tu Word y llévate la maqueta de tu libro lista para impresión') // what is written in it
})

test('the picture exists, measures what the page says and is light enough for WhatsApp', () => {
  const picture = readFileSync(resolve(WEB, 'public/compartir.png'))
  expect(picture.readUInt32BE(16)).toBe(Number(meta('og:image:width')))
  expect(picture.readUInt32BE(20)).toBe(Number(meta('og:image:height')))
  expect(picture.length).toBeLessThan(300 * 1024)
})
