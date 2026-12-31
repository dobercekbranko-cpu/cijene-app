import { money } from './basket'
import { fold } from './text'

/** One product on a receipt. */
export interface ReceiptItem {
  name: string
  /** Pieces, or kilograms for goods sold by weight. */
  qty: number
  /** What was paid for the whole line, discounts already taken off. */
  paid: number
}

export interface Receipt {
  chain: string | null
  /** YYYY-MM-DD */
  date: string | null
  total: number | null
  items: ReceiptItem[]
  /** The products add up to the total: nothing was read wrong or left out. */
  complete: boolean
}

const num = (s: string) => Number(s.replace(/\s/g, '').replace(',', '.'))
// The amount at the end of a line, then the tax letter; "8" and "8B" are how "B" is often read.
const AMOUNT = /(-\s?)?(\d{1,4}[.,]\d{2})(-)?(?:\s?[A-E8]{1,2}|\s[A-Z0-9*])?\s*$/
const TIMES = /(\d{1,3}(?:[.,]\d{1,3})?)\s*(kg|kom|ko)?\.?\s*[x×*]\s*(\d{1,4}[.,]\d{2})(?:\s*(?:eur|€)?(?:\/\s?(?:kg|kom))?)/i
const TOTAL = /^\W*(sve)?ukupno\b|^\W*za (platiti|uplatu|naplatu)\b|^\W*total\b|^\W*iznos racuna\b/
const NOT_A_PRODUCT = /^\W*(pdv|pov\b|porez|osnovica|oib|gotovina|kartica|povrat\b|medu\w*|medju\w*|subtotal|usteda|ustedjeli|ukupna|naziv|racun|blagajn|tel|bod|stopa|visa|master|maestro|\d+([.,]\d+)?\s?%)/
const DISCOUNT = /popust|akcij|rabat|kupon|snizen/

/** The products, the total and the day from the text of a Croatian receipt, line by line. */
export function parseReceipt(text: string, today: string, chains: { code: string; name: string }[] = []): Receipt {
  const items: ReceiptItem[] = []
  let total: number | null = null
  let toPay = false
  let waiting = '' // a name whose price stands on the next line
  let begun = -1
  const lines = text.split('\n').map((l) => l.replace(/[|_~]/g, ' ').trim())
  lines.forEach((line, i) => {
    const plain = fold(line)
    const end = AMOUNT.exec(line)
    const amount = end ? (end[1] || end[3] ? -1 : 1) * num(end[2]) : null
    if (TOTAL.test(plain)) {
      waiting = ''
      const pay = /za (platiti|uplatu|naplatu)/.test(plain)
      if (amount !== null && amount > 0 && (total === null || (pay && !toPay))) {
        total = amount
        toPay = pay
      }
      return
    }
    if (total !== null || NOT_A_PRODUCT.test(plain)) return
    const times = TIMES.exec(line)
    const last = items[items.length - 1]
    // The quantity on a line of its own under a line that already has its price.
    if (times && times.index + times[0].length >= line.length - 2) {
      if (!waiting && last && Math.abs(num(times[1]) * num(times[3]) - last.paid) < 0.02) last.qty = num(times[1])
      return
    }
    if (amount !== null && (amount < 0 || DISCOUNT.test(plain))) {
      if (amount < 0 && last) last.paid = money(last.paid + amount)
      return
    }
    const before = clean(times ? line.slice(0, times.index) : end ? line.slice(0, end.index) : line)
    if (amount === null) {
      if (letters(before) >= 3) waiting = before
      return
    }
    const name = letters(before) >= 3 ? before : waiting
    waiting = ''
    if (!name || amount === 0) return
    if (begun < 0) begun = i
    items.push({ name, qty: times ? num(times[1]) || 1 : 1, paid: amount })
  })
  const sum = money(items.reduce((s, x) => s + x.paid, 0))
  return {
    // The products are left out: "Dukat" is also a brand of milk.
    chain: chainOf(begun < 0 ? text : lines.slice(0, begun).join('\n'), chains),
    date: dateOf(text, today),
    total: total ?? (items.length ? sum : null),
    items,
    complete: total !== null && Math.abs(sum - total) < 0.015,
  }
}

/** The best of several readings of one receipt: one that adds up, else the one with most products. */
export function bestReading(all: Receipt[]): Receipt {
  const worth = (r: Receipt) => (r.complete ? 1000 : 0) + (r.total !== null ? 100 : 0) + r.items.length
  return all.reduce((a, b) => (worth(b) > worth(a) ? b : a))
}

const letters = (s: string) => (s.match(/\p{L}/gu) ?? []).length
/** Without what the edge of the paper leaves at the beginning ("E   MLIJEKO", ": Jaja"). */
const clean = (s: string) => s.replace(/^[^\p{L}\d]*(?:[\p{L}\d]\s{2,})?[^\p{L}\d]*/u, '').replace(/\s+/g, ' ').trim()

function chainOf(text: string, chains: { code: string; name: string }[]): string | null {
  const t = ` ${fold(text).replace(/[^a-z0-9]+/g, ' ')} `
  const found = chains
    .map((c) => ({ c, at: Math.min(...[c.name, c.code].map((n) => t.indexOf(` ${fold(n).replace(/[^a-z0-9]+/g, ' ').trim()} `)).map((n) => (n < 0 ? Infinity : n))) }))
    .filter((x) => x.at < Infinity)
    .sort((a, b) => a.at - b.at)
  return found[0]?.c.code ?? null
}

/** The first day on the receipt that is not in the future and not older than two years. */
function dateOf(text: string, today: string): string | null {
  for (const m of text.matchAll(/\b(\d{1,2})[./-]\s?(\d{1,2})[./-]\s?(20\d{2}|\d{2})\b|\b(20\d{2})-(\d{2})-(\d{2})\b/g)) {
    const [d, mo, y] = m[4] ? [m[6], m[5], m[4]] : [m[1], m[2], m[3]]
    const day = `${y.length === 2 ? `20${y}` : y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`
    if (isDay(day) && day <= today && day >= `${Number(today.slice(0, 4)) - 2}${today.slice(4)}`) return day
  }
  return null
}

const isDay = (d: string) => {
  const t = new Date(`${d}T00:00:00Z`)
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === d
}

/**
 * The square code that fiscal receipts carry: an address of the tax office with the time and the
 * amount. `read` is the total read from the text: it settles whether "1303" means 13.03 or 1303.
 */
export function parseTaxCode(text: string, read: number | null = null): { date: string; total: number } | null {
  if (!/porezna/i.test(text)) return null
  const day = /[?&]datv=(20\d{2})(\d{2})(\d{2})/i.exec(text)
  const sum = /[?&]izn=([\d.,]+)/i.exec(text)
  if (!day || !sum) return null
  const date = `${day[1]}-${day[2]}-${day[3]}`
  const whole = /^\d+$/.test(sum[1])
  const total = whole ? (read === Number(sum[1]) ? read : Number(sum[1]) / 100) : num(sum[1].replace(/[.,](?=\d{3}(\D|$))/g, ''))
  return isDay(date) && total > 0 ? { date, total: money(total) } : null
}

const words = (s: string) =>
  fold(s)
    .replace(/\d+([.,]\d+)?\s?(kg|g|dag|l|ml|cl|kom|%)?/g, ' ')
    .split(/[^a-z]+/)
    .filter((w) => w.length >= 2)

/** The words to search a product by: receipts shorten them, and the search accepts beginnings. */
export function searchWords(name: string): string {
  return words(name)
    .filter((w) => w.length >= 3)
    .slice(0, 4)
    .join(' ')
}

/** Grams or millilitres, or null. "2,8%" and "10/1" are no size. */
export function sizeOf(text: string): number | null {
  const m = /(?:(\d{1,2})\s?x\s?)?(\d+(?:[.,]\d+)?)\s?(kg|dag|g|gr|ml|cl|l|lit)\b/i.exec(fold(text))
  if (!m) return null
  const by = { kg: 1000, dag: 10, g: 1, gr: 1, ml: 1, cl: 10, l: 1000, lit: 1000 }[m[3]]!
  return Math.round(Number(m[1] ?? 1) * num(m[2]) * by * 100) / 100
}

export interface Candidate {
  name: string
  brand: string | null
  quantity: string | null
  unit: string | null
  min_price: number | null
  max_price: number | null
}

/** The product that a line of a receipt means, or null when none is close enough. */
export function bestMatch<T extends Candidate>(item: ReceiptItem, list: T[]): T | null {
  const mine = words(item.name)
  if (!mine.length) return null
  const size = sizeOf(item.name)
  const each = item.paid / item.qty
  const scored = list.flatMap((c) => {
    if (c.min_price === null) return []
    const theirs = words(`${c.name} ${c.brand ?? ''}`)
    const same = (a: string, b: string) => a === b || (a.length >= 3 && b.startsWith(a)) || (a.length >= 4 && b.length >= 4 && a.slice(0, 4) === b.slice(0, 4))
    const hit = mine.filter((w) => theirs.some((t) => same(w, t))).length / mine.length
    const s = sizeOf(`${c.quantity ?? ''} ${c.unit ?? ''}`) ?? sizeOf(c.name)
    if (hit < 0.6 || (size !== null && s !== null && Math.abs(size - s) > 0.02 * size)) return []
    // Between equally good names, the one with the nearest price; it is far off for another size.
    return [{ c, score: hit + (size !== null && s !== null ? 0.3 : 0) - Math.min(0.2, theirs.length * 0.01), off: Math.abs(c.min_price - each) }]
  })
  scored.sort((a, b) => (Math.abs(b.score - a.score) > 0.08 ? b.score - a.score : a.off - b.off))
  const best = scored[0]
  // Three times the price or a third of it: surely another product.
  return best && each < 3 * (best.c.max_price ?? best.c.min_price!) && each > best.c.min_price! / 3 ? best.c : null
}

/** What was paid for one piece or kilogram, against the lowest and highest published price. */
export function judge(item: ReceiptItem, low: number, high: number): { paid: number; over: number } {
  const paid = money(item.paid / item.qty)
  return { paid, over: paid > high + 0.0051 ? money(paid - high) : paid < low - 0.0051 ? money(paid - low) : 0 }
}
