import type { Store } from '../api/types'

/** Address of the way to a shop in Google Maps (opens the Maps app on a phone). A shop whose exact
 *  place we do not know is searched for by name and address instead. */
export function directionsUrl(s: Pick<Store, 'chain_name' | 'address' | 'city' | 'lat' | 'lon' | 'location_precision'>): string {
  const to = s.location_precision === 'address' ? `${s.lat},${s.lon}` : [s.chain_name, s.address, s.city].filter(Boolean).join(', ')
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(to)}`
}
