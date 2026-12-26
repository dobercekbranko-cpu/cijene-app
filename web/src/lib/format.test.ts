import { describe, expect, it } from 'vitest'
import { distanceFromYou, formatDistance, formatSize, sizeNote, unitPriceText } from './format'

describe('distance wording', () => {
  it('gives a real distance for stores with a known address', () => {
    expect(formatDistance(0.02, 'address')).toBe('20 m')
    expect(distanceFromYou(2.7, 'street')).toBe('2,7 km od vas')
  })

  it('never shows a made-up distance for a store known only by its town', () => {
    expect(formatDistance(0.02, 'town')).toBe('Udaljenost nepoznata')
    expect(formatDistance(0.02, 'town', false)).toBe('udaljenost nepoznata')
    expect(distanceFromYou(0.02, 'town')).toBe('Udaljenost nepoznata')
  })
})

describe('pack sizes', () => {
  it('writes them the Croatian way and leaves out what says nothing', () => {
    expect(formatSize('1.5', 'l')).toBe('1,5 l')
    expect(formatSize(null, 'kg')).toBe('po kg')
    expect(formatSize(null, 'kom')).toBeNull()
    expect(sizeNote('Mlijeko 1L', '1 l')).toBe('')
    expect(sizeNote('Vino 0,75 l', '750 ml')).toBe('')
    expect(sizeNote('Kruh', 'po kg')).toBe(' (po kg)')
    expect(sizeNote('Mlijeko', '1 l')).toBe(' (1 l)')
  })
})

describe('unit prices in lists', () => {
  it('works out the kilo, litre or piece, and says nothing for whole ones', () => {
    expect(unitPriceText(2.69, '500', 'g')).toMatch(/^5,38\s€ po kg$/)
    expect(unitPriceText(3, '1.5', 'l')).toMatch(/^2,00\s€ po litri$/)
    expect(unitPriceText(2.5, '10', 'kom')).toMatch(/^0,25\s€ po komadu$/)
    expect(unitPriceText(3.39, '1', 'kg')).toBeNull()
    expect(unitPriceText(3.39, null, 'kg')).toBeNull()
  })
})
