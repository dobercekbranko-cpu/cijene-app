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
  ProductAtBest,
  ProductExtras,
  ProductKey,
  SearchResult,
  SimilarProduct,
  Store,
  StorePrice,
  TrendsResponse,
  LeafletsResponse,
  PriceIndexResponse,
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
    family: p.family ?? null,
    pack_count: p.pack_count ?? null,
    category: categoryOf(p),
  }
}

const SAMPLE_CATEGORIES: [department: string, code: string, name: string, words: RegExp][] = [
  ['Voće i povrće', 'voce', 'Voće', /banan|jabuk/],
  ['Kruh i peciva', 'kruh', 'Kruh i tost', /kruh|kajzer/],
  ['Mliječno i jaja', 'mlijeko', 'Mlijeko', /mlijeko/],
  ['Mliječno i jaja', 'jaja', 'Jaja', /jaja/],
  ['Mliječno i jaja', 'jogurt', 'Jogurt i kefir', /jogurt|vrhnje/],
  ['Osnovne namirnice', 'ulje', 'Ulje i ocat', /ulje/],
  ['Osnovne namirnice', 'juhe', 'Juhe i instant jela', /juha|noodles/],
  ['Slatko i slano', 'cokolada', 'Čokolada i pralinei', /cokolad/],
  ['Pića', 'voda', 'Voda', /voda/],
  ['Pića', 'kava', 'Kava', /kava/],
]
const categoryOf = (p: MockProduct) => SAMPLE_CATEGORIES.find(([, , , w]) => w.test(fold(p.name)))?.[1] ?? null

/** A product at its best price in the shops of the comparison. */
function atBest(p: MockProduct, q: NearQuery): ProductAtBest {
  const rows = nearStores(q)
    .map(({ raw, store }) => ({ store, row: priceRow(p, raw) }))
    .filter((x): x is { store: Store; row: NonNullable<ReturnType<typeof priceRow>> } => x.row != null)
    .sort((a, b) => a.row.effective_price - b.row.effective_price || a.store.distance_km - b.store.distance_km)
  const best = rows[0]
  return {
    ...toProduct(p),
    min_price: best?.row.effective_price ?? null,
    max_price: rows.length ? rows[rows.length - 1].row.effective_price : null,
    regular_price: best?.row.special_price != null ? best.row.price : null,
    on_special: best?.row.special_price != null,
    weak: false,
    unit_price: best?.row.unit_price ?? null,
    unit_price_per: best?.row.unit_price_per ?? null,
    piece_price: best && p.pack_count ? money(best.row.effective_price / p.pack_count) : null,
    chains: [...new Set(rows.map((x) => x.store.chain))].sort(),
    store: best?.store ?? null,
    price_elsewhere: best ? null : Math.min(...p.chains.map((c) => regularPrice(p, c))),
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

function nearStores(q: NearQuery, chains: string[] | undefined = q.chains): { raw: MockStore; store: Store }[] {
  const radius = Math.min(30, Math.max(0.1, q.radius_km))
  return STORES.filter((s) => !chains?.length || chains.includes(s.chain))
    .map((raw) => ({ raw, store: toStore(raw, q) }))
    .filter((s) => (q.stores?.length ? q.stores.includes(s.store.id) : s.store.distance_km <= radius))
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

/** Made-up trend for the sample screens. */
/** Invented: a slow rise, and a coast that is dearer in summer. */
function sampleIndex(): PriceIndexResponse {
  const days: string[] = ['2025-05-16']
  for (let y = 2025, m = 6; y < 2027; m === 12 ? ((m = 1), y++) : m++) for (const d of ['01', '16']) days.push(`${y}-${String(m).padStart(2, '0')}-${d}`)
  const summer = days.map((d) => ({ '06': 0.01, '07': 0.03, '08': 0.035, '09': 0.015 })[d.slice(5, 7)] ?? 0.003)
  const rise = days.map((_, i) => i * 0.0012)
  const line = (k: number, s: number) => rise.map((x, i) => Math.round((x * k + (summer[i] - summer[0]) * s) * 1e5) / 1e5)
  const one = (region: PriceIndexResponse['series'][0]['region'], kind: 'all' | 'department' | 'chain', name: string, values: number[]) => ({ region, kind, name, chain_name: kind === 'chain' ? chainName(name) : null, values })
  const series = (['all', 'coast', 'inland'] as const).flatMap((r) => {
    const s = { all: 0.4, coast: 1, inland: 0 }[r]
    return [
      one(r, 'all', '', line(1, s)),
      ...['Mliječno i jaja', 'Meso i riba', 'Voće i povrće', 'Pića'].map((d, i) => one(r, 'department', d, line(1.6 - i * 0.7, s))),
      ...['konzum', 'spar', 'lidl'].map((c, i) => one(r, 'chain', c, line(1.3 - i * 0.4, i === 2 ? 0 : s))),
    ]
  })
  return { days, series: [...series, one('gap', 'all', '', summer), one('gap', 'chain', 'konzum', summer), one('gap', 'chain', 'lidl', summer.map(() => 0))] }
}

/** Drawn pages: no chain's leaflet is in the sample data. */
function sampleLeaflets(): LeafletsResponse {
  const day = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10)
  const drawn = (n: number, color: string) =>
    `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 420"><rect width="300" height="420" fill="${color}"/><rect x="24" y="96" width="252" height="300" rx="8" fill="#fff"/><text x="24" y="60" font-family="sans-serif" font-size="34" font-weight="700" fill="#fff">Primjer ${n}</text></svg>`)}`
  const page = 'https://example.com/'
  const one = (title: string, from: number, to: number, color: string, pages: number) => {
    const pictures = Array.from({ length: pages }, (_, i) => drawn(i + 1, color))
    return { title, valid_from: day(from), valid_to: day(to), url: page + title, frame_url: null, pictures, cover: pictures[0] ?? null }
  }
  const chain = (code: string, leaflets: LeafletsResponse['chains'][0]['leaflets'], readable = true) => ({ chain: code, chain_name: chainName(code), page, readable, checked: day(0), leaflets })
  return {
    chains: [
      chain('kaufland', [one('Tjedni letak', -2, 4, '#9b1c1c', 3), one('Tjedni letak', 5, 11, '#7a1f1f', 2)]),
      chain('konzum', [one('Katalog', -1, 6, '#b3261e', 3)]),
      chain('lidl', [one('Ponuda od ponedjeljka', -1, 5, '#0a4f9e', 0)]),
      chain('spar', [], false),
    ],
  }
}

function sampleTrends(days: number): TrendsResponse {
  const day = (back: number) => new Date(Date.now() - back * 86400e3).toISOString().slice(0, 10)
  const known = Math.min(days, 36)
  const points = Array.from({ length: known + 1 }, (_, i) => ({ date: day(known - i), change: Math.round((i * 0.03 + Math.sin(i / 4) * 0.12) * 100) / 100 }))
  const mover = (i: number, change: number) => {
    const p = PRODUCTS[i % PRODUCTS.length]
    const old_price = 2 + (i % 5) * 0.6
    return { key: keyOf(p), name: p.name, brand: p.brand, quantity: p.quantity, unit: p.unit, change, old_price, new_price: Math.round(old_price * (100 + change)) / 100, chains: 3 + (i % 4) }
  }
  return {
    from: day(known),
    until: day(0),
    change: points[points.length - 1].change,
    points,
    departments: [['Slatko i slano', 1.9], ['Mliječno i jaja', 1.4], ['Kruh i peciva', 0.8], ['Meso i riba', 0.5], ['Pića', 0], ['Voće i povrće', -1.2]].map(([name, change]) => ({ name: String(name), change: Number(change) })),
    chains: [['konzum', 'Konzum', 1.3, known], ['spar', 'Spar', 0.9, known], ['lidl', 'Lidl', 0.4, known], ['kaufland', 'Kaufland', -0.2, 8]].map(([chain, chain_name, change, back]) => ({ chain: String(chain), chain_name: String(chain_name), change: Number(change), from: day(Math.min(known, Number(back))) })),
    up: [22.5, 18, 14.4, 12, 9.1, 7.7].map((c, i) => mover(i, c)),
    down: [-25, -16.7, -11, -8.3].map((c, i) => mover(i + 7, c)),
  }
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
  const mock: CijeneApi = {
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
          const typed = fold(q).split(/\s+/).filter(Boolean)
          // The real API finds the nearest word by itself; the sample knows one mistake.
          const words = typed.map((w) => (w === 'pini' ? 'fini' : w))
          if (!words.length) return { results: [] }
          const limit = o.limit ?? 20
          const stores = (o.near ? nearStores(o.near).map((s) => s.raw) : STORES).filter((s) => !o.chains?.length || o.chains.includes(s.chain))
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
          return words.join() === typed.join() || !results.length ? { results } : { results, corrected: words.join(' ') }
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
          const packs = PRODUCTS.filter((x) => p.family && x.family === p.family && x.id !== p.id).map((x) => atBest(x, q))
          const here = new Set(prices.map((x) => x.store.chain))
          const elsewhere = p.chains
            .filter((c) => !here.has(c))
            .map((c) => ({ chain: c, chain_name: chainName(c), min_price: regularPrice(p, c), max_price: regularPrice(p, c) }))
          return { product: toProduct(p), prices, similar: similar.slice(0, 6), packs, elsewhere }
        },
        signal,
        ms,
      ),

    basket: (req, signal) =>
      wait(
        () => {
          if (req.items.length > MAX_BASKET_ITEMS) throw new ApiError(`Najviše ${MAX_BASKET_ITEMS} artikala.`, 400, 'too_many_items')
          const nameOf = (k: string) => findProduct(k)?.name ?? null // contract: null for an unknown key
          const baskets = nearStores({ ...req, chains: req.chains?.split(','), stores: req.stores?.split(',').map(Number) })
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
            if (q.category && categoryOf(p) !== q.category) continue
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

    nearest: (key, chain, from, signal) =>
      wait(
        () => {
          const p = mustFind(key)
          return {
            stores: nearStores({ ...from, radius_km: 30 }, [chain])
              .map(({ raw, store }) => ({ store, row: priceRow(p, raw) }))
              .filter((x) => x.row != null)
              .slice(0, 5)
              .map(({ store, row }) => ({ store, price: row!.price, special_price: row!.special_price, effective_price: row!.effective_price })),
          }
        },
        signal,
        ms,
      ),

    // Nobody answers there; a build for trying the notifications gives an address of its own.
    productsUrl: (keys, q) => `${import.meta.env.VITE_ALERTS_BASE ?? 'https://example.invalid/api/v1'}/products?keys=${keys.join(',')}&lat=${q.lat}&lon=${q.lon}`,
    products: (keys, q, signal) =>
      wait(() => ({ products: keys.map((k) => ({ k, p: findProduct(k) })).filter((x) => x.p).map(({ k, p }) => ({ ...atBest(p!, q), asked: k })) }), signal, ms),

    categories: (signal) =>
      wait(
        () => {
          const departments: { name: string; categories: { code: string; name: string; products: number }[] }[] = []
          for (const [dep, code, name] of SAMPLE_CATEGORIES) {
            const products = PRODUCTS.filter((p) => categoryOf(p) === code).length
            const d = departments.find((x) => x.name === dep)
            if (d) d.categories.push({ code, name, products })
            else departments.push({ name: dep, categories: [{ code, name, products }] })
          }
          return { departments }
        },
        signal,
        ms,
      ),

    categoryProducts: (code, q, signal) =>
      wait(
        () => {
          let products = PRODUCTS.filter((p) => categoryOf(p) === code).map((p) => atBest(p, q)).filter((p) => p.store)
          if (q.sort === 'discount') products = products.filter((p) => p.regular_price != null)
          if (q.sort === 'price') products.sort((a, b) => a.min_price! - b.min_price!)
          if (q.sort === 'unit') products.sort((a, b) => (a.unit_price ?? 1e9) - (b.unit_price ?? 1e9))
          return { total: products.length, next: null, products }
        },
        signal,
        ms,
      ),

    history: (key, days, signal) => wait(() => ({ series: historySeries(mustFind(key), days), approximate: true }), signal, ms),

    priceIndex: (signal) => wait(sampleIndex, signal, ms),

    comingOffers: (signal) =>
      wait(
        () => {
          const day = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10)
          const one = (id: number | null, name: string, price: number, now_price: number | null) => ({ key: id ? `p:${id}` : null, chain: 'kaufland', chain_name: 'Kaufland', name, size: '1 l', price, now_price, valid_from: day(3), valid_to: day(9), food: true })
          return { offers: [one(101, 'Dukat trajno mlijeko 2,8% m.m.', 0.89, 1.29), one(107, 'Primjer iz košarice', 1.09, 1.49), one(null, 'Primjer bez proizvoda', 2.49, null)] }
        },
        signal,
        ms,
      ),

    travel: (req, signal) =>
      wait(
        () => {
          const at = [req.from, ...req.to]
          const km = at.map((a) => at.map((b) => Math.round(distanceKm(a.lat, a.lon, b.lat, b.lon) * 130) / 100))
          return { mode: req.mode, km, minutes: km.map((row) => row.map((x) => Math.round(x * { car: 2, bike: 4, foot: 12 }[req.mode] * 10) / 10)) }
        },
        signal,
        ms,
      ),

    basketCountry: (req, signal) =>
      mock.basket({ ...req, radius_km: 1000, max_stores: 1000, chains: undefined, stores: undefined }, signal).then(({ stores }) => {
        const chains = new Map<string, { store: Store; total: number; found: number; same_total: number }>()
        for (const b of stores) {
          const c = chains.get(b.store.chain)
          if (!c) chains.set(b.store.chain, { store: b.store, total: b.total, found: b.lines.length, same_total: 1 })
          else if (c.total === b.total && c.found === b.lines.length) c.same_total++
        }
        return { items: req.items.length, stores_compared: stores.length, stores_complete: stores.filter((b) => b.complete).length, chains: [...chains.values()] }
      }),

    chainDifferences: (chain, signal) =>
      wait(
        () => ({
          chains: CHAINS.map((c, i) => ({ chain: c.code, chain_name: c.name, shops: 60 + i * 40, products: 9000 + i * 700, differ: 300 + i * 900, day: '2026-12-29' })),
          products: chain
            ? PRODUCTS.slice(0, 5).map((p, i) => ({
                ...toProduct(p),
                low: { price: 1.29 + i, shops: 12 - i, address: 'Ilica 1', city: 'Zagreb' },
                high: { price: 1.99 + i, shops: i + 1, address: 'Riva 5', city: 'Split' },
                shops: 60,
              }))
            : [],
        }),
        signal,
        ms,
      ),

    leaflets: (signal) => wait(sampleLeaflets, signal, ms),

    trends: (days, signal) => wait(() => sampleTrends(days), signal, ms),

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
  return mock
}
