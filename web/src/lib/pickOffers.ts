import type { Offer } from '../api/types'

/**
 * A few offers for the first screen. The full list goes by discount alone, and its top is often one
 * chain's meat and fish, or a piece price beside a kilo price. Here: products with a barcode first
 * (their old and new price are for the same thing), nothing over 65 % off, at most three per
 * chain, and those with a photo before those without. The discount decides the rest.
 */
export function pickOffers(offers: Offer[], count = 12, perChain = 3): Offer[] {
  const sure = (o: Offer) => (o.ean && o.percent_off <= 65 && !o.weak ? (o.thumb_url || o.image_url ? 2 : 1) : 0)
  const ranked = offers.map((o, i) => ({ o, i })).sort((a, b) => sure(b.o) - sure(a.o) || a.i - b.i)
  const used = new Map<string, number>()
  const out: Offer[] = []
  const rest: Offer[] = []
  for (const { o } of ranked) {
    const n = used.get(o.store.chain) ?? 0
    if (n < perChain && out.length < count) {
      out.push(o)
      used.set(o.store.chain, n + 1)
    } else rest.push(o)
  }
  return [...out, ...rest].slice(0, count)
}
