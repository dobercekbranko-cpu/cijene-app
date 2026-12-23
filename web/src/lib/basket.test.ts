import { describe, expect, it } from 'vitest'
import type { Store } from '../api/types'
import {
  addToList,
  buildStoreBasket,
  mergeLists,
  normalizeListItem,
  rankStoreBaskets,
  setMatch,
  setQty,
  summarize,
  MAX_BASKET_ITEMS,
  type BasketItemIn,
  type ListItem,
} from './basket'

const store = (id: number, distance_km = 1): Store => ({
  id,
  chain: 'konzum',
  chain_name: 'Konzum',
  type: null,
  address: 'Ilica ' + id,
  city: 'Zagreb',
  lat: 45.8,
  lon: 15.9,
  distance_km,
  location_precision: 'address',
  price_date: '2026-11-25',
})

/** A store's price for every item, or a price chosen per key (null = the store lacks it). */
const all = (n: number) => () => ({ effective_price: n })
const per = (prices: Record<string, number | null>) => (it: BasketItemIn) => {
  const p = prices[it.key]
  return p == null ? null : { effective_price: p }
}

describe('adding a shared list', () => {
  const it_ = (key: string, qty: number) => normalizeListItem({ key, name: key, qty })
  it('keeps the larger quantity and says what did not fit', () => {
    const r = mergeLists([it_('p:1', 2), it_('p:2', 1)], [it_('p:1', 1), it_('p:2', 4), it_('p:3', 1)])
    expect(r.items.map((i) => [i.key, i.qty])).toEqual([['p:1', 2], ['p:2', 4], ['p:3', 1]])
    expect(r.left).toBe(0)
    const full = Array.from({ length: MAX_BASKET_ITEMS }, (_, n) => it_('p:' + (n + 10), 1))
    expect(mergeLists(full, [it_('p:1', 1)])).toMatchObject({ left: 1 })
  })
})

describe('shopping list', () => {
  it('adds a new item and raises quantity for a repeat', () => {
    let items: ListItem[] = []
    items = addToList(items, { key: 'ean:1', name: 'Mlijeko', size: '1 l' })
    items = addToList(items, { key: 'ean:1', name: 'Mlijeko', size: '1 l', qty: 2 })
    expect(items).toHaveLength(1)
    expect(items[0].qty).toBe(3)
  })

  it('removes an item when its quantity goes to zero', () => {
    const items = addToList([], { key: 'ean:1', name: 'Mlijeko', size: null })
    expect(setQty(items, 'ean:1', 0)).toEqual([])
    expect(setQty(items, 'ean:1', 4)[0].qty).toBe(4)
  })

  it('refuses more items than the API accepts', () => {
    let items: ListItem[] = []
    for (let i = 0; i < MAX_BASKET_ITEMS; i++) items = addToList(items, { key: 'ean:' + i, name: 'x', size: null })
    expect(() => addToList(items, { key: 'ean:new', name: 'x', size: null })).toThrow()
  })
})

describe('comparing a basket', () => {
  const items = [
    { key: 'a', qty: 2 },
    { key: 'b', qty: 1 },
  ]

  it('adds up line totals and lists missing items', () => {
    const b = buildStoreBasket(store(1), items, per({ a: 1.29 }))
    expect(b.total).toBe(2.58)
    expect(b.complete).toBe(false)
    expect(b.missing).toEqual([{ key: 'b', name: 'b' }])
  })

  it('never ranks an incomplete basket above a complete one, even when it is cheaper', () => {
    const complete = buildStoreBasket(store(1), items, all(5))
    const cheapButMissing = buildStoreBasket(store(2), items, per({ a: 0.5 }))
    const ranked = rankStoreBaskets([cheapButMissing, complete])
    expect(ranked.map((b) => b.store.id)).toEqual([1, 2])
  })

  it('orders complete by total, incomplete by number missing then total, and drops empty stores', () => {
    const three = [...items, { key: 'c', qty: 1 }]
    const c1 = buildStoreBasket(store(1), three, all(2))
    const c2 = buildStoreBasket(store(2), three, all(1))
    const miss1 = buildStoreBasket(store(3), three, per({ a: 9, b: 9 }))
    const miss2 = buildStoreBasket(store(4), three, per({ a: 0.1 }))
    const none = buildStoreBasket(store(5), three, () => null)
    const ranked = rankStoreBaskets([miss2, none, c1, miss1, c2])
    expect(ranked.map((b) => b.store.id)).toEqual([2, 1, 3, 4])
  })

  it('measures savings only between complete baskets', () => {
    const ranked = rankStoreBaskets([
      buildStoreBasket(store(1), items, all(2)),
      buildStoreBasket(store(2), items, all(3)),
      buildStoreBasket(store(3), items, per({ a: 0.1 })),
    ])
    const s = summarize(ranked)
    expect(s.cheapestComplete?.store.id).toBe(1)
    expect(s.spread).toBe(3)
    expect(s.incomplete).toHaveLength(1)
  })
})

describe('exact or similar', () => {
  it('turns lists saved before v1.1 into exact items', () => {
    const old = { key: 'ean:1', name: 'Mlijeko', size: '1 l', qty: 2, addedAt: 'x' }
    expect(normalizeListItem(old)).toEqual({ key: 'ean:1', name: 'Mlijeko', size: '1 l', qty: 2, match: 'exact', group: null, addedAt: 'x' })
  })

  it('keeps an item exact when its product has no similar group', () => {
    const items = addToList([], { key: 'p:1', name: 'Vegeta', size: null, match: 'similar', group: null })
    expect(items[0].match).toBe('exact')
  })

  it('lets the person switch an item between exact and similar', () => {
    let items = addToList([], { key: 'p:1', name: 'Mlijeko', size: '1 l', match: 'exact', group: 'g:1' })
    items = setMatch(items, 'p:1', 'similar')
    expect(items[0].match).toBe('similar')
    expect(setMatch(items, 'p:1', 'exact')[0].match).toBe('exact')
  })

  it('names missing items and keeps which product a store used', () => {
    const b = buildStoreBasket(
      store(1),
      [
        { key: 'p:1', qty: 2, match: 'similar' },
        { key: 'p:2', qty: 1 },
      ],
      (it) =>
        it.key === 'p:1'
          ? { effective_price: 0.99, used: { key: 'p:9', name: 'K Plus mlijeko', quantity: '1', unit: 'l', substitute: true } }
          : null,
      () => 'Vegeta',
    )
    expect(b.lines[0]).toMatchObject({ match: 'similar', line_total: 1.98, used: { key: 'p:9', substitute: true } })
    expect(b.missing).toEqual([{ key: 'p:2', name: 'Vegeta' }])
  })
})
