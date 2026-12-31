import { expect, test } from 'vitest'
import { nameOf, sheetWith, turn } from '../src/spreads'

test('an open book has the odd page on the right', () => {
  expect(sheetWith(1, 20, 2)).toEqual([null, 1])
  expect(sheetWith(14, 20, 2)).toEqual([14, 15])
  expect(sheetWith(15, 20, 2)).toEqual([14, 15])
  expect(sheetWith(20, 20, 2)).toEqual([20, null])
})

test('on a phone there is one page at a time', () => {
  expect(sheetWith(14, 20, 1)).toEqual([14])
})

test('a book that got shorter shows its last page, not an empty one', () => {
  expect(sheetWith(90, 20, 2)).toEqual([20, null])
  expect(sheetWith(90, 20, 1)).toEqual([20])
})

test('turning the page moves a whole sheet and stops at the covers', () => {
  expect(turn(1, 1, 20, 2)).toBe(2)
  expect(turn(2, 1, 20, 2)).toBe(4)
  expect(turn(15, -1, 20, 2)).toBe(12)
  expect(turn(2, -1, 20, 2)).toBe(1)
  expect(turn(1, -1, 20, 2)).toBeNull()
  expect(turn(20, 1, 20, 2)).toBeNull()
  expect(turn(7, 1, 20, 1)).toBe(8)
  expect(turn(20, 1, 20, 1)).toBeNull()
})

test('the sheet says which pages it shows', () => {
  expect(nameOf([14, 15], 124)).toBe('Páginas 14 y 15 de 124')
  expect(nameOf([null, 1], 124)).toBe('Página 1 de 124')
})
