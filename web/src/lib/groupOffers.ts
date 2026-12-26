import type { Offer } from '../api/types'

export interface OfferGroup {
  first: Offer
  /** The same kind of goods in the same chain at the same old and new price: other flavours. */
  others: Offer[]
}

/** One row for "the same salad in eight flavours", in the order of the list. */
export function groupOffers(offers: Offer[]): OfferGroup[] {
  const groups = new Map<string, OfferGroup>()
  for (const o of offers) {
    const kind = o.category ? `${o.store.chain}|${o.category}|${o.regular_price}|${o.special_price}` : o.key
    const seen = groups.get(kind)
    if (seen) seen.others.push(o)
    else groups.set(kind, { first: o, others: [] })
  }
  return [...groups.values()]
}
