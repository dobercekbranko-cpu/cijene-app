import { describe, expect, it } from 'vitest'
import { distanceFromYou, formatDistance } from './format'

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
