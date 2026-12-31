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

/** The years with purchases and this one, newest first. */
export function yearsOf(list: Purchase[], today: string): string[] {
  return [...new Set([today.slice(0, 4), ...list.map((p) => p.date.slice(0, 4))])].sort().reverse()
}

export interface Year {
  year: string
  total: number
  count: number
  /** Per month that has already begun and, in the first year, since the first purchase. */
  average: number
  /** January first; the months of this year that have not come yet are left out. */
  months: Month[]
}

export function byYear(list: Purchase[], year: string, today: string): Year {
  const last = year === today.slice(0, 4) ? Number(today.slice(5, 7)) : 12
  const months = byMonth(list, `${year}-${String(last).padStart(2, '0')}-01`, last).reverse()
  const begun = list.reduce((min, p) => (p.date < min ? p.date : min), '9999').slice(0, 7)
  const counted = months.filter((m) => m.month >= begun).length
  const total = money(months.reduce((s, m) => s + m.total, 0))
  return { year, total, count: months.reduce((s, m) => s + m.count, 0), average: counted ? money(total / counted) : 0, months }
}

/** Where the money of one month (YYYY-MM) or year (YYYY) went, biggest first. */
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
