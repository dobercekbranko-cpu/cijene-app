const num = new Intl.NumberFormat('hr-HR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const km = new Intl.NumberFormat('hr-HR', { maximumFractionDigits: 1 })

/** "1,29 €". The sign is written here: some phones would say "1,29 EUR". */
export function formatEur(n: number): string {
  return `${num.format(n)}\u00a0€`
}

const pct = new Intl.NumberFormat('hr-HR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })

/** "+1,4 %", "−0,3 %", "0,0 %". */
export function formatChange(percent: number): string {
  const n = Math.round(percent * 10) / 10
  return `${n > 0 ? '+' : n < 0 ? '−' : ''}${pct.format(Math.abs(n))}\u00a0%`
}

/** "1,4 %" */
export function formatPercent(percent: number): string {
  return `${pct.format(Math.abs(percent))}\u00a0%`
}

/** "1,29" (no currency sign, for the big tag where € is drawn separately) */
export function formatAmount(n: number): string {
  return num.format(n)
}

export function formatKm(n: number): string {
  if (n < 1) return `${Math.round(n * 1000)} m`
  return `${km.format(n)} km`
}

/** A store placed only at its town's centre has no real distance: say so instead of "20 m". */
export function formatDistance(n: number, precision?: string | null, start = true): string {
  if (precision === 'town') return start ? 'Udaljenost nepoznata' : 'udaljenost nepoznata'
  return formatKm(n)
}

/** "2,7 km od vas", or "Udaljenost nepoznata" for a store known only by its town. */
export function distanceFromYou(n: number, precision?: string | null): string {
  return precision === 'town' ? 'Udaljenost nepoznata' : `${formatKm(n)} od vas`
}

const MONTHS = ['siječnja', 'veljače', 'ožujka', 'travnja', 'svibnja', 'lipnja', 'srpnja', 'kolovoza', 'rujna', 'listopada', 'studenoga', 'prosinca']

/** "25. studenoga 2026." from "2026-11-25" (written out, so screen readers say it well). */
export function formatDateLong(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number)
  if (!y || !m || !d) return iso
  return `${d}. ${MONTHS[m - 1]} ${y}.`
}

/** "25. 11." for chart axes. */
export function formatDateShort(iso: string): string {
  const [, m, d] = iso.split('-').map(Number)
  return `${d}. ${m}.`
}

/** "1 l", "500 g", "10 kom", or "po kg" for weighed goods (no quantity, unit kg). */
export function formatSize(quantity: string | null, unit: string | null): string | null {
  if (!quantity) return unit === 'kg' ? 'po kg' : null
  return [quantity.replace('.', ','), unit].filter(Boolean).join(' ')
}

const BASE: Record<string, [number, string]> = { kg: [1000, 'g'], g: [1, 'g'], l: [1000, 'ml'], dl: [100, 'ml'], ml: [1, 'ml'], kom: [1, 'kom'] }

/** Every amount in a text in one measure: "0,75 l" and "750 ml" are both "750ml". */
function amounts(text: string): string[] {
  return [...text.toLowerCase().matchAll(/(\d+(?:[.,]\d+)?)\s*(kg|g|dl|ml|l|kom)(?![\p{L}\d])/gu)].map(([, n, u]) => {
    const [times, base] = BASE[u]
    return Math.round(Number(n.replace(',', '.')) * times) + base
  })
}

/** " (650 g)" unless the name already says the pack size. */
export function sizeNote(name: string, size: string | null): string {
  if (!size) return ''
  const own = amounts(size)[0]
  return own && amounts(name).includes(own) ? '' : ` (${size})`
}

/** Croatian plural for counts: 1 artikl, 2 artikla, 5 artikala. */
export function plural(n: number, one: string, few: string, many: string): string {
  const mod10 = n % 10
  const mod100 = n % 100
  if (mod10 === 1 && mod100 !== 11) return one
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few
  return many
}

/** "po kg", "po l", "po komadu" for a unit price. Uses the API's unit_price_per; guesses from the pack unit for v1 APIs. */
export function unitPerLabel(per: 'kg' | 'l' | 'kom' | null | undefined, packUnit?: string | null): string {
  const p = per ?? (packUnit === 'g' || packUnit === 'kg' ? 'kg' : packUnit === 'ml' || packUnit === 'l' ? 'l' : packUnit === 'kom' ? 'kom' : null)
  if (p === 'kg') return 'po kg'
  if (p === 'l') return 'po litri'
  if (p === 'kom') return 'po komadu'
  return 'po jedinici'
}

const PER_BASE: Record<string, [number, 'kg' | 'l' | 'kom']> = { g: [1000, 'kg'], kg: [1, 'kg'], ml: [1000, 'l'], dl: [10, 'l'], l: [1, 'l'], kom: [1, 'kom'] }

/** "5,38 € po kg" from a pack's price and size; null when the pack is one kilo, litre or piece. */
export function unitPriceText(price: number | null, quantity: string | null, unit: string | null): string | null {
  const size = Number((quantity ?? '').replace(',', '.'))
  const base = PER_BASE[unit ?? '']
  if (price == null || !base || !(size > 0) || size === base[0]) return null
  return `${formatEur(Math.round((price / size) * base[0] * 100) / 100)} ${unitPerLabel(base[1])}`
}
