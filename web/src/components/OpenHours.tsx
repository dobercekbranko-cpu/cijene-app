import { openState } from '../lib/hours'

/**
 * One line about a shop's opening hours, or nothing when they are not known.
 * `week` adds today's and Sunday's hours. Show <HoursCredit /> once on every page that uses it.
 */
export function OpenHours({ hours, week = false, now, className = '' }: { hours: string | null | undefined; week?: boolean; now?: Date; className?: string }) {
  const s = openState(hours, now)
  if (!s) return null
  // On a holiday the usual hours would only mislead.
  const more = [
    week && s.open !== null && `danas ${s.today}`,
    week && s.open !== null && /\d|zatvoreno|cijeli/.test(s.sunday) && `nedjeljom ${s.sunday}`,
    s.checkSunday && 'nedjeljom provjerite',
  ].filter(Boolean)
  return (
    <span className={`block text-sm text-ink-soft ${className}`}>
      <span className={s.open ? 'font-semibold text-sea' : 'font-semibold text-ink'}>{s.text}</span>
      {more.length > 0 && `, ${more.join(', ')}`}
    </span>
  )
}

/** The credit OpenStreetMap asks for: its name and a link to the licence of the data (ODbL). */
export function HoursCredit({ className = '' }: { className?: string }) {
  return (
    <span className={`block text-sm text-ink-soft ${className}`}>
      Radno vrijeme:{' '}
      <a
        href="https://opendatacommons.org/licenses/odbl/"
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex min-h-11 items-center underline underline-offset-4"
      >
        © OpenStreetMap
        <span className="sr-only">, licencija ODbL (otvara se u novoj kartici)</span>
      </a>
    </span>
  )
}
