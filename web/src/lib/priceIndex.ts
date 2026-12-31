import type { PriceIndexResponse, PriceRegion } from '../api'

/** Percent between two sample days of one series, or null when it was not known on one of them. */
export function changeBetween(values: (number | null)[], from: number, to: number): number | null {
  const a = values[from]
  const b = values[to]
  return a == null || b == null ? null : (Math.exp(b - a) - 1) * 100
}

/** Periods to choose at a tap: everything, and each year that has at least two sample days. A year
 *  begins on its first sample day, so the change of January counts to it. */
export function periods(days: string[]): { value: string; label: string; from: number; to: number }[] {
  const out = [{ value: 'all', label: 'Sve', from: 0, to: days.length - 1 }]
  for (const y of [...new Set(days.map((d) => d.slice(0, 4)))].reverse()) {
    const from = days.findIndex((d) => d.startsWith(y))
    const to = days.findLastIndex((d) => d.startsWith(y))
    if (to > from) out.push({ value: y, label: `${y}.`, from, to })
  }
  return out
}

export function seriesOf(t: PriceIndexResponse, region: PriceRegion, kind: 'all' | 'department' | 'chain') {
  return t.series.filter((s) => s.region === region && s.kind === kind)
}

export interface Season {
  year: string
  /** Percent the coast was dearer on average from 1 July to 31 August, and in the other months. */
  summer: number
  rest: number | null
}

/** How much dearer the coast is in the summer of each year, compared with the other months. */
export function seasons(days: string[], gap: (number | null)[]): Season[] {
  const mean = (x: number[]) => (x.length ? (Math.exp(x.reduce((a, b) => a + b, 0) / x.length) - 1) * 100 : null)
  const known = days.flatMap((d, i) => (gap[i] == null ? [] : [{ d, v: gap[i]! }]))
  const high = (d: string) => ['07', '08'].includes(d.slice(5, 7))
  // June and September lie between: neither the season nor the rest of the year.
  const quiet = (d: string) => !['06', '07', '08', '09'].includes(d.slice(5, 7))
  return [...new Set(known.map((k) => k.d.slice(0, 4)))].flatMap((year) => {
    const of = known.filter((k) => k.d.startsWith(year))
    const summer = mean(of.filter((k) => high(k.d)).map((k) => k.v))
    return summer === null ? [] : [{ year, summer, rest: mean(of.filter((k) => quiet(k.d)).map((k) => k.v)) }]
  })
}
