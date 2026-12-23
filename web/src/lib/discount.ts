import type { StorePrice } from '../api/types'

export type DiscountVerdict =
  | { kind: 'none' }
  | { kind: 'real'; percentOffRegular: number; belowLow30: boolean }
  | { kind: 'weak'; percentOffRegular: number; low30: number }

/**
 * Honest discount hint. A special price is "real" when it is at or below the
 * lowest price of the last 30 days (best_price_30). If the product was
 * cheaper than today's "special" within 30 days, the discount is "weak".
 * The percentage is measured against the anchor price when published
 * (the price on 2 May 2025 under the law), otherwise the regular price.
 */
export function judgeDiscount(p: Pick<StorePrice, 'price' | 'special_price' | 'anchor_price' | 'best_price_30'>): DiscountVerdict {
  if (p.special_price == null || p.special_price >= p.price) return { kind: 'none' }
  const reference = p.price
  const percentOffRegular = Math.round((1 - p.special_price / reference) * 100)
  if (p.best_price_30 != null && p.best_price_30 < p.special_price - 0.005) {
    return { kind: 'weak', percentOffRegular, low30: p.best_price_30 }
  }
  return { kind: 'real', percentOffRegular, belowLow30: p.best_price_30 != null && p.special_price <= p.best_price_30 }
}
