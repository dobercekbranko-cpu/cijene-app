import type { CijeneApi, HistoryDays, SearchResult } from '../api'
import { bestMatch, judge, searchWords, type ReceiptItem } from './receipt'

export interface Checked {
  item: ReceiptItem
  /** null: the product was not recognised, or has no published price for that day. */
  found: { product: SearchResult; low: number; high: number; date: string; paid: number; over: number } | null
}

/** Finds each product of a receipt in the price list of its chain, as it was on the day of the
 *  receipt. One question at a time; a product that cannot be found is said so, never guessed. */
export async function checkReceipt(api: CijeneApi, chain: string, date: string, latest: string, items: ReceiptItem[], onStep: (done: Checked[]) => void, signal: AbortSignal): Promise<Checked[]> {
  const out: Checked[] = []
  for (const item of items) {
    out.push({ item, found: await find(api, chain, date, latest, item, signal) })
    signal.throwIfAborted()
    onStep([...out])
  }
  return out
}

async function find(api: CijeneApi, chain: string, date: string, latest: string, item: ReceiptItem, signal: AbortSignal): Promise<Checked['found']> {
  const q = searchWords(item.name)
  if (!q || /naknad|vrecic|vrećic|kaucij/i.test(item.name)) return null
  const { results } = await api.search(q, { limit: 30, chains: [chain] }, signal)
  const product = bestMatch(item, results)
  if (!product) return null
  let [low, high, day] = [product.min_price!, product.max_price ?? product.min_price!, latest]
  if (date < latest) {
    const age = (Date.parse(latest) - Date.parse(date)) / 86_400_000
    const span = ([30, 90, 365] as HistoryDays[]).find((d) => age < d - 1)
    if (!span) return null
    const { series } = await api.history(product.key, span, signal)
    const point = series.find((s) => s.chain === chain)?.points.filter((p) => p.date <= date).at(-1)
    if (!point) return null
    ;[low, high, day] = [point.min, point.max, date]
  }
  return { product, low, high, date: day, ...judge(item, low, high) }
}
