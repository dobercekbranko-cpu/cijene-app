// Opening hours as OpenStreetMap writes them ("Mo-Sa 07:00-21:00; Su 08:00-14:00; PH off").
// Only the common forms are read. Anything else gives null, never a guess.

/** Minutes since midnight; an end past 24:00 runs into the next day. */
export type Span = [from: number, to: number]
export interface Day {
  y: number
  m: number
  d: number
}

interface Rule {
  /** Days of the year as month * 100 + day; null = all year. */
  dates: Span[] | null
  /** 0 = Sunday; null = every day. */
  days: Set<number> | null
  holidays: boolean
  /** Added to the rule before it (after a comma) instead of replacing it. */
  added: boolean
  spans: Span[]
}
export type Hours = Rule[]

const DAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const DAY_IN = ['u nedjelju', 'u ponedjeljak', 'u utorak', 'u srijedu', 'u četvrtak', 'u petak', 'u subotu']
const MIDNIGHT = 24 * 60

const M = `(?:${MONTHS.join('|')})`
const D = `(?:${DAYS.join('|')})`
const DATE = `${M}(?: \\d{1,2})?(?:-${M}(?: \\d{1,2})?)?`
const DAY = `(?:${D}(?:-${D})?|PH)`
const TIME = '\\d{1,2}:\\d{2}-\\d{1,2}:\\d{2}'
const RULE = new RegExp(`^(${DATE}(?:,${DATE})*)?(?:(?:^|:? )(${DAY}(?:,${DAY})*))?(?:(?:^|:? )(${TIME}(?:,${TIME})*|off|closed|24/7))$`)

function readTime(text: string): number | null {
  const [h, min] = text.split(':').map(Number)
  const t = h * 60 + min
  return min < 60 && t <= MIDNIGHT ? t : null
}

function readSpans(text: string): Span[] | null {
  if (text === 'off' || text === 'closed') return []
  if (text === '24/7') return [[0, MIDNIGHT]]
  const out: Span[] = []
  for (const part of text.split(',')) {
    const [from, to] = part.split('-').map(readTime)
    if (from == null || to == null || from === MIDNIGHT || from === to) return null
    out.push([from, to < from ? to + MIDNIGHT : to])
  }
  return out.sort((a, b) => a[0] - b[0])
}

function readDates(text: string): Span[] | null {
  const out: Span[] = []
  for (const part of text.split(',')) {
    const [a, b = a] = part.split('-').map((s) => s.split(' '))
    // "Jun 15-Sep" and "Jun-Sep 15" leave open what is meant.
    if ((a[1] == null) !== (b[1] == null)) return null
    const from = (MONTHS.indexOf(a[0]) + 1) * 100 + Number(a[1] ?? 1)
    const to = (MONTHS.indexOf(b[0]) + 1) * 100 + Number(b[1] ?? 31)
    if (from % 100 < 1 || from % 100 > 31 || to % 100 < 1 || to % 100 > 31) return null
    out.push([from, to])
  }
  return out
}

function readRule(text: string, added: boolean): Rule | null {
  const m = RULE.exec(text)
  if (!m) return null
  const [, dateText, dayText, timeText] = m
  if (timeText === '24/7' && (dateText || dayText)) return null
  const spans = readSpans(timeText)
  const dates = dateText ? readDates(dateText) : null
  if (!spans || (dateText && !dates)) return null
  let days: Set<number> | null = null
  let holidays = false
  if (dayText) {
    days = new Set()
    for (const part of dayText.split(',')) {
      if (part === 'PH') {
        holidays = true
        continue
      }
      const [a, b = a] = part.split('-').map((d) => DAYS.indexOf(d))
      for (let i = a; ; i = (i + 1) % 7) {
        days.add(i)
        if (i === b) break
      }
    }
  }
  return { dates, days, holidays, added, spans }
}

/** null when any part of the value is not understood. */
export function parseHours(text: string | null | undefined): Hours | null {
  const rules: Hours = []
  for (const chunk of (text ?? '').trim().replace(/;$/, '').split(';')) {
    // "Mo-Fr 07:00-21:00, Sa 08:00-14:00": a comma before a day starts a further rule.
    const parts = chunk
      .trim()
      .replace(/\s+/g, ' ')
      .replace(/(\d|off|closed) ?, ?(?=[A-Z])/g, '$1|')
      .replace(/ ?([,-]) ?/g, '$1')
      .split('|')
    for (let i = 0; i < parts.length; i++) {
      const rule = readRule(parts[i], i > 0)
      if (!rule) return null
      rules.push(rule)
    }
  }
  return rules
}

// ---------------------------------------------------------------- days

function shift({ y, m, d }: Day, by: number): Day {
  const t = new Date(Date.UTC(y, m - 1, d + by))
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() }
}

const weekday = ({ y, m, d }: Day) => new Date(Date.UTC(y, m - 1, d)).getUTCDay()

/** Easter Sunday (Gregorian calendar). */
export function easter(y: number): Day {
  const a = y % 19
  const b = Math.floor(y / 100)
  const c = y % 100
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7
  const n = h + l - 7 * Math.floor((a + 11 * h + 22 * l) / 451) + 114
  return { y, m: Math.floor(n / 31), d: (n % 31) + 1 }
}

const FIXED_HOLIDAYS = [101, 106, 501, 530, 622, 805, 815, 1101, 1118, 1225, 1226]

/** Public holidays in Croatia. */
export function isHoliday(day: Day): boolean {
  if (FIXED_HOLIDAYS.includes(day.m * 100 + day.d)) return true
  // Easter, Easter Monday and Corpus Christi.
  return [0, 1, 60].some((n) => {
    const h = shift(easter(day.y), n)
    return h.m === day.m && h.d === day.d
  })
}

const inDates = (dates: Span[], n: number) => dates.some(([a, b]) => (a <= b ? n >= a && n <= b : n >= a || n <= b))
const oneDay = (r: Rule) => r.dates?.every(([a, b]) => a === b) ?? false

/** Hours on one day: [] = closed, 'holiday' = a holiday the value says nothing about, null = not known. */
export function hoursOn(hours: Hours, day: Day): Span[] | 'holiday' | null {
  const season = hours.filter((r) => !r.dates || inDates(r.dates, day.m * 100 + day.d))
  // Hours for the summer only say nothing about the winter.
  if (season.length === 0) return null
  const holiday = isHoliday(day)
  // On a holiday only rules for holidays or for that very date count.
  const rules = holiday
    ? season.filter((r) => r.holidays || oneDay(r))
    : season.filter((r) => (r.days ? r.days.has(weekday(day)) : true))
  if (holiday && rules.length === 0) return 'holiday'
  let spans: Span[] = []
  for (const r of rules) spans = r.added ? [...spans, ...r.spans] : r.spans
  return [...spans].sort((a, b) => a[0] - b[0])
}

// ---------------------------------------------------------------- words

const clock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Zagreb',
  hourCycle: 'h23',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
})

function inZagreb(now: Date): { day: Day; minute: number } {
  const p = Object.fromEntries(clock.formatToParts(now).map((x) => [x.type, Number(x.value)]))
  return { day: { y: p.year, m: p.month, d: p.day }, minute: p.hour * 60 + p.minute }
}

function formatTime(t: number): string {
  const inDay = t > MIDNIGHT ? t - MIDNIGHT : t
  return `${Math.floor(inDay / 60)}:${String(inDay % 60).padStart(2, '0')}`
}

const HOLIDAY = 'Praznik: provjerite radno vrijeme'

function describe(spans: Span[] | 'holiday' | null): string {
  if (spans === 'holiday') return HOLIDAY
  if (spans === null) return 'nepoznato'
  if (spans.length === 0) return 'zatvoreno'
  if (spans[0][0] === 0 && spans[0][1] === MIDNIGHT) return 'cijeli dan'
  return spans.map(([a, b]) => `${formatTime(a)} do ${formatTime(b)}`).join(' i ')
}

export interface OpenState {
  /** null = not known (a holiday). */
  open: boolean | null
  /** "Otvoreno do 21:00" */
  text: string
  /** "7:00 do 21:00", "zatvoreno" */
  today: string
  /** The same for the coming Sunday (today, when it is Sunday). */
  sunday: string
  /** The text rests on Sunday hours. Shops work only on some Sundays of the year, so they are not a promise. */
  checkSunday: boolean
}

/** What to say about a shop now, or null when the hours are missing or not fully understood. */
export function openState(text: string | null | undefined, now: Date = new Date()): OpenState | null {
  const hours = parseHours(text)
  if (!hours) return null
  const { day, minute } = inZagreb(now)
  const today = hoursOn(hours, day)
  const wd = weekday(day)
  const state = (open: boolean | null, line: string, on: Day = day): OpenState => ({
    open,
    text: line,
    today: describe(today),
    sunday: describe(hoursOn(hours, shift(day, (7 - wd) % 7))),
    checkSunday: weekday(on) === 0 && line !== 'Zatvoreno' && open !== null,
  })

  const before = hoursOn(hours, shift(day, -1))
  const late = Array.isArray(before) ? before.find(([, to]) => minute < to - MIDNIGHT) : undefined
  if (late) return state(true, `Otvoreno do ${formatTime(late[1])}`, shift(day, -1))
  if (today === null) return null
  if (today === 'holiday') return state(null, HOLIDAY)

  let current = today.find(([from, to]) => minute >= from && minute < to)
  if (current) {
    if (current[0] === 0 && current[1] === MIDNIGHT) return state(true, 'Otvoreno cijeli dan')
    // "07:00-13:00,13:00-20:00" is open until 20:00.
    for (const s of today) if (s[0] <= current[1] && s[1] > current[1]) current = s
    return state(true, `Otvoreno do ${formatTime(current[1])}`)
  }
  const later = today.find(([from]) => from > minute)
  if (later) return state(false, `Zatvoreno, otvara se u ${formatTime(later[0])}`)
  for (let i = 1; i <= 7; i++) {
    const next = shift(day, i)
    const spans = hoursOn(hours, next)
    if (!Array.isArray(spans)) break       // a holiday in between: the next opening is not known
    if (spans.length) return state(false, `Zatvoreno, otvara se ${i === 1 ? 'sutra' : DAY_IN[weekday(next)]} u ${formatTime(spans[0][0])}`, next)
  }
  return state(false, 'Zatvoreno')
}
