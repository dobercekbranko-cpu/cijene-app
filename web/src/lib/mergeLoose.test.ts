import { describe, expect, it } from 'vitest'
import type { SearchResult } from '../api/types'
import { mergeLoose } from './mergeLoose'

const r = (key: string, chains: string[], min: number | null, more: Partial<SearchResult> = {}) =>
  ({ key, name: key, chains, min_price: min, max_price: min, per_kg: true, similar_group: 'g:1', ...more }) as SearchResult

describe('loose goods in search results', () => {
  it('makes one row of the potatoes of several chains, at the lowest price', () => {
    const rows = mergeLoose([r('a', ['spar'], 0.99), r('fries', ['spar'], 3, { per_kg: false }), r('b', ['lidl'], 0.49), r('c', ['ktc'], null), r('d', ['ktc'], 1.99)])
    expect(rows.map((x) => x.key)).toEqual(['b', 'fries'])
    expect(rows[0]).toMatchObject({ min_price: 0.49, max_price: 1.99, chains: ['spar', 'lidl', 'ktc'] })
  })

  it('leaves alone what has no group or comes in packs', () => {
    const list = [r('a', ['spar'], 1, { similar_group: null }), r('b', ['lidl'], 1, { similar_group: null }), r('c', ['spar'], 1, { per_kg: false }), r('d', ['lidl'], 1, { per_kg: false })]
    expect(mergeLoose(list)).toEqual(list)
  })
})
