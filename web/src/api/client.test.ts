import { describe, expect, it, vi } from 'vitest'
import { ApiError, createHttpApi, normalizeBasket } from './client'
import { chooseApi } from './index'
import { createMockApi } from './mock/mockApi'
import { judgeDiscount } from '../lib/discount'
import { fold } from '../lib/text'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}
const urlOf = (fetchFn: ReturnType<typeof vi.fn>, call: number) => (fetchFn.mock.calls[call] as unknown[])[0]
const initOf = (fetchFn: ReturnType<typeof vi.fn>, call: number) => (fetchFn.mock.calls[call] as unknown[])[1] as RequestInit

describe('HTTP client', () => {
  it('builds contract URLs with the base URL and query', async () => {
    const fetchFn = vi.fn(async () => jsonResponse({ results: [] }))
    const api = createHttpApi('https://x.test/api/v1/', fetchFn as unknown as typeof fetch)
    await api.search('mlijeko', { limit: 5, chains: ['konzum', 'spar'] })
    expect(urlOf(fetchFn, 0)).toBe('https://x.test/api/v1/search?q=mlijeko&limit=5&chains=konzum%2Cspar')

    await api.productPrices('p:385', { lat: 45.8, lon: 15.9, radius_km: 3 })
    expect(urlOf(fetchFn, 1)).toBe('https://x.test/api/v1/products/p%3A385/prices?lat=45.8&lon=15.9&radius_km=3')
  })

  it('sends nearby search, chain filter, match and town lookup (v1.1)', async () => {
    const fetchFn = vi.fn(async () => jsonResponse({ results: [], stores: [], places: [] }))
    const api = createHttpApi('https://x.test/api/v1', fetchFn as unknown as typeof fetch)
    await api.search('jaja', { near: { lat: 45.8, lon: 15.9, radius_km: 3 } })
    expect(urlOf(fetchFn, 0)).toBe('https://x.test/api/v1/search?q=jaja&limit=20&lat=45.8&lon=15.9&radius_km=3')
    await api.storesNear({ lat: 1, lon: 2, radius_km: 3, chains: ['lidl'] })
    expect(urlOf(fetchFn, 1)).toBe('https://x.test/api/v1/stores/near?lat=1&lon=2&radius_km=3&chains=lidl')
    await api.basket({ items: [{ key: 'p:1', qty: 2, match: 'similar' }], lat: 1, lon: 2, radius_km: 3 })
    expect(initOf(fetchFn, 2).method).toBe('POST')
    expect(JSON.parse(initOf(fetchFn, 2).body as string)).toEqual({ items: [{ key: 'p:1', qty: 2, match: 'similar' }], lat: 1, lon: 2, radius_km: 3 })
    await api.places('zapr')
    expect(urlOf(fetchFn, 3)).toBe('https://x.test/api/v1/places?q=zapr')
  })

  it('reads v1 basket answers that list missing items as bare keys', () => {
    const v1 = { stores: [{ store: {} as never, total: 1, complete: false, missing: ['ean:1'] as never, lines: [] }] }
    expect(normalizeBasket(v1, new Map([['ean:1', 'Mlijeko']])).stores[0].missing).toEqual([{ key: 'ean:1', name: 'Mlijeko' }])
    const unknown = { stores: [{ store: {} as never, total: 0, complete: false, missing: [{ key: 'p:9', name: null }], lines: [] }] }
    expect(normalizeBasket(unknown).stores[0].missing).toEqual([{ key: 'p:9', name: null }])
  })

  it('passes the Croatian error message from the API through', async () => {
    const fetchFn = vi.fn(async () => jsonResponse({ error: 'Proizvod nije pronađen.', code: 'product_not_found' }, 404))
    const api = createHttpApi('https://x.test/api/v1', fetchFn as unknown as typeof fetch)
    await expect(api.history('p:0', 30)).rejects.toMatchObject({ message: 'Proizvod nije pronađen.', code: 'product_not_found', status: 404 })
  })

  it('quietly tries once more when the server fails for a moment, also for the basket', async () => {
    let n = 0
    const flaky = vi.fn(async () => (n++ === 0 ? jsonResponse({ error: 'Baza je zauzeta.' }, 500) : jsonResponse({ results: [], stores: [] })))
    const api = createHttpApi('https://x.test/api/v1', flaky as unknown as typeof fetch, 0)
    await expect(api.search('mlijeko')).resolves.toMatchObject({ results: [] })
    expect(flaky).toHaveBeenCalledTimes(2)
    n = 0
    await api.basket({ items: [{ key: 'p:1', qty: 1 }], lat: 1, lon: 2, radius_km: 3 })
    expect(flaky).toHaveBeenCalledTimes(4)
  })

  it('gives up after the second failure and never repeats a request that was refused', async () => {
    const down = vi.fn(async () => jsonResponse({ error: 'Baza je zauzeta.' }, 503))
    await expect(createHttpApi('https://x.test', down as unknown as typeof fetch, 0).meta()).rejects.toMatchObject({ status: 503 })
    expect(down).toHaveBeenCalledTimes(2)
    const refused = vi.fn(async () => jsonResponse({ error: 'Upišite barem 2 znaka.' }, 400))
    await expect(createHttpApi('https://x.test', refused as unknown as typeof fetch, 0).search('m')).rejects.toMatchObject({ status: 400 })
    expect(refused).toHaveBeenCalledTimes(1)
  })

  it('does not try again when the person has already moved on', async () => {
    const ctrl = new AbortController()
    const down = vi.fn(async () => (ctrl.abort(), jsonResponse({}, 500)))
    await expect(createHttpApi('https://x.test', down as unknown as typeof fetch, 5).search('mlijeko', {}, ctrl.signal)).rejects.toMatchObject({ name: 'AbortError' })
    expect(down).toHaveBeenCalledTimes(1)
  })

  it('asks for offers nearby (v1.2)', async () => {
    const fetchFn = vi.fn(async () => jsonResponse({ offers: [] }))
    await createHttpApi('https://x.test/api/v1', fetchFn as unknown as typeof fetch).offers({ lat: 1, lon: 2, radius_km: 3, chains: ['spar'], limit: 10 })
    expect(urlOf(fetchFn, 0)).toBe('https://x.test/api/v1/offers?lat=1&lon=2&radius_km=3&limit=10&chains=spar')
  })

  it('turns a network failure into a friendly error', async () => {
    const api = createHttpApi('https://x.test/api/v1', (async () => {
      throw new TypeError('Failed to fetch')
    }) as unknown as typeof fetch)
    await expect(api.meta()).rejects.toBeInstanceOf(ApiError)
  })

  it('uses sample data unless told otherwise', () => {
    expect(chooseApi({}).isSample).toBe(true)
    expect(chooseApi({ VITE_USE_MOCK: 'false' }).isSample).toBe(true) // no URL: still sample
    expect(chooseApi({ VITE_USE_MOCK: 'false', VITE_API_BASE_URL: 'https://x.test/api/v1' }).isSample).toBe(false)
  })
})

describe('sample data API (contract v1.1 shapes)', () => {
  const api = createMockApi({ delayMs: 0 })
  const zagreb = { lat: 45.8131, lon: 15.9775, radius_km: 3 }

  it('searches without caring about č, ć, š, ž, đ', async () => {
    const r = await api.search('cokolada')
    expect(r.results.some((x) => x.name.includes('čokolada'))).toBe(true)
    expect(fold('Đakovo Šećer')).toBe('djakovo secer')
  })

  it('gives search prices for nearby stores only', async () => {
    const split = await api.search('mlijeko', { near: { lat: 43.5081, lon: 16.4402, radius_km: 3 } }) // no sample stores in Split
    expect(split.results).toEqual([])
    expect((await api.search('mlijeko', { near: zagreb })).results.length).toBeGreaterThan(0)
  })

  it('returns stores within the radius, nearest first, and filters by chain', async () => {
    const { stores } = await api.storesNear({ ...zagreb, radius_km: 1 })
    expect(stores.length).toBeGreaterThan(0)
    expect(stores.every((s) => s.distance_km <= 1)).toBe(true)
    const d = stores.map((s) => s.distance_km)
    expect(d).toEqual([...d].sort((a, b) => a - b))
    const lidl = await api.storesNear({ ...zagreb, radius_km: 5, chains: ['lidl'] })
    expect(lidl.stores.every((s) => s.chain === 'lidl')).toBe(true)
  })

  it('accepts barcode keys as aliases of the main product key', async () => {
    const r = await api.productPrices('ean:3850104047019', zagreb)
    expect(r.product.key).toBe('p:101')
  })

  it('lists product prices cheapest first, each with its publication date and unit', async () => {
    const r = await api.productPrices('p:101', zagreb)
    const p = r.prices.map((x) => x.effective_price)
    expect(p).toEqual([...p].sort((a, b) => a - b))
    expect(r.prices.every((x) => /^\d{4}-\d{2}-\d{2}$/.test(x.price_date))).toBe(true)
    expect(r.prices[0].unit_price_per).toBe('l')
  })

  it('lists similar products apart, never mixing in lactose-free milk', async () => {
    const r = await api.productPrices('p:101', zagreb)
    expect(r.similar!.length).toBeGreaterThan(0)
    expect(r.similar!.every((s) => s.key !== 'p:101')).toBe(true)
    expect(r.similar!.some((s) => /bez laktoze/i.test(s.name))).toBe(false)
  })

  it('ranks the basket with complete stores first', async () => {
    const r = await api.basket({ ...zagreb, radius_km: 5, items: [{ key: 'p:104', qty: 1 }, { key: 'p:110', qty: 2 }] })
    const firstIncomplete = r.stores.findIndex((s) => !s.complete)
    if (firstIncomplete >= 0) expect(r.stores.slice(firstIncomplete).every((s) => !s.complete)).toBe(true)
    expect(r.stores[0].complete).toBe(true)
  })

  it("uses each store's cheapest similar product, marked as a substitute", async () => {
    const near5 = { ...zagreb, radius_km: 5 }
    // K Plus eggs are sold only by Konzum: as an exact item, only Konzum stores are complete.
    const exact = await api.basket({ ...near5, items: [{ key: 'p:118', qty: 1, match: 'exact' }] })
    expect(exact.stores.filter((s) => s.complete).every((s) => s.store.chain === 'konzum')).toBe(true)

    const similar = await api.basket({ ...near5, items: [{ key: 'p:118', qty: 1, match: 'similar' }] })
    const lidl = similar.stores.find((s) => s.store.chain === 'lidl')!
    expect(lidl.complete).toBe(true)
    expect(lidl.lines[0].used).toMatchObject({ substitute: true, unit: 'kom' })
  })

  it('lists an unknown key as missing, with a name, instead of failing', async () => {
    const r = await api.basket({ ...zagreb, items: [{ key: 'p:101', qty: 1 }, { key: 'p:999999', qty: 1 }] })
    expect(r.stores[0].missing).toEqual([{ key: 'p:999999', name: null }])
  })

  it('lists offers once each, biggest discount first, and marks weak ones', async () => {
    const { offers } = await api.offers({ ...zagreb, radius_km: 5 })
    expect(offers.length).toBeGreaterThan(3)
    expect(new Set(offers.map((o) => o.key)).size).toBe(offers.length)
    const off = offers.map((o) => o.percent_off)
    expect(off).toEqual([...off].sort((a, b) => b - a))
    expect(offers.some((o) => o.weak)).toBe(true)
  })

  it('finds towns by the first letters', async () => {
    expect((await api.places('zapr')).places[0].name).toBe('Zaprešić')
  })

  it('gives one history point per day, with chain names', async () => {
    const r = await api.history('p:101', 30)
    expect(r.series[0].points).toHaveLength(30)
    expect(r.series[0].chain_name).toBeTruthy()
  })
})

describe('honest discount hint', () => {
  it('calls a special real when it beats the 30-day low', () => {
    expect(judgeDiscount({ price: 2, special_price: 1.5, anchor_price: null, best_price_30: 1.5 }).kind).toBe('real')
  })
  it('flags a special that was cheaper within 30 days', () => {
    expect(judgeDiscount({ price: 2, special_price: 1.8, anchor_price: null, best_price_30: 1.6 })).toMatchObject({ kind: 'weak', low30: 1.6 })
  })
  it('says nothing without a special price', () => {
    expect(judgeDiscount({ price: 2, special_price: null, anchor_price: 1.9, best_price_30: 1.9 }).kind).toBe('none')
  })
})
