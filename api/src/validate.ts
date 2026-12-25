// Checking request parameters. Every problem becomes an ApiError with a Croatian message
// (shown to the user) and a machine code (for the web app), as docs/API_CONTRACT.md says.

export class ApiError extends Error {
  constructor(
    public status: 400 | 404 | 405 | 413 | 500 | 503,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

const bad = (code: string, message: string) => new ApiError(400, code, message);

/** Lowercase and remove č/ć/š/ž/đ the same way import_cijene.py fills chain_items.search_name. */
export function fold(s: string): string {
  return s
    .toLowerCase()
    .replace(/đ/g, "d")
    .normalize("NFD")
    .replace(/\p{Mn}/gu, "");
}

function number(raw: string | undefined | null, name: string): number | undefined {
  if (raw === undefined || raw === null || raw === "") return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n)) throw bad("invalid_parameter", `Parametar ${name} mora biti broj.`);
  return n;
}

export interface Place {
  lat: number;
  lon: number;
  radiusKm: number;
  /** Only these chains (null = all). */
  chains: string[] | null;
  /** Only these shops, whatever the radius (null = all). */
  stores: number[] | null;
}

export const DEFAULT_RADIUS_KM = 3;
export const MAX_RADIUS_KM = 30;

/** lat, lon (required) and radius_km (default 3, at most 30). Accepts strings or numbers. */
export function place(lat: unknown, lon: unknown, radius: unknown, only: { chains?: unknown; stores?: unknown } = {}): Place {
  const la = number(lat as string, "lat");
  const lo = number(lon as string, "lon");
  if (la === undefined || lo === undefined)
    throw bad("missing_location", "Nedostaje lokacija: pošaljite parametre lat i lon.");
  if (la < -90 || la > 90) throw bad("invalid_parameter", "Parametar lat mora biti između -90 i 90.");
  if (lo < -180 || lo > 180) throw bad("invalid_parameter", "Parametar lon mora biti između -180 i 180.");
  const r = number(radius as string, "radius_km") ?? DEFAULT_RADIUS_KM;
  if (!(r > 0 && r <= MAX_RADIUS_KM))
    throw bad("invalid_parameter", `Parametar radius_km mora biti veći od 0 i najviše ${MAX_RADIUS_KM}.`);
  return { lat: la, lon: lo, radiusKm: r, chains: chains(only.chains as string | undefined), stores: storeIds(only.stores as string | undefined) };
}

export function limit(raw: string | undefined, dflt: number, max: number): number {
  if (raw === undefined || raw === "") return dflt;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > max)
    throw bad("invalid_parameter", `Parametar limit mora biti cijeli broj od 1 do ${max}.`);
  return n;
}

/** Search text: folded words (at least 2 letters in total). */
export function searchWords(raw: string | undefined): string[] {
  const q = fold((raw ?? "").trim()).slice(0, 100);
  const words = q.split(/[\s,;]+/).filter(Boolean);
  if (words.join("").length < 2) throw bad("query_too_short", "Upišite barem 2 znaka za pretragu.");
  return words.slice(0, 8);
}

export const MAX_OWN_STORES = 50;

/** Optional stores=12,345 list (stores.id). */
export function storeIds(raw: string | undefined): number[] | null {
  if (!raw) return null;
  const list = String(raw).split(",").map((x) => x.trim()).filter(Boolean);
  if (!list.length) return null;
  if (list.length > MAX_OWN_STORES || !list.every((x) => /^[1-9]\d{0,8}$/.test(x)))
    throw bad("invalid_parameter", `Parametar stores mora biti popis od najviše ${MAX_OWN_STORES} brojeva trgovina.`);
  return [...new Set(list.map(Number))];
}

/** One chain code (required). */
export function chain(raw: string | undefined): string {
  const list = chains(raw);
  if (!list || list.length !== 1) throw bad("invalid_parameter", "Nedostaje lanac: pošaljite parametar chain.");
  return list[0];
}

export function category(raw: string | undefined): string | null {
  if (!raw) return null;
  if (!/^[a-z-]{2,30}$/.test(raw)) throw bad("invalid_parameter", "Neispravna kategorija.");
  return raw;
}

export const SORTS = ["popular", "price", "unit", "discount"] as const;

export function sort(raw: string | undefined): (typeof SORTS)[number] {
  if (!raw) return "popular";
  const s = SORTS.find((x) => x === raw);
  if (!s) throw bad("invalid_parameter", "Parametar sort mora biti popular, price, unit ili discount.");
  return s;
}

export function offset(raw: string | undefined): number {
  if (!raw) return 0;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0 || n > 1500) throw bad("invalid_parameter", "Parametar offset mora biti cijeli broj od 0 do 1500.");
  return n;
}

/** keys=p:1,p:2 (at most 60 products). */
export function productKeys(raw: string | undefined): ProductKey[] {
  const list = [...new Set((raw ?? "").split(",").map((x) => x.trim()).filter(Boolean))];
  if (!list.length || list.length > 60) throw bad("invalid_parameter", "Pošaljite od 1 do 60 proizvoda u parametru keys.");
  return list.map((k) => productKey(k, false));
}

/** Optional chains=konzum,spar list. */
export function chains(raw: string | undefined): string[] | null {
  if (!raw) return null;
  raw = String(raw);
  const list = raw.split(",").map((c) => c.trim().toLowerCase()).filter(Boolean);
  if (!list.length) return null;
  for (const c of list)
    if (!/^[a-z0-9_-]{1,40}$/.test(c)) throw bad("invalid_parameter", `Neispravan naziv lanca: ${c}.`);
  return list;
}

/** A key as the client sent it. kind p = products.id, g = similar_groups.id,
 *  ean = barcode (alias), item = chain_items.id (alias). */
export interface ProductKey {
  key: string;
  kind: "p" | "g" | "ean" | "item";
  val: string;
}

const KEY_ERROR = "Neispravan ključ proizvoda. Očekuje se p:<broj>, g:<broj>, ean:<barkod> ili item:<broj>.";

export function productKey(raw: string, allowGroup = true): ProductKey {
  let k: string;
  try {
    k = decodeURIComponent(raw).trim();
  } catch {
    throw bad("invalid_key", KEY_ERROR);
  }
  let m = /^ean:(\d{4,14})$/.exec(k);
  if (m) return { key: k, kind: "ean", val: m[1] };
  m = /^(p|g|item):([1-9]\d{0,9})$/.exec(k);
  if (m && Number(m[2]) <= 2147483647) {
    if (m[1] === "g" && !allowGroup)
      throw bad("invalid_key", "Ključ skupine sličnih proizvoda (g:) može se koristiti samo u košarici.");
    return { key: k, kind: m[1] as ProductKey["kind"], val: m[2] };
  }
  throw bad("invalid_key", KEY_ERROR);
}

/** Optional location (search): all three absent, or a valid lat/lon. */
export function optionalPlace(lat?: string, lon?: string, radius?: string, only: { chains?: unknown; stores?: unknown } = {}): Place | null {
  if (!lat && !lon) return null;
  return place(lat, lon, radius, only);
}

/** Town search text, folded. */
export function placeQuery(raw: string | undefined): string {
  const q = fold((raw ?? "").trim()).slice(0, 60);
  if (q.length < 2) throw bad("query_too_short", "Upišite barem 2 znaka naziva mjesta.");
  return q;
}

export const HISTORY_DAYS = [30, 90, 365];

export function historyDays(raw: string | undefined): number {
  if (raw === undefined || raw === "") return 90;
  const n = Number(raw);
  if (!HISTORY_DAYS.includes(n)) throw bad("invalid_parameter", "Parametar days mora biti 30, 90 ili 365.");
  return n;
}

export const MAX_BASKET_ITEMS = 50;

export const DEFAULT_MAX_STORES = 30;
export const MAX_MAX_STORES = 200;

export interface BasketItem {
  key: ProductKey;
  qty: number;
  match: "exact" | "similar";
}

export interface BasketRequest {
  items: BasketItem[];
  place: Place;
  maxStores: number;
}

export function basket(body: unknown): BasketRequest {
  if (typeof body !== "object" || body === null || Array.isArray(body))
    throw bad("invalid_body", "Tijelo zahtjeva mora biti JSON objekt.");
  const b = body as Record<string, unknown>;
  if (!Array.isArray(b.items) || b.items.length === 0)
    throw bad("empty_basket", "Košarica je prazna: pošaljite barem jedan proizvod u polju items.");
  if (b.items.length > MAX_BASKET_ITEMS)
    throw bad("too_many_items", `Košarica smije imati najviše ${MAX_BASKET_ITEMS} proizvoda.`);
  // The same product with the same match twice: add the quantities together.
  const merged = new Map<string, BasketItem>();
  for (const it of b.items) {
    if (typeof it !== "object" || it === null || typeof (it as any).key !== "string")
      throw bad("invalid_item", "Svaki proizvod u košarici mora imati ključ (key).");
    const key = productKey((it as any).key);
    const rawQty = (it as any).qty ?? 1;
    const qty = typeof rawQty === "number" ? rawQty : NaN;
    if (!(qty > 0 && qty <= 999))
      throw bad("invalid_quantity", "Količina (qty) mora biti broj veći od 0 i najviše 999.");
    const rawMatch = (it as any).match ?? "exact";
    if (rawMatch !== "exact" && rawMatch !== "similar")
      throw bad("invalid_match", "Polje match mora biti \"exact\" ili \"similar\".");
    const match: BasketItem["match"] = key.kind === "g" ? "similar" : rawMatch;
    const id = `${key.key}|${match}`;
    const prev = merged.get(id);
    if (prev) prev.qty += qty;
    else merged.set(id, { key, qty, match });
  }
  let maxStores = DEFAULT_MAX_STORES;
  if (b.max_stores !== undefined) {
    const n = b.max_stores;
    if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > MAX_MAX_STORES)
      throw bad("invalid_parameter", `Parametar max_stores mora biti cijeli broj od 1 do ${MAX_MAX_STORES}.`);
    maxStores = n;
  }
  return { items: [...merged.values()], place: place(b.lat, b.lon, b.radius_km, { chains: b.chains, stores: b.stores }), maxStores };
}
