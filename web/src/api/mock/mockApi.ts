// A stand-in for the real API that answers from ./data.ts with the contract's
// v1.1 shapes. Used while the API is not deployed, and in tests.

import { ApiError } from '../client'
import type {
  CijeneApi,
  HistoryPoint,
  HistorySeries,
  NearQuery,
  Offer,
  Product,
  ProductExtras,
  ProductKey,
  SearchResult,
  SimilarProduct,
  Store,
  StorePrice,
  UnitPer,
} from '../types'
import { buildStoreBasket, money, rankStoreBaskets, MAX_BASKET_ITEMS, type StoreChoice } from '../../lib/basket'
import { distanceKm } from '../../lib/geo'
import { fold } from '../../lib/text'
import { TOWNS } from '../../lib/towns'
import {
  CHAINS,
  CHAIN_LEVEL,
  GROUPS,
  OUT_OF_RANGE,
  PRODUCTS,
  SAMPLE_PRICE_DATE,
  STORES,
  STORE_EXCEPTIONS,
  keyOf,
  type MockProduct,
  type MockStore,
} from './data'

/** Small stable hash so the same product and chain always get the same invented numbers. */
function hash(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return (h >>> 0) / 4294967295
}

const chainName = (code: string) => CHAINS.find((c) => c.code === code)?.name ?? code
const SAMPLE_CREDIT = 'crtež za primjer podataka'

/** Resolve "p:<id>", and the aliases "ean:<barcode>" and "item:<id>" (item ids map to the same numbers here). */
export function findProduct(key: ProductKey): MockProduct | undefined {
  const [kind, val] = key.split(':')
  if (kind === 'p' || kind === 'item') return PRODUCTS.find((p) => String(p.id) === val)
  if (kind === 'ean') return PRODUCTS.find((p) => p.ean === val)
  return undefined
}

function mustFind(key: ProductKey): MockProduct {
  const p = findProduct(key)
  if (!p) throw new ApiError('Proizvod nije pronađen.', 404, 'product_not_found')
  return p
}

function extras(p: MockProduct): ProductExtras & { image_url: string | null } {
  const img = p.image ? `./sample/${p.image}` : null
  return {
    image_url: img,
    thumb_url: img,
    image_credit: img ? SAMPLE_CREDIT : null,
    image_source_page: null,
    similar_group: p.group,
    similar_group_label: p.group ? (GROUPS[p.group] ?? null) : null,
    per_kg: p.per_kg ?? false,
  }
}

function regularPrice(p: MockProduct, chain: string): number {
  const jitter = 0.97 + hash(keyOf(p) + chain) * 0.08
  return money(p.base * (CHAIN_LEVEL[chain] ?? 1) * jitter)
}

/** Price per kg, l or piece, for comparing pack sizes. */
function unitPrice(p: MockProduct, price: number): { unit_price: number | null; unit_price_per: UnitPer | null } {
  const qty = Number(p.quantity)
  if (!(qty > 0)) return { unit_price: null, unit_price_per: null }
  if (p.unit === 'g') return { unit_price: money((price / qty) * 1000), unit_price_per: 'kg' }
  if (p.unit === 'ml') return { unit_price: money((price / qty) * 1000), unit_price_per: 'l' }
  if (p.unit === 'kg') return { unit_price: money(price / qty), unit_price_per: 'kg' }
  if (p.unit === 'l') return { unit_price: money(price / qty), unit_price_per: 'l' }
  if (p.unit === 'kom') return { unit_price: money(price / qty), unit_price_per: 'kom' }
  return { unit_price: null, unit_price_per: null }
}

function priceRow(p: MockProduct, s: MockStore): Omit<StorePrice, 'store'> | null {
  const key = keyOf(p)
  if (!p.chains.includes(s.chain)) return null
  if (OUT_OF_RANGE[s.id]?.includes(key)) return null
  const price = STORE_EXCEPTIONS[s.id]?.[key] ?? regularPrice(p, s.chain)
  let special_price: number | null = null
  let best_price_30: number | null = money(price * (0.95 + hash(key + s.chain + 'b') * 0.05))
  if (p.specials?.[s.chain]) {
    special_price = money(price * (1 - p.specials[s.chain]))
    best_price_30 = special_price
  } else if (p.fakeSpecial === s.chain) {
    special_price = money(price * 0.92)
    best_price_30 = money(price * 0.84)
  }
  const effective_price = special_price ?? price
  const anchor_price = hash(key + 'anchor') > 0.3 ? money(price * (0.9 + hash(key + s.chain + 'a') * 0.08)) : null
  return {
    price,
    special_price,
    effective_price,
    ...unitPrice(p, effective_price),
    anchor_price,
    anchor_price_date: null,
    best_price_30,
    sale_type: special_price != null ? 'akcija' : null,
    available: true,
    price_date: s.price_date,
  }
}

function toStore(s: MockStore, q: NearQuery): Store {
  return {
    id: s.id,
    chain: s.chain,
    chain_name: chainName(s.chain),
    type: s.type,
    address: s.address,
    city: s.city,
    lat: s.lat,
    lon: s.lon,
    distance_km: Math.round(distanceKm(q.lat, q.lon, s.lat, s.lon) * 100) / 100,
    location_precision: s.location_precision,
    price_date: s.price_date,
  }
}

function nearStores(q: NearQuery, chains?: string[]): { raw: MockStore; store: Store }[] {
  const radius = Math.min(30, Math.max(0.1, q.radius_km))
  return STORES.filter((s) => !chains?.length || chains.includes(s.chain))
    .map((raw) => ({ raw, store: toStore(raw, q) }))
    .filter((s) => s.store.distance_km <= radius)
    .sort((a, b) => a.store.distance_km - b.store.distance_km)
}

function toProduct(p: MockProduct): Product {
  return { key: keyOf(p), name: p.name, brand: p.brand, quantity: p.quantity, unit: p.unit, ...extras(p) }
}

const groupMembers = (group: string | null) => (group ? PRODUCTS.filter((x) => x.group === group) : [])

/** For a "similar" item: the store's cheapest product of the group, by price per kg/l/piece. */
function cheapestInGroup(p: MockProduct, s: MockStore): { product: MockProduct; row: Omit<StorePrice, 'store'> } | null {
  let best: { product: MockProduct; row: Omit<StorePrice, 'store'> } | null = null
  for (const m of groupMembers(p.group)) {
    const row = priceRow(m, s)
    if (!row) continue
    const per = row.unit_price ?? row.effective_price
    const bestPer = best ? (best.row.unit_price ?? best.row.effective_price) : Infinity
    if (per < bestPer) best = { product: m, row }
  }
  return best
}

function wait<T>(value: () => T, signal?: AbortSignal, ms = 220): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => {
      try {
        resolve(value())
      } catch (e) {
        reject(e)
      }
    }, ms)
    signal?.addEventListener('abort', () => {
      clearTimeout(t)
      reject(new DOMException('Aborted', 'AbortError'))
    })
  })
}

function historySeries(p: MockProduct, days: number): HistorySeries[] {
  const key = keyOf(p)
  const end = new Date(SAMPLE_PRICE_DATE + 'T12:00:00Z')
  return p.chains.map((chain) => {
    const stores = STORES.filter((s) => s.chain === chain)
    const today = stores.map((s) => priceRow(p, s)).filter((r): r is NonNullable<typeof r> => r != null)
    const curMin = today.length ? Math.min(...today.map((r) => r.effective_price)) : regularPrice(p, chain)
    const curMax = today.length ? Math.max(...today.map((r) => r.effective_price)) : curMin
    const points: HistoryPoint[] = []
    // Walk backwards: mostly flat with occasional price steps and short promotions.
    let level = regularPrice(p, chain)
    for (let i = 0; i < days; i++) {
      const d = new Date(end)
      d.setUTCDate(d.getUTCDate() - i)
      const date = d.toISOString().slice(0, 10)
      if (i === 0) {
        points.push({ date, min: curMin, max: curMax })
        continue
      }
      const r = hash(key + chain + date)
      if (r < 0.025) level = money(level * (r < 0.012 ? 0.96 : 0.97)) // older prices were a little lower
      const promo = hash(key + chain + Math.floor(i / 9)) < 0.12
      const min = promo ? money(level * 0.85) : level
      const spread = hash(chain + key) > 0.6 ? money(level * 0.04) : 0
      points.push({ date, min, max: money(Math.max(min, level) + spread) })
    }
    return { chain, chain_name: chainName(chain), points: points.reverse() }
  })
}

export function createMockApi(opts: { delayMs?: number } = {}): CijeneApi {
  const ms = opts.delayMs ?? 220
  return {
    isSample: true,
    meta: (signal) =>
      wait(
        () => ({
          latest_price_date: SAMPLE_PRICE_DATE,
          data_credit: 'Podaci: Cijene.dev',
          chains: CHAINS.map((c) => ({
            code: c.code,
            name: c.name,
            stores: STORES.filter((s) => s.chain === c.code).length,
            price_date: SAMPLE_PRICE_DATE,
          })),
        }),
        signal,
        ms,
      ),

    search: (q, o = {}, signal) =>
      wait(
        () => {
          const words = fold(q).split(/\s+/).filter(Boolean)
          if (!words.length) return { results: [] }
          const limit = o.limit ?? 20
          const stores = o.near ? nearStores(o.near).map((s) => s.raw) : STORES
          const results: SearchResult[] = []
          for (const p of PRODUCTS) {
            const hay = fold([p.name, p.brand ?? '', p.ean ?? ''].join(' '))
            if (!words.every((w) => hay.includes(w))) continue
            if (o.chains?.length && !p.chains.some((c) => o.chains!.includes(c))) continue
            const prices = stores.map((s) => priceRow(p, s)?.effective_price).filter((x): x is number => x != null)
            if (!prices.length) continue // nothing nearby
            results.push({
              key: keyOf(p),
              ean: p.ean,
              name: p.name,
              brand: p.brand,
              quantity: p.quantity,
              unit: p.unit,
              chains: p.chains,
              ...extras(p),
              min_price: Math.min(...prices),
              max_price: Math.max(...prices),
            })
            if (results.length >= limit) break
          }
          return { results }
        },
        signal,
        ms,
      ),

    storesNear: (q, signal) => wait(() => ({ stores: nearStores(q, q.chains).map((s) => s.store) }), signal, ms),

    productPrices: (key, q, signal) =>
      wait(
        () => {
          const p = mustFind(key)
          const near = nearStores(q)
          const prices: StorePrice[] = near
            .map(({ raw, store }) => {
              const row = priceRow(p, raw)
              return row ? { store, ...row } : null
            })
            .filter((x): x is StorePrice => x != null)
            .sort((a, b) => a.effective_price - b.effective_price || a.store.distance_km - b.store.distance_km)

          // Similar products: the rest of the group, each with its cheapest nearby price.
          const similar: SimilarProduct[] = []
          for (const m of groupMembers(p.group)) {
            if (m.id === p.id) continue
            let best: StorePrice | null = null
            for (const { raw, store } of near) {
              const row = priceRow(m, raw)
              if (row && (!best || row.effective_price < best.effective_price)) best = { store, ...row }
            }
            if (!best) continue
            similar.push({
              key: keyOf(m),
              name: m.name,
              brand: m.brand,
              quantity: m.quantity,
              unit: m.unit,
              ...extras(m),
              effective_price: best.effective_price,
              unit_price: best.unit_price,
              unit_price_per: best.unit_price_per,
              store: best.store,
            })
          }
          similar.sort((a, b) => (a.unit_price ?? a.effective_price) - (b.unit_price ?? b.effective_price))
          return { product: toProduct(p), prices, similar: similar.slice(0, 6) }
        },
        signal,
        ms,
      ),

    basket: (req, signal) =>
      wait(
        () => {
          if (req.items.length > MAX_BASKET_ITEMS) throw new ApiError(`Najviše ${MAX_BASKET_ITEMS} artikala.`, 400, 'too_many_items')
          const nameOf = (k: string) => findProduct(k)?.name ?? null // contract: null for an unknown key
          const baskets = nearStores(req)
            .slice(0, req.max_stores ?? 30)
            .map(({ raw, store }) =>
              buildStoreBasket(
                store,
                req.items,
                (item): StoreChoice | null => {
                  const p = findProduct(item.key)
                  if (!p) return null // unknown key: missing everywhere, not an error
                  if (item.match === 'similar' && p.group) {
                    const best = cheapestInGroup(p, raw)
                    if (!best) return null
                    return {
                      effective_price: best.row.effective_price,
                      used: {
                        key: keyOf(best.product),
                        name: best.product.name,
                        quantity: best.product.quantity,
                        unit: best.product.unit,
                        substitute: best.product.id !== p.id,
                      },
                    }
                  }
                  const row = priceRow(p, raw)
                  return row ? { effective_price: row.effective_price } : null
                },
                nameOf,
              ),
            )
          return { stores: rankStoreBaskets(baskets) }
        },
        signal,
        ms,
      ),

    offers: (q, signal) =>
      wait(
        () => {
          const offers: Offer[] = []
          for (const p of PRODUCTS) {
            let best: Offer | null = null
            for (const { raw, store } of nearStores(q, q.chains)) {
              const row = priceRow(p, raw)
              if (!row || row.special_price == null) continue
              const percent_off = Math.round((1 - row.special_price / row.price) * 100)
              if (best && best.percent_off >= percent_off) continue
              best = {
                ...toProduct(p),
                regular_price: row.price,
                special_price: row.special_price,
                percent_off,
                weak: row.best_price_30 != null && row.best_price_30 < row.special_price - 0.005,
                store,
              }
            }
            if (best) offers.push(best)
          }
          offers.sort((a, b) => b.percent_off - a.percent_off)
          return { offers: offers.slice(0, q.limit ?? 40) }
        },
        signal,
        ms,
      ),

    history: (key, days, signal) => wait(() => ({ series: historySeries(mustFind(key), days), approximate: true }), signal, ms),

    places: (q, signal) =>
      wait(
        () => {
          const f = fold(q.trim())
          if (f.length < 2) return { places: [] }
          return { places: TOWNS.filter((t) => fold(t.name).includes(f)).slice(0, 10) }
        },
        signal,
        ms,
      ),
  }
}
