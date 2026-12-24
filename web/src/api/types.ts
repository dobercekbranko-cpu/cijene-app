// Types for docs/API_CONTRACT.md (v1.1). Keep in step with that file.
// Fields added in v1.1 are optional, so a v1 API still works.

/** "p:<id>" (main), or the aliases "ean:<barcode>" and "item:<id>". */
export type ProductKey = string
/** "g:<id>": a group of similar products across chains. */
export type GroupKey = string
export type UnitPer = 'kg' | 'l' | 'kom'
export type MatchMode = 'exact' | 'similar'

/** Photo and grouping fields every product carries in v1.1. */
export interface ProductExtras {
  thumb_url?: string | null
  /** Must be shown next to the photo, e.g. "Open Food Facts, CC BY-SA". */
  image_credit?: string | null
  similar_group?: GroupKey | null
  /** Readable name of the similar group, e.g. "Jaja, razred M, 10 kom". */
  similar_group_label?: string | null
  /** Page the photo came from; the credit links to it (CC BY-SA). */
  image_source_page?: string | null
  /** True for weighed goods (sold per kg). */
  per_kg?: boolean
}
export type IsoDate = string // YYYY-MM-DD
export type LocationPrecision = 'address' | 'street' | 'town'

export interface ChainMeta {
  code: string
  name: string
  stores: number
  price_date: IsoDate
}

export interface MetaResponse {
  latest_price_date: IsoDate
  data_credit: string
  chains: ChainMeta[]
}

export interface SearchResult extends ProductExtras {
  key: ProductKey
  ean: string | null
  name: string
  brand: string | null
  quantity: string | null
  unit: string | null
  chains: string[]
  image_url: string | null
  /** null when no store in the circle has it. */
  min_price: number | null
  max_price: number | null
}

export interface SearchResponse {
  results: SearchResult[]
}

export interface Store {
  id: number
  chain: string
  chain_name: string
  type: string | null
  address: string
  city: string
  lat: number
  lon: number
  distance_km: number
  location_precision: LocationPrecision
  price_date: IsoDate
}

export interface StoresNearResponse {
  stores: Store[]
}

export interface Product extends ProductExtras {
  key: ProductKey
  name: string
  brand: string | null
  quantity: string | null
  unit: string | null
  image_url: string | null
}

export interface StorePrice {
  store: Store
  price: number
  special_price: number | null
  effective_price: number
  unit_price: number | null
  unit_price_per?: UnitPer | null
  /** "Bazna cijena" (NN 132/2026). */
  anchor_price: number | null
  /** Reference day of the base price, only when the API knows it. */
  anchor_price_date?: IsoDate | null
  best_price_30: number | null
  sale_type: string | null
  available: boolean
  price_date: IsoDate
}

/** A product like this one, shown apart as "sličan proizvod". */
export interface SimilarProduct extends ProductExtras {
  key: ProductKey
  name: string
  brand: string | null
  quantity: string | null
  unit: string | null
  image_url: string | null
  /** Cheapest nearby effective price, and where. */
  effective_price: number
  unit_price: number | null
  unit_price_per?: UnitPer | null
  store?: Store | null
}

export interface ProductPricesResponse {
  product: Product
  prices: StorePrice[]
  similar?: SimilarProduct[]
}

export interface BasketItemRequest {
  key: ProductKey
  qty: number
  match?: MatchMode
}

export interface BasketRequest {
  items: BasketItemRequest[]
  lat: number
  lon: number
  radius_km: number
  max_stores?: number
}

/** Which product a store used for a "similar" item. */
export interface UsedProduct {
  key: ProductKey
  name: string
  quantity: string | null
  unit: string | null
  /** True when it is not the product the person chose. */
  substitute: boolean
}

export interface BasketLine {
  key: ProductKey
  qty: number
  match?: MatchMode
  used?: UsedProduct | null
  effective_price: number
  unit_price?: number | null
  unit_price_per?: UnitPer | null
  line_total: number
}

export interface MissingItem {
  key: ProductKey
  /** null when the key is unknown to the API. */
  name: string | null
}

export interface StoreBasket {
  store: Store
  total: number
  complete: boolean
  /** v1.1: objects with names. v1 APIs sent bare keys; normalizeBasket() turns those into objects. */
  missing: MissingItem[]
  lines: BasketLine[]
}

export interface BasketResponse {
  stores: StoreBasket[]
  /** How many nearby stores there were before max_stores cut the list. */
  stores_compared?: number
}

/** A product on special offer (contract v1.2). */
export interface Offer extends ProductExtras {
  key: ProductKey
  ean?: string | null
  name: string
  brand: string | null
  quantity: string | null
  unit: string | null
  image_url: string | null
  /** The chain's own regular price, or the last price before the offer. */
  regular_price: number
  special_price: number
  percent_off: number
  /** True when the product was cheaper than this within the last 30 days. */
  weak: boolean
  /** Nearest store that lists it at this price. */
  store: Store
}

export interface OffersResponse {
  offers: Offer[]
}

export type HistoryDays = 30 | 90 | 365

export interface HistoryPoint {
  date: IsoDate
  min: number
  max: number
}

export interface HistorySeries {
  chain: string
  chain_name?: string
  points: HistoryPoint[]
}

export interface HistoryResponse {
  series: HistorySeries[]
  approximate?: boolean
}

export interface Place {
  name: string
  lat: number
  lon: number
  zipcode?: string | null
  /** Number of stores in that town. */
  stores?: number
}

export interface PlacesResponse {
  places: Place[]
}

export interface NearQuery {
  lat: number
  lon: number
  radius_km: number
}

/** Everything the screens need from the data source. The real client and the mock both implement it. */
export interface CijeneApi {
  readonly isSample: boolean
  meta(signal?: AbortSignal): Promise<MetaResponse>
  search(q: string, opts?: { limit?: number; chains?: string[]; near?: NearQuery }, signal?: AbortSignal): Promise<SearchResponse>
  storesNear(q: NearQuery & { chains?: string[] }, signal?: AbortSignal): Promise<StoresNearResponse>
  productPrices(key: ProductKey, q: NearQuery, signal?: AbortSignal): Promise<ProductPricesResponse>
  basket(req: BasketRequest, signal?: AbortSignal): Promise<BasketResponse>
  history(key: ProductKey, days: HistoryDays, signal?: AbortSignal): Promise<HistoryResponse>
  offers(q: NearQuery & { chains?: string[]; limit?: number }, signal?: AbortSignal): Promise<OffersResponse>
  places(q: string, signal?: AbortSignal): Promise<PlacesResponse>
}
