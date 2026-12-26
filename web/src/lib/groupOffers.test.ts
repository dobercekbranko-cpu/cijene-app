import { describe, expect, it } from 'vitest'
import type { Offer } from '../api/types'
import { groupOffers } from './groupOffers'

const offer = (key: string, chain: string, category: string | null, price = 1.99) =>
  ({ key, category, regular_price: 4.59, special_price: price, store: { chain } }) as Offer

describe('offers in one row', () => {
  it('puts flavours of the same thing together and nothing else', () => {
    const rows = groupOffers([offer('a', 'konzum', 'tuna'), offer('b', 'konzum', 'sir'), offer('c', 'konzum', 'tuna'), offer('d', 'spar', 'tuna'), offer('e', 'konzum', 'tuna', 2.19), offer('f', 'konzum', null), offer('g', 'konzum', null)])
    expect(rows.map((r) => [r.first.key, ...r.others.map((o) => o.key)])).toEqual([['a', 'c'], ['b'], ['d'], ['e'], ['f'], ['g']])
  })
})
