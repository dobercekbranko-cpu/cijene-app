import type { Purchase } from '../storage/profileStore'
import { money } from './basket'

export interface Month {
  /** YYYY-MM */
  month: string
  total: number
  count: number
}

/** The last `n` months up to today, newest first, empty ones included. */
export function byMonth(list: Purchase[], today: string, n = 6): Month[] {
  const out: Month[] = []
  let [y, m] = today.split('-').map(Number)
  for (let i = 0; i < n; i++) {
    const month = `${y}-${String(m).padStart(2, '0')}`
    const rows = list.filter((p) => p.date.startsWith(month))
    out.push({ month, total: money(rows.reduce((s, p) => s + p.amount, 0)), count: rows.length })
    m -= 1
    if (m === 0) {
      m = 12
      y -= 1
    }
  }
  return out
}

/** Where the money of one month went, biggest first. */
export function byShop(list: Purchase[], month: string): { where: string; total: number }[] {
  const sums = new Map<string, number>()
  for (const p of list) if (p.date.startsWith(month)) sums.set(p.where, money((sums.get(p.where) ?? 0) + p.amount))
  return [...sums].map(([where, total]) => ({ where, total })).sort((a, b) => b.total - a.total)
}

/** "12,50", "12.5" or "1.234,00" as euros; null when it is not an amount. */
export function parseAmount(text: string): number | null {
  let t = text.trim().replace(/\s|€/g, '')
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.')
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(t)) return null
  const n = Number(t)
  return n > 0 ? n : null
}

/** Today in the person's own time zone. */
export function todayIso(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}
