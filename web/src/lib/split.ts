import type { Store, StoreBasket, TravelMode, TravelResponse } from '../api/types'
import { distanceKm } from './geo'
import { money } from './basket'

/** Straight-line km to minutes, which also covers streets not being straight; and what a second
 *  store takes besides the way: parking or locking the bicycle, walking in, queueing once more. */
export const TRAVEL: Record<TravelMode, { label: string; perKm: number; stop: number }> = {
  car: { label: 'Autom', perKm: 2.8, stop: 10 },
  bike: { label: 'Biciklom', perKm: 5, stop: 8 },
  foot: { label: 'Pješice', perKm: 16, stop: 7 },
}
/** Below this a second store is not worth mentioning. */
export const MIN_SAVING = 0.5

/** What an hour of the person's time is worth to them, in euros; 0 = do not count time. */
export const TIME_VALUES = [0, 5, 8, 12] as const

/** The second store is suggested only when it saves at least this many percent of the basket. */
export const SAVING_PERCENTS = [0, 5, 10, 15, 20] as const
export const DEFAULT_SAVING_PERCENT = 10

export interface SplitPart {
  store: Store
  /** Keys of the products to buy here. */
  keys: string[]
  total: number
}

export interface SplitPlan {
  parts: [SplitPart, SplitPart]
  total: number
  /** Against the cheapest store that has everything; null when no store does. */
  saving: number | null
  extraKm: number
  extraMinutes: number
  /** The extra time in euros, at the person's own rate. */
  timeCost: number
}

interface Point {
  lat: number
  lon: number
}
const km = (a: Point, b: Point) => distanceKm(a.lat, a.lon, b.lat, b.lon)

/**
 * The best way to split the basket between two nearby stores, or null when one store is as good.
 * Every product is bought in the cheaper of the two. Trip: you -> A -> B -> you, compared with the
 * trip to the cheapest store that has everything. Stores known only by their town are left out:
 * their distance is not real. minPercent: the least saving worth a second store, in percent of the
 * basket in one store.
 */
export function bestSplit(baskets: StoreBasket[], you: Point, eurPerHour = 0, minPercent = 0, mode: TravelMode = 'car'): SplitPlan | null {
  const stores = baskets.filter((b) => b.store.location_precision !== 'town' && b.lines.length > 0)
  const single = baskets.find((b) => b.complete) ?? null
  const keys = baskets.length ? [...baskets[0].lines.map((l) => l.key), ...baskets[0].missing.map((m) => m.key)] : []
  if (keys.length < 2) return null
  const prices = stores.map((b) => new Map(b.lines.map((l) => [l.key, l.line_total])))
  const singleKm = single && single.store.location_precision !== 'town' ? 2 * km(you, single.store) : null

  const least = Math.max(MIN_SAVING, single ? money((single.total * minPercent) / 100) : 0)

  let best: SplitPlan | null = null
  let bestCost = Infinity
  for (let i = 0; i < stores.length; i++) {
    for (let j = i + 1; j < stores.length; j++) {
      const a: SplitPart = { store: stores[i].store, keys: [], total: 0 }
      const b: SplitPart = { store: stores[j].store, keys: [], total: 0 }
      let covered = true
      for (const key of keys) {
        const pa = prices[i].get(key)
        const pb = prices[j].get(key)
        if (pa === undefined && pb === undefined) {
          covered = false
          break
        }
        const inA = pb === undefined || (pa !== undefined && pa <= pb)
        const part = inA ? a : b
        part.keys.push(key)
        part.total = money(part.total + (inA ? pa! : pb!))
      }
      if (!covered || !a.keys.length || !b.keys.length) continue
      const trip = km(you, a.store) + km(a.store, b.store) + km(b.store, you)
      // Without a single store to compare with, "extra" means beyond going to the nearer one.
      const base = singleKm ?? 2 * Math.min(km(you, a.store), km(you, b.store))
      const extraKm = Math.max(0, trip - base)
      const extraMinutes = Math.round(extraKm * TRAVEL[mode].perKm + TRAVEL[mode].stop)
      const timeCost = money((extraMinutes / 60) * eurPerHour)
      const total = money(a.total + b.total)
      const saving = single ? money(single.total - total) : null
      if (saving !== null && (saving < least || saving - timeCost < MIN_SAVING)) continue
      const cost = total + timeCost
      if (cost < bestCost - 0.005 || (Math.abs(cost - bestCost) <= 0.005 && best && extraKm < best.extraKm)) {
        bestCost = cost
        best = { parts: a.keys.length >= b.keys.length ? [a, b] : [b, a], total, saving, extraKm, extraMinutes, timeCost }
      }
    }
  }
  return best
}

/** Real times for a plan: places 0 = you, 1 and 2 = its two stores, 3 = the store that has everything (if any). */
export function realTrip(t: TravelResponse): { minutes: number; extraMinutes: number; extraKm: number } | null {
  const way = (m: (number | null)[][], ...stops: number[]) => stops.slice(1).reduce<number | null>((s, to, i) => (s === null || m[stops[i]]?.[to] == null ? null : s + m[stops[i]][to]!), 0)
  const least = (...x: (number | null)[]) => x.reduce<number | null>((a, b) => (a === null || (b !== null && b < a) ? b : a), null)
  const single = t.minutes.length > 3
  const trip = (m: (number | null)[][]) => least(way(m, 0, 1, 2, 0), way(m, 0, 2, 1, 0))
  const base = (m: (number | null)[][]) => (single ? way(m, 0, 3, 0) : least(way(m, 0, 1, 0), way(m, 0, 2, 0)))
  const [min, minBase, km, kmBase] = [trip(t.minutes), base(t.minutes), trip(t.km), base(t.km)]
  if (min === null || minBase === null || km === null || kmBase === null) return null
  return { minutes: Math.round(min), extraMinutes: Math.max(0, Math.round(min - minBase)) + TRAVEL[t.mode].stop, extraKm: Math.max(0, km - kmBase) }
}

export interface PairPlan {
  parts: [SplitPart, SplitPart]
  total: number
  /** Keys neither store has. */
  missing: string[]
}

/**
 * For a long list that no store and no two stores have in full: the two nearby stores that
 * together have the most of it, the cheaper pair among equals. Null when one store alone has as
 * much, or when a pair has everything (that is bestSplit's answer).
 */
export function fullestPair(baskets: StoreBasket[], you: Point): PairPlan | null {
  const stores = baskets.filter((b) => b.store.location_precision !== 'town' && b.lines.length > 0)
  const keys = baskets.length ? [...baskets[0].lines.map((l) => l.key), ...baskets[0].missing.map((m) => m.key)] : []
  const most = Math.max(0, ...baskets.map((b) => b.lines.length))
  if (keys.length < 3 || most === keys.length) return null
  const prices = stores.map((b) => new Map(b.lines.map((l) => [l.key, l.line_total])))
  let best: PairPlan | null = null
  let bestTrip = Infinity
  for (let i = 0; i < stores.length; i++) {
    for (let j = i + 1; j < stores.length; j++) {
      const a: SplitPart = { store: stores[i].store, keys: [], total: 0 }
      const b: SplitPart = { store: stores[j].store, keys: [], total: 0 }
      const missing: string[] = []
      for (const key of keys) {
        const pa = prices[i].get(key)
        const pb = prices[j].get(key)
        if (pa === undefined && pb === undefined) {
          missing.push(key)
          if (best && missing.length > best.missing.length) break
          continue
        }
        const inA = pb === undefined || (pa !== undefined && pa <= pb)
        const part = inA ? a : b
        part.keys.push(key)
        part.total = money(part.total + (inA ? pa! : pb!))
      }
      if (keys.length - missing.length <= most || (best && missing.length > best.missing.length) || !a.keys.length || !b.keys.length) continue
      const total = money(a.total + b.total)
      const trip = km(you, a.store) + km(a.store, b.store) + km(b.store, you)
      // The totals of two pairs compare only when they miss the same products.
      const same = best !== null && best.missing.length === missing.length
      if (same && best!.missing.join() === missing.join() ? total > best!.total || (total === best!.total && trip >= bestTrip) : same && trip >= bestTrip) continue
      best = { parts: a.keys.length >= b.keys.length ? [a, b] : [b, a], total, missing }
      bestTrip = trip
    }
  }
  return best && best.missing.length ? best : null
}
