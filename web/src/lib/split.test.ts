import { describe, expect, it } from 'vitest'
import type { Store, StoreBasket } from '../api/types'
import { bestSplit, fullestPair, realTrip } from './split'

const YOU = { lat: 45.81, lon: 15.98 }
const store = (id: number, dLat: number, precision: Store['location_precision'] = 'address'): Store => ({
  id, chain: 'c' + id, chain_name: 'C' + id, type: null, address: 'Ulica ' + id, city: 'Zagreb',
  lat: YOU.lat + dLat, lon: YOU.lon, distance_km: Math.abs(dLat) * 111, location_precision: precision, price_date: '2026-12-01',
})
/** prices: {product: price}; products not listed are missing. */
const basket = (s: Store, all: string[], prices: Record<string, number>): StoreBasket => {
  const lines = all.filter((k) => k in prices).map((k) => ({ key: k, qty: 1, effective_price: prices[k], line_total: prices[k] }))
  const missing = all.filter((k) => !(k in prices)).map((k) => ({ key: k, name: k }))
  return { store: s, lines, missing, complete: !missing.length, total: lines.reduce((t, l) => t + l.line_total, 0) }
}
const ITEMS = ['kruh', 'mlijeko', 'kava']

it('compares the real way through two stores with the way to one', () => {
  const m = (rows: (number | null)[][]) => ({ mode: 'car' as const, minutes: rows, km: rows })
  // you, A, B, and the store with everything
  expect(realTrip(m([[0, 5, 9, 6], [5, 0, 3, 1], [8, 4, 0, 1], [6, 1, 1, 0]]))).toEqual({ minutes: 16, extraMinutes: 14, extraKm: 4 })
  // without such a store: more than to the nearer of the two
  expect(realTrip(m([[0, 5, 9], [5, 0, 3], [8, 4, 0]]))).toMatchObject({ minutes: 16, extraMinutes: 16 })
  expect(realTrip(m([[0, 5, null], [5, 0, null], [8, 4, 0]]))).toBeNull()
})

describe('splitting a basket between two stores', () => {
  const a = basket(store(1, 0.005), ITEMS, { kruh: 1, mlijeko: 1, kava: 10 }) // 12
  const b = basket(store(2, 0.01), ITEMS, { kruh: 3, mlijeko: 3, kava: 6 }) // 12

  it('buys each product where it is cheaper and says what that saves', () => {
    const p = bestSplit([a, b], YOU)!
    expect(p.total).toBe(8)
    expect(p.saving).toBe(4)
    expect(p.parts[0]).toMatchObject({ keys: ['kruh', 'mlijeko'], total: 2 })
    expect(p.parts[1]).toMatchObject({ keys: ['kava'], total: 6 })
    expect(p.parts[0].store.id).toBe(1)
  })

  it('counts the extra way and time, and gives up when time costs more than it saves', () => {
    const p = bestSplit([a, b], YOU)!
    expect(p.extraKm).toBeCloseTo(1.11, 1) // to B and back instead of A and back
    expect(p.extraMinutes).toBe(13)
    expect(p.timeCost).toBe(0)
    expect(bestSplit([a, b], YOU, 8)!.timeCost).toBeCloseTo(1.73, 1)
    expect(bestSplit([a, b], YOU, 20)).toBeNull()
  })

  it('asks for a saving that is large enough', () => {
    expect(bestSplit([a, b], YOU, 0, 30)!.saving).toBe(4) // 33 % of 12
    expect(bestSplit([a, b], YOU, 0, 35)).toBeNull()
    // With no store that has everything there is no percent to ask for.
    expect(bestSplit([basket(store(1, 0.005), ITEMS, { kruh: 1, mlijeko: 1 }), basket(store(2, 0.01), ITEMS, { kava: 6 })], YOU, 0, 50)!.saving).toBeNull()
  })

  it('says nothing when one store is as cheap', () => {
    const cheap = basket(store(3, 0.002), ITEMS, { kruh: 1, mlijeko: 1, kava: 6.2 })
    expect(bestSplit([cheap, a, b], YOU)).toBeNull()
  })

  it('helps when no store has everything', () => {
    const p = bestSplit([basket(store(1, 0.005), ITEMS, { kruh: 1, mlijeko: 1 }), basket(store(2, 0.01), ITEMS, { kava: 6, mlijeko: 2 })], YOU)!
    expect(p.saving).toBeNull()
    expect(p.total).toBe(8)
  })

  it('never leaves a product out', () => {
    expect(bestSplit([basket(store(1, 0.005), ITEMS, { kruh: 1 }), basket(store(2, 0.01), ITEMS, { kava: 6 })], YOU)).toBeNull()
  })

  it('leaves out stores whose place is only known to the town', () => {
    const far = basket(store(2, 0.01, 'town'), ITEMS, { kruh: 3, mlijeko: 3, kava: 6 })
    expect(bestSplit([a, far], YOU)).toBeNull()
  })

  it('needs at least two products', () => {
    expect(bestSplit([basket(store(1, 0.005), ['kruh'], { kruh: 1 }), basket(store(2, 0.01), ['kruh'], { kruh: 3 })], YOU)).toBeNull()
  })
})

describe('a list that no two stores have in full', () => {
  const all = ['kruh', 'mlijeko', 'kava', 'riža', 'šafran']
  const a = basket(store(1, 0.005), all, { kruh: 1, mlijeko: 1 })
  const b = basket(store(2, 0.01), all, { mlijeko: 0.9, kava: 6, riža: 2 })
  const c = basket(store(3, -0.004), all, { kruh: 1, kava: 7 })

  it('names the pair that has the most of it and what neither has', () => {
    const p = fullestPair([a, b, c], YOU)!
    expect(p.missing).toEqual(['šafran'])
    expect(p.parts.map((x) => x.store.id)).toEqual([2, 1])
    expect(p.total).toBe(9.9)
  })

  it('takes the cheaper of two pairs that miss the same', () => {
    const d = basket(store(4, 0.02), all, { kruh: 0.5 })
    expect(fullestPair([a, b, d], YOU)!.total).toBe(9.4)
  })

  it('says nothing when one store has as much, or when two have it all', () => {
    expect(fullestPair([b, basket(store(5, 0.01), all, { kava: 5 })], YOU)).toBeNull()
    expect(fullestPair([a, basket(store(6, 0.01), all, { kava: 5, riža: 1, šafran: 4 })], YOU)).toBeNull()
  })
})
