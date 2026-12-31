import type { Size } from './engine'

export const SIZES: { value: Size; label: string; measure: string }[] = [
  { value: 'a5', label: 'A5', measure: '14,8 × 21 cm' },
  { value: 'novel', label: 'Novela', measure: '14 × 21 cm' },
  { value: 'large', label: 'Grande', measure: '17 × 24 cm' },
]

export const measureOf = (size: Size) => SIZES.find((s) => s.value === size)!.measure
