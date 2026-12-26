import { useSyncExternalStore } from 'react'

// Every answer with prices is also kept on the device. Without a connection (or when the server
// does not answer) the person sees that copy, and the app says so and from which day the prices are.
// This works the same in the browser and in the Android app, which has no service worker.

const KEEP_MS = 14 * 24 * 3600 * 1000
const WAIT_MS = 6000
/** Baskets and searches have places of their own, so that many searches never push a basket out. */
const BOXES = [
  { name: 'cijene-kosarica', of: /\/basket\?/, max: 10 },
  { name: 'cijene-pretrage', of: /\/(search|places)\?/, max: 20 },
  { name: 'cijene-odgovori', of: /./, max: 60 },
]
const boxOf = (key: string) => BOXES.find((b) => b.of.test(key))!

interface Copy {
  savedAt: string
  /** YYYY-MM-DD: the newest price list in the answer. */
  pricesOf: string
  value: unknown
}

/** Copies on the screen now, and the day of their prices. */
const shown = new Map<symbol, string>()
let oldest: string | null = null
const listeners = new Set<() => void>()
function tell() {
  const next = [...shown.values()].sort()[0] ?? null
  if (next === oldest) return
  oldest = next
  listeners.forEach((l) => l())
}

/** A question as an address: a basket is asked by POST, so what was asked goes into the address. */
export function questionKey(url: string, body?: unknown): string | null {
  if (typeof caches === 'undefined') return null
  const full = new URL(url, globalThis.location?.href).href
  return typeof body === 'string' ? `${full}?upit=${encodeURIComponent(body)}` : full
}

async function keep(key: string, value: unknown): Promise<void> {
  try {
    const box = boxOf(key)
    const cache = await caches.open(box.name)
    const savedAt = new Date().toISOString()
    const days = [...JSON.stringify(value).matchAll(/"(?:latest_)?price_date":"(\d{4}-\d\d-\d\d)"/g)].map((m) => m[1]).sort()
    const copy: Copy = { savedAt, pricesOf: days.at(-1) ?? savedAt.slice(0, 10), value }
    await cache.delete(key) // so that the newest is always last
    await cache.put(key, new Response(JSON.stringify(copy), { headers: { 'Content-Type': 'application/json' } }))
    const all = await cache.keys()
    await Promise.all(all.slice(0, Math.max(0, all.length - box.max)).map((k) => cache.delete(k)))
  } catch {
    /* no room on the device: the app works on without a copy */
  }
}

async function copyOf(key: string): Promise<Copy | null> {
  try {
    const found = await (await caches.open(boxOf(key).name)).match(key)
    const copy = found ? ((await found.json()) as Copy) : null
    return copy && Date.now() - Date.parse(copy.savedAt) < KEEP_MS ? copy : null
  } catch {
    return null
  }
}

/**
 * The server's answer, or the copy on the device when the server cannot be reached or takes too long.
 * unreachable tells a lost connection from an answer such as "no such product".
 */
export async function orCopy<T>(key: string, ask: Promise<T>, unreachable: (e: unknown) => boolean, signal?: AbortSignal | null, waitMs = WAIT_MS): Promise<T> {
  const live = ask.then((value) => {
    void keep(key, value)
    return { value }
  })
  live.catch(() => {}) // may fail after the copy is already on the screen
  const useCopy = async () => {
    const copy = await copyOf(key)
    if (!copy) return null
    if (signal && !signal.aborted) {
      // Counts for as long as the screen that asked is open.
      const id = Symbol()
      shown.set(id, copy.pricesOf)
      signal.addEventListener('abort', () => shown.delete(id) && tell(), { once: true })
      tell()
    }
    return copy as { value: T }
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<null>((r) => (timer = setTimeout(() => r(null), waitMs)))
  try {
    return ((await Promise.race([live, late])) ?? (await useCopy()) ?? (await live)).value
  } catch (e) {
    const copy = !signal?.aborted && unreachable(e) ? await useCopy() : null
    if (copy) return copy.value
    throw e
  } finally {
    clearTimeout(timer)
  }
}

/** Part of "delete my data": saved answers tell what the person looked for. */
export async function deleteCopies(): Promise<void> {
  if (typeof caches === 'undefined') return
  for (const b of BOXES) await caches.delete(b.name).catch(() => false)
}

const subscribe = (l: () => void) => {
  listeners.add(l)
  window.addEventListener('online', l)
  window.addEventListener('offline', l)
  return () => {
    listeners.delete(l)
    window.removeEventListener('online', l)
    window.removeEventListener('offline', l)
  }
}

/** copies: the day of the oldest saved prices on the screen, or null when all came from the server. */
export function useOffline(): { online: boolean; copies: string | null } {
  const online = useSyncExternalStore(subscribe, () => navigator.onLine !== false)
  const copies = useSyncExternalStore(subscribe, () => oldest)
  return { online, copies }
}
