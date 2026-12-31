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
  /** "f:<id>": the same product in other pack sizes has the same family (v1.3). */
  family?: string | null
  /** 5 for a pack of 5 x 75 g; null when it is not a multipack (v1.3). */
  pack_count?: number | null
  /** Category code (v1.3). */
  category?: string | null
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
  /** The words really searched for, when nothing was found for the typed ones. */
  corrected?: string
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
  /** Opening hours as OpenStreetMap writes them; missing when not known. */
  hours?: string | null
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
  /** The same product in other pack sizes, smallest first. */
  packs?: ProductAtBest[]
  /** Chains that have it, but in no shop of this comparison. */
  elsewhere?: ChainElsewhere[]
}

export interface ChainElsewhere {
  chain: string
  chain_name: string
  min_price: number
  max_price: number
}

/** A product at its best nearby price (packs, categories, followed products). */
export interface ProductAtBest extends ProductExtras {
  key: ProductKey
  /** The key it was asked by, when that is an alias. */
  asked?: ProductKey
  ean?: string | null
  name: string
  brand: string | null
  quantity: string | null
  unit: string | null
  image_url: string | null
  min_price: number | null
  max_price: number | null
  regular_price: number | null
  on_special: boolean
  weak: boolean
  unit_price: number | null
  unit_price_per?: UnitPer | null
  /** Price of one piece of a multipack. */
  piece_price: number | null
  chains: string[]
  store: Store | null
  /** Lowest price in the country, only when no nearby shop has it. */
  price_elsewhere: number | null
}

export interface ProductsResponse {
  products: ProductAtBest[]
}

export interface NearestShop {
  store: Store
  price: number
  special_price: number | null
  effective_price: number
}

export interface NearestResponse {
  stores: NearestShop[]
}

export interface CategoriesResponse {
  departments: { name: string; categories: { code: string; name: string; products: number }[] }[]
}

export type CategorySort = 'popular' | 'price' | 'unit' | 'discount'

export interface CategoryProductsResponse {
  total: number
  /** Offset of the next page, or null on the last one. */
  next: number | null
  products: ProductAtBest[]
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
  chains?: string
  stores?: string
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

/** A product whose regular price moved a lot in the last 30 days. */
export interface PriceMover {
  key: ProductKey
  name: string
  brand: string | null
  quantity: string | null
  unit: string | null
  /** Percent. */
  change: number
  /** The middle regular price over the chains, 30 days ago and now. */
  old_price: number
  new_price: number
  chains: number
}

/** How regular food prices moved. All changes in percent since `from`. */
export interface TrendsResponse {
  from: IsoDate | null
  until: IsoDate | null
  change: number | null
  points: { date: IsoDate; change: number }[]
  departments: { name: string; change: number }[]
  /** `from` is later for a chain whose prices we have for a shorter time. */
  chains: { chain: string; chain_name: string; change: number; from: IsoDate }[]
  up: PriceMover[]
  down: PriceMover[]
}

/** The basket in all shops of the country: the best shop of every chain, chains with everything first. */
export interface CountryBasketResponse {
  /** Lines in the basket. */
  items: number
  stores_compared: number
  stores_complete: number
  chains: { store: Store; total: number; found: number; same_total: number }[]
}

export type TravelMode = 'car' | 'bike' | 'foot'
export interface LatLon {
  lat: number
  lon: number
}
export interface TravelRequest {
  mode: TravelMode
  from: LatLon
  to: LatLon[]
}
/** Between all places, `from` first: minutes[a][b] is the way from a to b; null = no way found. */
export interface TravelResponse {
  mode: TravelMode
  minutes: (number | null)[][]
  km: (number | null)[][]
}

/** One product with different regular prices in the shops of one chain. */
export interface ChainDifference {
  key: ProductKey
  name: string
  brand: string | null
  quantity: string | null
  unit: string | null
  low: { price: number; shops: number; address: string | null; city: string | null }
  high: { price: number; shops: number; address: string | null; city: string | null }
  shops: number
}

export interface ChainDifferencesResponse {
  chains: { chain: string; chain_name: string; shops: number; products: number; differ: number; day: IsoDate | null }[]
  /** Of the chain asked for, the biggest differences first. */
  products: ChainDifference[]
}

export type PriceRegion = 'all' | 'coast' | 'inland' | 'gap'
/**
 * Food prices on two days a month since May 2025. The change between days i < j is
 * exp(values[j] - values[i]) - 1. Region "gap" is no sum: exp(value) - 1 is how much dearer the
 * same products of the same chain were on the coast that day.
 */
export interface PriceIndexResponse {
  days: IsoDate[]
  series: { region: PriceRegion; kind: 'all' | 'department' | 'chain'; name: string; chain_name: string | null; values: (number | null)[] }[]
}

/** A special offer that starts in the next days. */
export interface ComingOffer {
  /** null: we do not know which of our products it is. */
  key: ProductKey | null
  chain: string
  chain_name: string
  name: string
  size: string | null
  price: number
  /** Regular price in most of the chain's shops now. */
  now_price: number | null
  valid_from: IsoDate
  valid_to: IsoDate
  food: boolean
}

export interface ComingOffersResponse {
  offers: ComingOffer[]
}

export interface Leaflet {
  title: string
  /** null: the chain names only the month, and `valid_to` is its last day. */
  valid_from: IsoDate | null
  valid_to: IsoDate
  /** Where the chain itself shows it. */
  url: string
  /** A viewer that may be shown inside the app. */
  frame_url: string | null
  /** All pages as pictures on the chain's site, or none. */
  pictures: string[]
  cover: string | null
}

/** The chains' current leaflets; `readable` is false when a chain's site does not let us read them. */
export interface LeafletsResponse {
  chains: { chain: string; chain_name: string; page: string; readable: boolean; checked: IsoDate; leaflets: Leaflet[] }[]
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
  /** Only these chains. */
  chains?: string[]
  /** Only these shops, however far. */
  stores?: number[]
}

/** Everything the screens need from the data source. The real client and the mock both implement it. */
export interface CijeneApi {
  readonly isSample: boolean
  meta(signal?: AbortSignal): Promise<MetaResponse>
  search(q: string, opts?: { limit?: number; chains?: string[]; near?: NearQuery }, signal?: AbortSignal): Promise<SearchResponse>
  storesNear(q: NearQuery, signal?: AbortSignal): Promise<StoresNearResponse>
  productPrices(key: ProductKey, q: NearQuery, signal?: AbortSignal): Promise<ProductPricesResponse>
  basket(req: BasketRequest, signal?: AbortSignal): Promise<BasketResponse>
  history(key: ProductKey, days: HistoryDays, signal?: AbortSignal): Promise<HistoryResponse>
  offers(q: NearQuery & { limit?: number; category?: string }, signal?: AbortSignal): Promise<OffersResponse>
  nearest(key: ProductKey, chain: string, from: { lat: number; lon: number }, signal?: AbortSignal): Promise<NearestResponse>
  products(keys: ProductKey[], q: NearQuery, signal?: AbortSignal): Promise<ProductsResponse>
  /** The address products() asks, for the check in the background. */
  productsUrl(keys: ProductKey[], q: NearQuery): string
  categories(signal?: AbortSignal): Promise<CategoriesResponse>
  categoryProducts(code: string, q: NearQuery & { sort?: CategorySort; offset?: number }, signal?: AbortSignal): Promise<CategoryProductsResponse>
  places(q: string, signal?: AbortSignal): Promise<PlacesResponse>
  trends(days: HistoryDays, signal?: AbortSignal): Promise<TrendsResponse>
  leaflets(signal?: AbortSignal): Promise<LeafletsResponse>
  priceIndex(signal?: AbortSignal): Promise<PriceIndexResponse>
  comingOffers(signal?: AbortSignal): Promise<ComingOffersResponse>
  travel(req: TravelRequest, signal?: AbortSignal): Promise<TravelResponse>
  basketCountry(req: BasketRequest, signal?: AbortSignal): Promise<CountryBasketResponse>
  chainDifferences(chain: string | null, signal?: AbortSignal): Promise<ChainDifferencesResponse>
}
