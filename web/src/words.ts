// What the person reads when something needs their attention: what happened, and what to do about it.
import type { TroubleCode, Warning } from './engine'

interface Explanation { title: string; body: string; again: boolean }

const OURS: Explanation = { title: 'No pudimos componer el libro', body: 'Algo falló de nuestro lado. Tu Word sigue en tu navegador: vuelve a intentarlo.', again: true }

export const TROUBLES: Record<TroubleCode, Explanation> = {
  'not-word': { title: 'Este archivo no es un Word', body: 'Tiene el nombre de un .docx, pero no lo es por dentro. Ábrelo en Word o en Google Docs y guárdalo otra vez como .docx.', again: false },
  damaged: { title: 'El archivo está dañado', body: 'Ábrelo en Word, guárdalo con otro nombre y sube esa copia.', again: false },
  empty: { title: 'El Word no tiene texto', body: 'Revisa que sea el archivo correcto y que el texto no esté dentro de imágenes.', again: false },
  'too-large': { title: 'El texto es demasiado largo', body: 'Aun sin imágenes, pesa más de lo que podemos recibir. Divide el manuscrito en dos partes.', again: false },
  unreadable: { title: 'No pudimos leer el archivo', body: 'Pudo cambiar o moverse después de elegirlo. Elígelo otra vez.', again: false },
  'too-slow': { title: 'El libro tardó demasiado', body: 'Vuelve a intentarlo. Si se repite, divide el manuscrito en dos partes.', again: true },
  busy: { title: 'Estamos componiendo otros libros', body: 'Espera un momento y vuelve a intentarlo. Tu Word sigue en tu navegador.', again: true },
  offline: { title: 'No hay conexión', body: 'Revisa tu internet y vuelve a intentarlo. Tu Word sigue en tu navegador.', again: true },
  failed: OURS,
  'bad-request': OURS,
}

export const picturesRemoved = (count: number) =>
  `Quitamos ${count === 1 ? '1 imagen' : `${count} imágenes`} de tu Word en tu navegador, antes de enviarlo. Mira cómo quedó el texto en esas páginas.`

export const WARNINGS: Record<Warning, string> = {
  'no-chapters': 'No encontramos capítulos. En Word, marca cada título con el estilo Título 1 y sube el archivo otra vez.',
  images: 'Las imágenes quedaron fuera: el libro solo lleva texto.',
  tables: 'Tu Word tiene tablas. Mira en las páginas cómo quedaron.',
  'missing-letters': 'Algunas letras no existen en Literata, la tipografía del libro. Pasa con las griegas, por ejemplo. Busca esas palabras.',
}
