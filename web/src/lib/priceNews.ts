import type { ProductAtBest } from '../api'
import type { Followed } from '../storage/profileStore'

/** A followed product that got cheaper since its price was last seen. */
export interface PriceNews {
  key: string
  name: string
  price: number
  was: number
  shop: string
}

/** Less than a cent is no difference. */
const CENT = 0.005

/** Cheaper than last time; with a wished price only when the price comes down to it. */
export function isNews(now: number | null | undefined, seen: number | null | undefined, target?: number | null): boolean {
  if (now == null || seen == null) return false
  if (target != null) return now <= target + CENT && seen > target + CENT
  return now < seen - CENT
}

export function priceNews(followed: Followed[], products: Map<string, ProductAtBest>): PriceNews[] {
  return followed.flatMap((f) => {
    const p = products.get(f.key)
    return isNews(p?.min_price, f.seen, f.target) ? [{ key: f.key, name: f.name, price: p!.min_price!, was: f.seen!, shop: p!.store?.chain_name ?? '' }] : []
  })
}

/** The followed products with the prices of now as the last seen ones. */
export function seenNow(followed: Followed[], products: Map<string, ProductAtBest>): Followed[] {
  return followed.map((f) => {
    const now = products.get(f.key)?.min_price
    return now == null || now === f.seen ? f : { ...f, seen: now }
  })
}

/** Products by the key they were asked for. */
export const byAsked = (products: ProductAtBest[]) => new Map(products.map((p) => [(p.asked ?? p.key) as string, p]))
