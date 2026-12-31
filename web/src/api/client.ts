import type {
  BasketRequest,
  CategoriesResponse,
  CategoryProductsResponse,
  BasketResponse,
  CijeneApi,
  HistoryDays,
  HistoryResponse,
  TrendsResponse,
  LeafletsResponse,
  CountryBasketResponse,
  TravelResponse,
  ComingOffersResponse,
  PriceIndexResponse,
  ChainDifferencesResponse,
  MetaResponse,
  NearQuery,
  NearestResponse,
  OffersResponse,
  PlacesResponse,
  ProductKey,
  ProductPricesResponse,
  ProductsResponse,
  SearchResponse,
  StoresNearResponse,
} from './types'
import { orCopy, questionKey } from '../lib/offline'

/** An error from the API, with the Croatian message the API sent (or our own). */
export class ApiError extends Error {
  readonly status: number
  readonly code: string
  constructor(message: string, status: number, code: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }
}

type FetchFn = typeof fetch

/** Answers that usually pass by themselves: the server or its database was busy for a moment. */
const PASSING = [500, 502, 503, 504]
const RETRY_MS = 700

function pause(ms: number, signal?: AbortSignal | null): Promise<void> {
  return new Promise((resolve, reject) => {
    const stop = () => {
      clearTimeout(t)
      reject(new DOMException('Aborted', 'AbortError'))
    }
    const t = setTimeout(() => {
      signal?.removeEventListener('abort', stop)
      resolve()
    }, ms)
    if (signal?.aborted) stop()
    else signal?.addEventListener('abort', stop, { once: true })
  })
}

function trimSlash(s: string): string {
  return s.replace(/\/+$/, '')
}

function queryOf(query?: Record<string, string>): string {
  return query && Object.keys(query).length ? '?' + new URLSearchParams(query).toString() : ''
}

function near(q: NearQuery): Record<string, string> {
  return {
    lat: String(q.lat),
    lon: String(q.lon),
    radius_km: String(q.radius_km),
    ...(q.chains?.length ? { chains: q.chains.join(',') } : {}),
    ...(q.stores?.length ? { stores: q.stores.join(',') } : {}),
  }
}

/**
 * Accept both v1 (missing = ["ean:1"]) and v1.1 (missing = [{key, name}]) basket answers.
 * names fills in a name for bare keys from the person's own list.
 */
export function normalizeBasket(res: BasketResponse, names: Map<string, string> = new Map()): BasketResponse {
  return {
    ...res,
    stores: res.stores.map((s) => ({
      ...s,
      missing: (s.missing as unknown[]).map((m) => {
        const item = typeof m === 'string' ? { key: m, name: null } : (m as { key: string; name: string | null })
        return { key: item.key, name: item.name ?? names.get(item.key) ?? null }
      }),
    })),
  }
}

/**
 * Typed client for docs/API_CONTRACT.md.
 * baseUrl is the full prefix including /api/v1, e.g. https://api.example.hr/api/v1
 */
export function createHttpApi(baseUrl: string, fetchFn: FetchFn = (...a) => fetch(...a), retryMs = RETRY_MS): CijeneApi {
  const base = trimSlash(baseUrl)

  const passing = (e: unknown) => e instanceof ApiError && (e.status === 0 || PASSING.includes(e.status))

  /** The server's answer; without a connection, the last answer to the same question kept on the device. */
  function request<T>(path: string, init: RequestInit & { query?: Record<string, string> } = {}): Promise<T> {
    const key = questionKey(base + path + queryOf(init.query), init.body)
    const live = twice<T>(path, init)
    return key ? orCopy(key, live, passing, init.signal) : live
  }

  /** Every call only reads, so one that fails in passing is quietly tried once more. */
  async function twice<T>(path: string, init: RequestInit & { query?: Record<string, string> }): Promise<T> {
    try {
      return await once<T>(path, init)
    } catch (e) {
      if (!passing(e)) throw e
      await pause(retryMs, init.signal)
      return once<T>(path, init)
    }
  }

  async function once<T>(path: string, init: RequestInit & { query?: Record<string, string> }): Promise<T> {
    const { query, ...rest } = init
    let res: Response
    try {
      res = await fetchFn(base + path + queryOf(query), {
        ...rest,
        headers: { Accept: 'application/json', ...(rest.body ? { 'Content-Type': 'application/json' } : {}) },
      })
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') throw e
      throw new ApiError('Nema veze s poslužiteljem. Provjerite internet i pokušajte ponovno.', 0, 'network')
    }
    if (!res.ok) {
      let message = `Poslužitelj je vratio grešku (${res.status}).`
      let code = 'http_' + res.status
      try {
        const body = (await res.json()) as { error?: string; code?: string }
        if (body.error) message = body.error
        if (body.code) code = body.code
      } catch {
        /* body was not JSON; keep the generic message */
      }
      throw new ApiError(message, res.status, code)
    }
    return (await res.json()) as T
  }

  return {
    isSample: false,
    meta: (signal) => request<MetaResponse>('/meta', { signal }),
    search: (q, opts = {}, signal) => {
      const query: Record<string, string> = { q, limit: String(opts.limit ?? 20) }
      if (opts.chains?.length) query.chains = opts.chains.join(',')
      if (opts.near) Object.assign(query, near(opts.near))
      return request<SearchResponse>('/search', { query, signal })
    },
    storesNear: (q, signal) =>
      request<StoresNearResponse>('/stores/near', {
        query: near(q),
        signal,
      }),
    productPrices: (key: ProductKey, q, signal) =>
      request<ProductPricesResponse>(`/products/${encodeURIComponent(key)}/prices`, { query: near(q), signal }),
    basket: async (req: BasketRequest, signal) =>
      normalizeBasket(await request<BasketResponse>('/basket', { method: 'POST', body: JSON.stringify(req), signal })),
    history: (key: ProductKey, days: HistoryDays, signal) =>
      request<HistoryResponse>(`/products/${encodeURIComponent(key)}/history`, { query: { days: String(days) }, signal }),
    offers: (q, signal) =>
      request<OffersResponse>('/offers', {
        query: { ...near(q), limit: String(q.limit ?? 40), ...(q.category ? { category: q.category } : {}) },
        signal,
      }),
    nearest: (key, chain, from, signal) =>
      request<NearestResponse>(`/products/${encodeURIComponent(key)}/nearest`, { query: { chain, lat: String(from.lat), lon: String(from.lon) }, signal }),
    products: (keys, q, signal) => request<ProductsResponse>('/products', { query: { ...near(q), keys: keys.join(',') }, signal }),
    productsUrl: (keys, q) => new URL(base + '/products' + queryOf({ ...near(q), keys: keys.join(',') }), globalThis.location?.href).href,
    categories: (signal) => request<CategoriesResponse>('/categories', { signal }),
    categoryProducts: (code, q, signal) =>
      request<CategoryProductsResponse>(`/categories/${encodeURIComponent(code)}/products`, {
        query: { ...near(q), sort: q.sort ?? 'popular', offset: String(q.offset ?? 0) },
        signal,
      }),
    places: (q, signal) => request<PlacesResponse>('/places', { query: { q }, signal }),
    basketCountry: (req, signal) => request<CountryBasketResponse>('/basket/country', { method: 'POST', body: JSON.stringify(req), signal }),
    chainDifferences: (chain, signal) => request<ChainDifferencesResponse>('/chain-differences', { query: chain ? { chain } : undefined, signal }),
    travel: (req, signal) => request<TravelResponse>('/travel', { method: 'POST', body: JSON.stringify(req), signal }),
    priceIndex: (signal) => request<PriceIndexResponse>('/price-index', { signal }),
    comingOffers: (signal) => request<ComingOffersResponse>('/coming-offers', { signal }),
    leaflets: (signal) => request<LeafletsResponse>('/leaflets', { signal }),
    trends: (days, signal) => request<TrendsResponse>('/trends', { query: { days: String(days) }, signal }),
  }
}
