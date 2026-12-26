import type { BasketLine, GroupKey, MatchMode, MissingItem, ProductKey, Store, StoreBasket, UsedProduct } from '../api/types'
import { fold } from './text'

// ---------------------------------------------------------------------------
// Shopping list (what the person keeps on the device)
// ---------------------------------------------------------------------------

export const MAX_BASKET_ITEMS = 50 // contract limit
/** Items written in the person's own words are not sent to the API, so they have a limit of their own. */
export const MAX_FREE_ITEMS = 50
export const MAX_FREE_TEXT = 60
export const MAX_QTY = 99

export interface ListItem {
  key: ProductKey
  name: string
  /** Shown next to the name, e.g. "1 l" */
  size: string | null
  qty: number
  /** "exact": only this product. "similar": any product from its similar group. */
  match: MatchMode
  /** The product's similar group, or null (then the item is always exact). */
  group: GroupKey | null
  addedAt: string
  /** Ticked off in the shop. */
  done?: boolean
  /** Category code, for the order of departments in the shop; missing = not known. */
  category?: string
}

const FREE = 'tekst:'

/** Written in the person's own words ("rođendanska torta"): no product, so no price to compare. */
export function isFree(item: { key: string }): boolean {
  return item.key.startsWith(FREE)
}

/** The same words give the same key, so writing "Kruh" twice does not make two rows. */
export function freeKey(text: string): ProductKey {
  return FREE + fold(tidyText(text))
}

export function tidyText(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, MAX_FREE_TEXT).trim()
}

/** Lists saved before v1.1 have no match or group: treat them as exact. Also repairs odd values. */
export function normalizeListItem(raw: Partial<ListItem> & { key: string }): ListItem {
  const group = typeof raw.group === 'string' && raw.group ? raw.group : null
  const name = typeof raw.name === 'string' && raw.name.trim() ? raw.name : raw.key.replace(FREE, '')
  return {
    key: raw.key,
    // Lists saved before 24 Dec 2026 may hold the shop's till codes ("..._OC", "1,000 L L").
    name: isFree(raw) ? name : name.replace(/_+[A-Z0-9]{1,4}$/, ''),
    size: raw.size && /^(\d+([.,]\d+)? (g|kg|ml|l|kom)|po kg)$/.test(raw.size) ? raw.size : null,
    qty: clampQty(raw.qty ?? 1),
    match: raw.match === 'similar' && group ? 'similar' : 'exact',
    group,
    addedAt: raw.addedAt ?? new Date(0).toISOString(),
    ...(raw.done ? { done: true } : {}),
    ...(typeof raw.category === 'string' ? { category: raw.category } : {}),
  }
}

/** Switch an item between "only this product" and "any similar". Items without a group stay exact. */
export function setMatch(items: ListItem[], key: ProductKey, match: MatchMode): ListItem[] {
  return items.map((i) => (i.key === key ? { ...i, match: match === 'similar' && i.group ? 'similar' : 'exact' } : i))
}

export function clampQty(qty: number): number {
  if (!Number.isFinite(qty)) return 1
  return Math.min(MAX_QTY, Math.max(1, Math.round(qty)))
}

export type NewListItem = Pick<ListItem, 'key' | 'name' | 'size'> & { qty?: number; match?: MatchMode; group?: GroupKey | null; category?: string }

/** How many more of this kind (products, or own words) fit on the list. */
function roomFor(items: ListItem[], free: boolean): number {
  return Math.max(0, (free ? MAX_FREE_ITEMS : MAX_BASKET_ITEMS) - items.filter((i) => isFree(i) === free).length)
}

/**
 * Add a product, or raise its quantity if it is already on the list (a new choice of match wins).
 * A ticked item that is added again is needed again, so its tick goes. Returns a new array.
 */
export function addToList(items: ListItem[], item: NewListItem, now = new Date()): ListItem[] {
  const qty = clampQty(item.qty ?? 1)
  const existing = items.find((i) => i.key === item.key)
  if (existing) {
    return items.map((i) =>
      i.key === item.key ? normalizeListItem({ ...i, qty: i.qty + qty, match: item.match ?? i.match, group: item.group ?? i.group, category: item.category ?? i.category, done: false }) : i,
    )
  }
  const free = isFree(item)
  if (!roomFor(items, free)) {
    throw new Error(free ? `Na popisu može biti najviše ${MAX_FREE_ITEMS} stavki bez proizvoda.` : `Košarica može imati najviše ${MAX_BASKET_ITEMS} proizvoda.`)
  }
  return [...items, normalizeListItem({ ...item, qty, addedAt: now.toISOString() })]
}

/** Add a shared list to one's own: for a product on both, the larger quantity stays.
 *  left = how many did not fit within the 50-product limit. */
export function mergeLists(mine: ListItem[], theirs: ListItem[]): { items: ListItem[]; left: number } {
  const items = mine.map((i) => {
    const t = theirs.find((x) => x.key === i.key)
    return t ? { ...i, qty: Math.max(i.qty, t.qty) } : i
  })
  let left = 0
  for (const t of theirs) {
    if (items.some((i) => i.key === t.key)) continue
    if (roomFor(items, isFree(t))) items.push(t)
    else left++
  }
  return { items, left }
}

/** The list cut to what it can hold (a list from outside may be longer). */
export function withinLimits(items: ListItem[]): ListItem[] {
  return mergeLists([], items).items
}

/** Add items in the person's own words. left = how many did not fit. */
export function addFreeItems(items: ListItem[], texts: { name: string; qty: number }[], now = new Date()): { items: ListItem[]; added: number; left: number } {
  let added = 0
  let left = 0
  for (const t of texts) {
    const name = tidyText(t.name)
    if (!name) continue
    try {
      items = addToList(items, { key: freeKey(name), name, size: null, qty: t.qty }, now)
      added++
    } catch {
      left++
    }
  }
  return { items, added, left }
}

const BULLET = /^\s*(?:[-*•–·✓✔☐☑▢]|\[[ xX]?\]|\d{1,2}[.)](?=\s))\s*/u

/**
 * "kruh, mlijeko" or a list pasted from a message, as separate items. "2x jogurt" and "jogurt x2"
 * give a quantity; "2 kg brašna" stays as written. A comma inside a number ("1,5 l") does not split,
 * and a row with a bullet is one item even with commas in it. A row ending with ":" is a heading.
 */
export function parseItems(text: string): { name: string; qty: number }[] {
  const out: { name: string; qty: number }[] = []
  for (const row of text.split(/[\n\r]+/)) {
    if (/:\s*$/.test(row)) continue
    const parts = BULLET.test(row) ? [row] : row.split(/;|,(?!\d)|(?<!\d),/)
    for (let part of parts) {
      while (BULLET.test(part)) part = part.replace(BULLET, '')
      const m = /^(\d{1,2})\s*[x×]\s*(\D.*)$/iu.exec(part.trim()) ?? null
      const e = m ? null : /^(.*\S)\s+(?:[x×]\s*(\d{1,2})|(\d{1,2})\s*[x×])$/iu.exec(part.trim())
      const name = tidyText(m ? m[2] : e ? e[1] : part)
      if (!/[\p{L}\d]/u.test(name)) continue
      out.push({ name, qty: clampQty(Number(m ? m[1] : e ? (e[2] ?? e[3]) : 1)) })
    }
  }
  return out
}

/** Set a quantity; 0 or less removes the item. */
export function setQty(items: ListItem[], key: ProductKey, qty: number): ListItem[] {
  if (qty <= 0) return items.filter((i) => i.key !== key)
  return items.map((i) => (i.key === key ? { ...i, qty: clampQty(qty) } : i))
}

export function removeFromList(items: ListItem[], key: ProductKey): ListItem[] {
  return items.filter((i) => i.key !== key)
}

/** Undo a removal: what is missing comes back in its old place; everything changed since then stays. */
export function putBack(items: ListItem[], before: ListItem[]): ListItem[] {
  const now = new Map(items.map((i) => [i.key, i]))
  const was = new Set(before.map((i) => i.key))
  return withinLimits([...before.map((i) => now.get(i.key) ?? i), ...items.filter((i) => !was.has(i.key))])
}

export function itemCount(items: ListItem[]): number {
  return items.reduce((n, i) => n + i.qty, 0)
}

// ---------------------------------------------------------------------------
// Comparing a basket across stores (the contract's ranking rule)
// ---------------------------------------------------------------------------

/** Round to cents the way money is shown. */
export function money(n: number): number {
  return Math.round(n * 100) / 100
}

export interface BasketItemIn {
  key: ProductKey
  qty: number
  match?: MatchMode
}

/** What a store offers for one item: its price, and for "similar" items which product it used. */
export interface StoreChoice {
  effective_price: number
  used?: UsedProduct
}

/**
 * Build one store's basket from the prices it has.
 * pick returns the store's price for the item (for "similar", its cheapest product from the group),
 * or null when the store has nothing suitable. nameOf names missing items.
 */
export function buildStoreBasket(
  store: Store,
  items: BasketItemIn[],
  pick: (item: BasketItemIn) => StoreChoice | null,
  nameOf: (key: ProductKey) => string | null = (k) => k,
): StoreBasket {
  const lines: BasketLine[] = []
  const missing: MissingItem[] = []
  for (const it of items) {
    const p = pick(it)
    if (p == null) {
      missing.push({ key: it.key, name: nameOf(it.key) })
    } else {
      const line: BasketLine = { key: it.key, qty: it.qty, match: it.match ?? 'exact', effective_price: p.effective_price, line_total: money(p.effective_price * it.qty) }
      if (p.used) line.used = p.used
      lines.push(line)
    }
  }
  const total = money(lines.reduce((s, l) => s + l.line_total, 0))
  return { store, total, complete: missing.length === 0, missing, lines }
}

/**
 * Contract order: complete stores first by total; then incomplete stores by
 * number missing, then total. Distance breaks ties. An incomplete basket is
 * never ranked above a complete one. Stores with none of the items are dropped.
 */
export function rankStoreBaskets(baskets: StoreBasket[]): StoreBasket[] {
  return baskets
    .filter((b) => b.lines.length > 0)
    .slice()
    .sort((a, b) => {
      if (a.complete !== b.complete) return a.complete ? -1 : 1
      if (!a.complete && a.missing.length !== b.missing.length) return a.missing.length - b.missing.length
      if (a.total !== b.total) return a.total - b.total
      // A store known only by its town has no real distance: after stores with one.
      const townA = a.store.location_precision === 'town' ? 1 : 0
      const townB = b.store.location_precision === 'town' ? 1 : 0
      if (townA !== townB) return townA - townB
      return a.store.distance_km - b.store.distance_km
    })
}

export interface BasketSummary {
  complete: StoreBasket[]
  incomplete: StoreBasket[]
  cheapestComplete: StoreBasket | null
  /** How much the cheapest complete store saves against the dearest complete store. */
  spread: number
}

/** Split a ranked answer for display. Saving is only ever measured between equal (complete) baskets. */
export function summarize(ranked: StoreBasket[]): BasketSummary {
  const complete = ranked.filter((b) => b.complete)
  const incomplete = ranked.filter((b) => !b.complete)
  const cheapestComplete = complete[0] ?? null
  const spread = complete.length > 1 ? money(complete[complete.length - 1].total - complete[0].total) : 0
  return { complete, incomplete, cheapestComplete, spread }
}
