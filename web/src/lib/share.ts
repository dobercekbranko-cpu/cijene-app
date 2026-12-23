import { MAX_BASKET_ITEMS, normalizeListItem, type ListItem } from './basket'

// A shared basket travels inside the link itself (after "#/popis/"), so nothing is stored on a
// server. Each item is [key, quantity, 1 if "any similar", name, similar group].
type Packed = [string, number, 0 | 1, string, string | null]
const KEY = /^(p|item):\d{1,10}$|^ean:\d{4,14}$/
const GROUP = /^g:\d{1,10}$/

export function encodeList(items: ListItem[]): string {
  const packed: Packed[] = items.map((i) => [i.key, i.qty, i.match === 'similar' ? 1 : 0, i.name.slice(0, 80), i.group])
  const bytes = new TextEncoder().encode(JSON.stringify(packed))
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** The items in a shared link, or null when the link is damaged. Anything odd in it is dropped. */
export function decodeList(text: string, now = new Date()): ListItem[] | null {
  try {
    const bin = atob(text.replace(/-/g, '+').replace(/_/g, '/'))
    const raw: unknown = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))))
    if (!Array.isArray(raw)) return null
    const items = new Map<string, ListItem>()
    for (const r of raw.slice(0, MAX_BASKET_ITEMS)) {
      if (!Array.isArray(r) || typeof r[0] !== 'string' || !KEY.test(r[0]) || typeof r[3] !== 'string' || !r[3].trim()) continue
      items.set(
        r[0],
        normalizeListItem({
          key: r[0],
          qty: typeof r[1] === 'number' ? r[1] : 1,
          match: r[2] === 1 ? 'similar' : 'exact',
          name: r[3].slice(0, 80),
          group: typeof r[4] === 'string' && GROUP.test(r[4]) ? r[4] : null,
          addedAt: now.toISOString(),
        }),
      )
    }
    return items.size ? [...items.values()] : null
  } catch {
    return null
  }
}

/**
 * The app's public address for links. In the browser that is where the app is open; inside the
 * Android app the address is only "localhost", so the build must give one (VITE_PUBLIC_URL).
 */
export function publicUrl(here: { origin: string; hostname: string; pathname: string }, configured?: string): string | null {
  const set = (configured ?? '').trim().replace(/\/+$/, '')
  if (set) return set + '/'
  if (here.hostname === 'localhost' || !here.origin.startsWith('http')) return null
  return here.origin + here.pathname
}
