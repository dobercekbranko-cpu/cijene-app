import type { SearchResult } from '../api/types'

/**
 * Goods sold by weight have no barcode, so every chain's potatoes are a product of their own.
 * In a list of results those of one similar group become one row, at the place of the first: the
 * cheapest of them, with the prices and chains of all.
 */
export function mergeLoose(results: SearchResult[]): SearchResult[] {
  const at = new Map<string, number>()
  const out: SearchResult[] = []
  for (const r of results) {
    const group = r.per_kg ? r.similar_group : null
    const i = group ? at.get(group) : undefined
    if (i === undefined) {
      if (group) at.set(group, out.length)
      out.push(r)
      continue
    }
    const seen = out[i]
    // One nobody nearby sells says nothing about the prices nearby.
    if (r.min_price == null) continue
    if (seen.min_price == null) {
      out[i] = r
      continue
    }
    out[i] = {
      ...(r.min_price < seen.min_price ? r : seen),
      min_price: Math.min(r.min_price, seen.min_price),
      max_price: Math.max(r.max_price ?? r.min_price, seen.max_price ?? seen.min_price),
      chains: [...new Set([...seen.chains, ...r.chains])],
    }
  }
  return out
}
