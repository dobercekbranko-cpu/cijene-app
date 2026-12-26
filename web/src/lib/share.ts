import { freeKey, isFree, MAX_BASKET_ITEMS, MAX_FREE_ITEMS, normalizeListItem, tidyText, withinLimits, type ListItem } from './basket'
import { sizeNote } from './format'

// A shared basket travels inside the link itself (after "#/popis/"), so nothing is stored on a
// server. Each item is [key, quantity, 1 if "any similar", name, similar group]. After the products
// come items in own words, with the key "tekst", and the list's name, with the key "ime". Versions
// of the app that do not know those two skip them.
type Packed = [string, number, 0 | 1, string, string | null]
const KEY = /^(p|item):\d{1,10}$|^ean:\d{4,14}$/
const GROUP = /^g:\d{1,10}$/
/** Longer links are cut by some messaging apps. */
const MAX_LINK = 6000

export function encodeList(items: ListItem[], listName = '', nameLength = 80): string {
  const packed: Packed[] = [
    ...items.filter((i) => !isFree(i)).map((i): Packed => [i.key, i.qty, i.match === 'similar' ? 1 : 0, i.name.slice(0, nameLength), i.group]),
    ...items.filter(isFree).map((i): Packed => ['tekst', i.qty, 0, i.name, null]),
  ]
  if (listName) packed.push(['ime', 1, 0, listName.slice(0, 40), null])
  const bytes = new TextEncoder().encode(JSON.stringify(packed))
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export interface SharedList {
  /** Null in links made before lists had names. */
  name: string | null
  items: ListItem[]
}

/** What a shared link holds, or null when the link is damaged. Anything odd in it is dropped. */
export function decodeShared(text: string, now = new Date()): SharedList | null {
  try {
    const bin = atob(text.replace(/-/g, '+').replace(/_/g, '/'))
    const raw: unknown = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))))
    if (!Array.isArray(raw)) return null
    const items = new Map<string, ListItem>()
    let name: string | null = null
    for (const r of raw.slice(0, MAX_BASKET_ITEMS + MAX_FREE_ITEMS + 1)) {
      if (!Array.isArray(r) || typeof r[0] !== 'string' || typeof r[3] !== 'string' || !r[3].trim()) continue
      const words = tidyText(r[3])
      if (r[0] === 'ime') {
        name = words.slice(0, 40)
        continue
      }
      const free = r[0] === 'tekst'
      if (!free && !KEY.test(r[0])) continue
      const key = free ? freeKey(words) : r[0]
      items.set(
        key,
        normalizeListItem({
          key,
          qty: typeof r[1] === 'number' ? r[1] : 1,
          match: r[2] === 1 ? 'similar' : 'exact',
          name: free ? words : r[3].slice(0, 80),
          group: !free && typeof r[4] === 'string' && GROUP.test(r[4]) ? r[4] : null,
          addedAt: now.toISOString(),
        }),
      )
    }
    return items.size ? { name, items: withinLimits([...items.values()]) } : null
  } catch {
    return null
  }
}

/** Only the items of a shared link. */
export function decodeList(text: string, now = new Date()): ListItem[] | null {
  return decodeShared(text, now)?.items ?? null
}

/** The link for a list, with shorter product names when it would be too long; null when even that is. */
export function shareLink(base: string, items: ListItem[], listName: string): string | null {
  for (const length of [80, 48]) {
    const url = `${base}#/popis/${encodeList(items, listName, length)}`
    if (url.length <= MAX_LINK) return url
  }
  return null
}

/** The list as a plain message. Pasted back into the app it becomes a list again. */
export function listAsText(items: ListItem[], listName: string): string {
  const row = (i: ListItem) => `- ${i.qty > 1 ? `${i.qty} x ` : ''}${i.name}${sizeNote(i.name, i.size)}${i.match === 'similar' ? ' ili sličan' : ''}`
  return [`${listName.replace(/:+$/, '')}:`, ...items.map(row)].join('\n')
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
