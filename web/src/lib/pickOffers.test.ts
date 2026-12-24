import { describe, expect, it } from 'vitest'
import type { Offer } from '../api/types'
import { pickOffers } from './pickOffers'

const offer = (key: string, chain: string, more: Partial<Offer> = {}) =>
  ({ key, ean: '3850000000000', percent_off: 30, weak: false, image_url: null, store: { chain }, ...more }) as Offer

describe('offers for the first screen', () => {
  it('mixes chains, prefers sure discounts and photos, and still fills the shelf', () => {
    const list = [
      offer('kg', 'konzum', { ean: null }),
      offer('huge', 'konzum', { percent_off: 72 }),
      offer('k1', 'konzum'),
      offer('k2', 'konzum'),
      offer('k3', 'konzum'),
      offer('photo', 'spar', { image_url: 'x.jpg', percent_off: 12 }),
    ]
    expect(pickOffers(list, 4, 2).map((o) => o.key)).toEqual(['photo', 'k1', 'k2', 'k3'])
    expect(pickOffers(list, 6, 2)).toHaveLength(6)
  })
})
