// SAMPLE DATA (contract v1.1 shapes). Prices are invented; product names and
// store addresses are realistic so the screens look like the real thing. The
// UI labels every screen "Primjer podataka" while this data is in use.
// Photos are simple drawings shipped with the app, credited as sample images.

import type { LocationPrecision } from '../types'

export const SAMPLE_PRICE_DATE = '2026-11-25'

export interface MockChain {
  code: string
  name: string
}

export const CHAINS: MockChain[] = [
  { code: 'konzum', name: 'Konzum' },
  { code: 'kaufland', name: 'Kaufland' },
  { code: 'spar', name: 'Spar' },
  { code: 'lidl', name: 'Lidl' },
]

export interface MockStore {
  id: number
  chain: string
  type: string | null
  address: string
  city: string
  lat: number
  lon: number
  location_precision: LocationPrecision
  /** Day this store last published prices. One store is a day behind on purpose. */
  price_date: string
}

const D = SAMPLE_PRICE_DATE
export const STORES: MockStore[] = [
  { id: 101, chain: 'konzum', type: 'super', address: 'Ilica 52', city: 'Zagreb', lat: 45.8131, lon: 15.9681, location_precision: 'address', price_date: D },
  { id: 102, chain: 'konzum', type: 'maxi', address: 'Ulica grada Vukovara 269', city: 'Zagreb', lat: 45.8018, lon: 16.0002, location_precision: 'address', price_date: D },
  { id: 103, chain: 'konzum', type: 'super', address: 'Savska cesta 56', city: 'Zagreb', lat: 45.8005, lon: 15.9625, location_precision: 'street', price_date: D },
  { id: 104, chain: 'konzum', type: 'super', address: 'Maksimirska cesta 92', city: 'Zagreb', lat: 45.8172, lon: 16.0076, location_precision: 'address', price_date: D },
  { id: 201, chain: 'kaufland', type: 'hipermarket', address: 'Ulica grada Vukovara 70', city: 'Zagreb', lat: 45.8009, lon: 15.9893, location_precision: 'address', price_date: D },
  { id: 202, chain: 'kaufland', type: 'hipermarket', address: 'Ljubljanska avenija 1', city: 'Zagreb', lat: 45.7969, lon: 15.9312, location_precision: 'address', price_date: '2026-11-24' },
  { id: 301, chain: 'spar', type: 'supermarket', address: 'Trg kralja Tomislava 9', city: 'Zagreb', lat: 45.8058, lon: 15.9781, location_precision: 'address', price_date: D },
  { id: 302, chain: 'spar', type: 'interspar', address: 'Ulica Hrvatske bratske zajednice 4', city: 'Zagreb', lat: 45.7869, lon: 15.9805, location_precision: 'address', price_date: D },
  { id: 303, chain: 'spar', type: 'supermarket', address: 'Vlaška ulica', city: 'Zagreb', lat: 45.8144, lon: 15.9868, location_precision: 'town', price_date: D },
  { id: 401, chain: 'lidl', type: null, address: 'Avenija Dubrovnik 34', city: 'Zagreb', lat: 45.7816, lon: 15.9845, location_precision: 'address', price_date: D },
  { id: 402, chain: 'lidl', type: null, address: 'Zagrebačka avenija 104', city: 'Zagreb', lat: 45.7961, lon: 15.9453, location_precision: 'address', price_date: D },
  { id: 403, chain: 'lidl', type: null, address: 'Branimirova ulica 29', city: 'Zagreb', lat: 45.8049, lon: 15.9902, location_precision: 'street', price_date: D },
]

export interface MockProduct {
  /** products.id; the key is "p:<id>". */
  id: number
  /** Real barcode when the product has one; "ean:<barcode>" also works as a key. */
  ean: string | null
  name: string
  brand: string | null
  quantity: string
  unit: string
  /** Base regular price in euros. */
  base: number
  /** Chains that sell it. Own brands sit in one chain only. */
  chains: string[]
  /** Similar-product group "g:<id>", or null. Organic, lactose-free and diet versions never join a normal group. */
  group: string | null
  per_kg?: boolean
  /** Same product in other pack sizes. */
  family?: string
  pack_count?: number
  /** File in public/sample/ (a drawing, not a retailer photo). */
  image?: string
  /** Chains running a special price right now, with the discount share (0.2 = 20%). */
  specials?: Record<string, number>
  /** A "special" that is not really cheaper than the last 30 days (for the honesty hint). */
  fakeSpecial?: string
}

export const keyOf = (p: MockProduct) => `p:${p.id}`

export const GROUPS: Record<string, string> = {
  'g:1': 'Trajno mlijeko 2,8% m.m., 1 l',
  'g:2': 'Jaja, razred M, 10 kom',
  'g:3': 'Polubijeli kruh, oko 650 g',
  'g:4': 'Suncokretovo ulje, 1 l',
}

const ALL = ['konzum', 'kaufland', 'spar', 'lidl']
const BIG3 = ['konzum', 'kaufland', 'spar']

export const PRODUCTS: MockProduct[] = [
  // Long-life milk 2.8%: brands and every chain's own brand, one group.
  { id: 101, ean: '3850104047019', name: 'Dukat trajno mlijeko 2,8% m.m. 1 l', brand: 'Dukat', quantity: '1', unit: 'l', base: 1.39, chains: ALL, group: 'g:1', image: 'milk.svg', specials: { konzum: 0.12 } },
  { id: 103, ean: '3858881580106', name: 'Vindija z bregov trajno mlijeko 2,8% 1 l', brand: 'Vindija', quantity: '1', unit: 'l', base: 1.29, chains: ALL, group: 'g:1', image: 'milk.svg', specials: { spar: 0.15 } },
  { id: 127, ean: null, name: 'K Plus trajno mlijeko 2,8% m.m. 1 l', brand: 'K Plus', quantity: '1', unit: 'l', base: 0.99, chains: ['konzum'], group: 'g:1' },
  { id: 128, ean: null, name: 'S-Budget trajno mlijeko 2,8% 1 l', brand: 'S-Budget', quantity: '1', unit: 'l', base: 0.95, chains: ['spar'], group: 'g:1' },
  { id: 129, ean: null, name: 'Pilos trajno mlijeko 2,8% 1 l', brand: 'Pilos', quantity: '1', unit: 'l', base: 0.89, chains: ['lidl'], group: 'g:1' },
  { id: 132, ean: null, name: 'K-Classic trajno mlijeko 2,8% 1 l', brand: 'K-Classic', quantity: '1', unit: 'l', base: 0.93, chains: ['kaufland'], group: 'g:1' },
  // Lactose-free: never mixed with normal milk.
  { id: 133, ean: '3850104234112', name: 'Dukat mlijeko bez laktoze 1,5% m.m. 1 l', brand: 'Dukat', quantity: '1', unit: 'l', base: 1.79, chains: BIG3, group: null, image: 'milk.svg' },
  { id: 102, ean: '3850104010440', name: 'Dukat svježe mlijeko 3,2% m.m. 1 l', brand: 'Dukat', quantity: '1', unit: 'l', base: 1.49, chains: BIG3, group: null, image: 'milk.svg' },

  // Eggs size M, 10 pieces: each chain's own pack, one group. Organic eggs stay apart.
  { id: 118, ean: null, name: 'K Plus jaja M, 10 kom', brand: 'K Plus', quantity: '10', unit: 'kom', base: 2.89, chains: ['konzum'], group: 'g:2', image: 'eggs.svg' },
  { id: 134, ean: null, name: 'S-Budget jaja M, 10 kom', brand: 'S-Budget', quantity: '10', unit: 'kom', base: 2.79, chains: ['spar'], group: 'g:2', image: 'eggs.svg' },
  { id: 135, ean: null, name: 'Jaja iz podnog uzgoja M, 10 kom', brand: null, quantity: '10', unit: 'kom', base: 2.59, chains: ['lidl'], group: 'g:2', image: 'eggs.svg', specials: { lidl: 0.1 } },
  { id: 136, ean: null, name: 'K-Classic jaja M, 10 kom', brand: 'K-Classic', quantity: '10', unit: 'kom', base: 2.69, chains: ['kaufland'], group: 'g:2', image: 'eggs.svg' },
  { id: 137, ean: null, name: 'Bio jaja M, 6 kom', brand: null, quantity: '6', unit: 'kom', base: 2.99, chains: ['konzum', 'spar'], group: null, image: 'eggs.svg' },

  // Half-white bread, 600 to 700 g: within about 15% of each other.
  { id: 120, ean: '3850125200015', name: 'Pan-Pek polubijeli kruh 700 g', brand: 'Pan-Pek', quantity: '700', unit: 'g', base: 1.69, chains: ['konzum', 'spar', 'kaufland'], group: 'g:3', image: 'bread.svg' },
  { id: 138, ean: null, name: 'Polubijeli kruh 650 g', brand: null, quantity: '650', unit: 'g', base: 1.29, chains: ['lidl'], group: 'g:3', image: 'bread.svg' },
  { id: 139, ean: null, name: 'K Plus kruh polubijeli 600 g', brand: 'K Plus', quantity: '600', unit: 'g', base: 1.19, chains: ['konzum'], group: 'g:3', image: 'bread.svg' },
  { id: 119, ean: '3850125110017', name: 'Pan pecivo kajzerica 60 g', brand: 'Pan-Pek', quantity: '60', unit: 'g', base: 0.25, chains: ['konzum', 'spar'], group: null },

  // Sunflower oil 1 l.
  { id: 112, ean: '3850112001156', name: 'Zvijezda suncokretovo ulje 1 l', brand: 'Zvijezda', quantity: '1', unit: 'l', base: 2.49, chains: ALL, group: 'g:4' },
  { id: 140, ean: null, name: 'K Plus suncokretovo ulje 1 l', brand: 'K Plus', quantity: '1', unit: 'l', base: 1.99, chains: ['konzum'], group: 'g:4' },
  { id: 141, ean: null, name: 'Vita D\'or suncokretovo ulje 1 l', brand: "Vita D'or", quantity: '1', unit: 'l', base: 1.89, chains: ['lidl'], group: 'g:4' },

  // Branded goods with one barcode everywhere (exact only).
  { id: 104, ean: '3850104234815', name: 'Dukat jogurt 2,8% m.m. 1 kg', brand: 'Dukat', quantity: '1', unit: 'kg', base: 2.19, chains: BIG3, group: null },
  { id: 105, ean: '3858881582193', name: "Vindija 'z bregov kiselo vrhnje 12% 180 g", brand: 'Vindija', quantity: '180', unit: 'g', base: 0.89, chains: ALL, group: null },
  { id: 106, ean: '3850108020223', name: 'Gavrilović pileća pašteta 50 g', brand: 'Gavrilović', quantity: '50', unit: 'g', base: 0.99, chains: ALL, group: null, fakeSpecial: 'kaufland' },
  { id: 107, ean: '3850151202140', name: 'Podravka Vegeta 500 g', brand: 'Podravka', quantity: '500', unit: 'g', base: 4.59, chains: BIG3, group: null, specials: { kaufland: 0.2 } },
  { id: 108, ean: '3850151000647', name: 'Podravka juha od rajčice 65 g', brand: 'Podravka', quantity: '65', unit: 'g', base: 0.79, chains: ALL, group: null },
  { id: 109, ean: '3850102120011', name: 'Franck Jubilarna kava mljevena 400 g', brand: 'Franck', quantity: '400', unit: 'g', base: 6.99, chains: ALL, group: null, image: 'coffee.svg', specials: { lidl: 0.18, spar: 0.1 } },
  { id: 110, ean: '3858886101139', name: 'Kraš Domaćica čokoladni keksi 300 g', brand: 'Kraš', quantity: '300', unit: 'g', base: 2.69, chains: ALL, group: null },
  { id: 111, ean: '3858886120024', name: 'Kraš Dorina mliječna čokolada 80 g', brand: 'Kraš', quantity: '80', unit: 'g', base: 1.35, chains: BIG3, group: null, specials: { konzum: 0.25 } },
  { id: 113, ean: '3850112123452', name: 'Zvijezda margarin Omega 3 500 g', brand: 'Zvijezda', quantity: '500', unit: 'g', base: 2.29, chains: BIG3, group: null },
  { id: 114, ean: '3856020210067', name: 'Jamnica prirodna mineralna voda 1,5 l', brand: 'Jamnica', quantity: '1.5', unit: 'l', base: 0.85, chains: ALL, group: null },
  { id: 115, ean: '3856020200129', name: 'Jana prirodna izvorska voda 1,5 l', brand: 'Jana', quantity: '1.5', unit: 'l', base: 0.79, chains: ALL, group: null, specials: { kaufland: 0.15 } },
  { id: 116, ean: '3850100212007', name: 'Ožujsko pivo 0,5 l', brand: 'Ožujsko', quantity: '0.5', unit: 'l', base: 1.09, chains: ALL, group: null },
  { id: 117, ean: '3858881940146', name: 'Cedevita naranča 455 g', brand: 'Cedevita', quantity: '455', unit: 'g', base: 5.49, chains: ALL, group: null, specials: { spar: 0.2 } },
  { id: 121, ean: '3850104012345', name: 'Dukatela namaz 400 g', brand: 'Dukat', quantity: '400', unit: 'g', base: 3.79, chains: BIG3, group: null },
  { id: 122, ean: '3850152112005', name: 'Podravka brašno glatko T-550 1 kg', brand: 'Podravka', quantity: '1', unit: 'kg', base: 0.99, chains: ALL, group: null },
  { id: 123, ean: '3858883121003', name: 'Viro kristalni šećer 1 kg', brand: 'Viro', quantity: '1', unit: 'kg', base: 1.19, chains: ALL, group: null },
  { id: 124, ean: '3858882400014', name: 'Barilla špageti br. 5 500 g', brand: 'Barilla', quantity: '500', unit: 'g', base: 1.79, chains: ALL, group: null, specials: { lidl: 0.1 } },
  { id: 125, ean: '3850103002247', name: 'Solana Pag morska sol 1 kg', brand: 'Solana Pag', quantity: '1', unit: 'kg', base: 0.89, chains: BIG3, group: null },
  { id: 126, ean: '3850151222100', name: 'Podravka ajvar blagi 350 g', brand: 'Podravka', quantity: '350', unit: 'g', base: 3.19, chains: ALL, group: null },
  // One product in two pack sizes.
  { id: 142, ean: '3850104260012', name: 'Fini Mini noodles goveđi okus 75 g', brand: 'Podravka', quantity: '75', unit: 'g', base: 0.65, chains: ALL, group: null, family: 'f:142' },
  { id: 143, ean: '3850104260029', name: 'Fini Mini noodles goveđi okus 5x75 g', brand: 'Podravka', quantity: '375', unit: 'g', base: 1.89, chains: ['spar', 'kaufland'], group: null, family: 'f:142', pack_count: 5 },
  // Weighed goods.
  { id: 130, ean: null, name: 'Banane, 1 kg', brand: null, quantity: '1', unit: 'kg', base: 1.49, chains: ALL, group: null, per_kg: true },
  { id: 131, ean: null, name: 'Jabuke Idared, 1 kg', brand: null, quantity: '1', unit: 'kg', base: 1.29, chains: ['konzum', 'lidl'], group: null, per_kg: true },
]

/** Per-chain price level: Lidl and Kaufland a little cheaper, Spar a little dearer. */
export const CHAIN_LEVEL: Record<string, number> = { konzum: 1.0, kaufland: 0.96, spar: 1.03, lidl: 0.95 }

/** Stores that do not stock a product even though the chain does (makes some baskets incomplete). */
export const OUT_OF_RANGE: Record<number, string[]> = {
  103: ['p:104', 'p:118'],
  303: ['p:107', 'p:109', 'p:113', 'p:134'],
  403: ['p:131'],
}

/** A few stores price a product differently from the rest of their chain. */
export const STORE_EXCEPTIONS: Record<number, Record<string, number>> = {
  102: { 'p:112': 2.29 },
  302: { 'p:110': 2.49 },
}
