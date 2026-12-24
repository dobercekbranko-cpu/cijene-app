import { describe, expect, it } from 'vitest'
import type { Store } from '../api/types'
import { groupStores } from './groupStores'

const row = (chain: string, id: number, price: number) => ({ store: { chain, id } as Store, price })

describe('one row per chain and price', () => {
  it('keeps the ranking and never joins different prices or chains', () => {
    const rows = [row('lidl', 1, 0.53), row('kaufland', 2, 0.53), row('lidl', 3, 0.53), row('lidl', 4, 0.6)]
    const g = groupStores(rows, (r) => String(r.price))
    expect(g.map((x) => [x.first.store.id, x.others.map((o) => o.store.id)])).toEqual([
      [1, [3]],
      [2, []],
      [4, []],
    ])
  })
})
