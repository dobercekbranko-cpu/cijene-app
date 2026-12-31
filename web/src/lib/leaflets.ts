import type { Leaflet } from '../api'
import { formatDateShort } from './format'

/** Today's date here, as the API writes dates. */
export function today(now = new Date()): string {
  return now.toLocaleDateString('sv-SE', { timeZone: 'Europe/Zagreb' })
}

const MONTHS = ['siječanj', 'veljaču', 'ožujak', 'travanj', 'svibanj', 'lipanj', 'srpanj', 'kolovoz', 'rujan', 'listopad', 'studeni', 'prosinac']

/** "28. 12. do 4. 1.", or "za prosinac" when the chain names only the month. */
export function leafletDates(l: Pick<Leaflet, 'valid_from' | 'valid_to'>): string {
  if (!l.valid_from) return `Za ${MONTHS[Number(l.valid_to.slice(5, 7)) - 1]}`
  if (l.valid_from === l.valid_to) return `Samo ${formatDateShort(l.valid_to)}`
  return `${formatDateShort(l.valid_from)} do ${formatDateShort(l.valid_to)}`
}
