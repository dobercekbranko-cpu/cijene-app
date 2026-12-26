import type { ProfileSettings } from '../storage/profileStore'
import { isNative } from './native'

// "Tell me when it gets cheaper", without an account: the device itself asks for the prices of the
// followed products a few times a day. In the Android app a small job of the phone does it
// (android-java/), in Chrome with the app on the home screen the service worker (public/price-alerts.js).
// Other browsers cannot wake up by themselves; there the first screen shows what got cheaper.

export interface AlertPlan {
  /** The question to ask, a whole address. */
  url: string
  /** Changes when the place, the radius or the choice of shops does. */
  place: string
  items: { key: string; name: string; target: number | null; seen: number | null }[]
  /** When the person last saw these prices in the app. */
  seenAt: string
}

export type AlertState = 'on' | 'denied' | 'install' | 'failed'
export type AlertWay = 'app' | 'browser' | 'none'

const BOX = 'cijene-javljanje'
const PLAN = '/javljanje/plan'
const TAG = 'cijene-pojeftinjenja'
const EVERY_MS = 8 * 3600 * 1000

interface PriceAlertsPlugin {
  turnOn(plan: AlertPlan): Promise<{ state: AlertState }>
  save(plan: AlertPlan): Promise<void>
  turnOff(): Promise<void>
  allowed(): Promise<{ allowed: boolean }>
  addListener(event: 'open', fn: (e: { route: string }) => void): Promise<unknown>
}
let plugin: Promise<{ it: PriceAlertsPlugin }> | null = null
/** In a wrapper: a plugin answers to every name, "then" too, so a promise must not return it bare. */
const native = () => (plugin ??= import('@capacitor/core').then(({ registerPlugin }) => ({ it: registerPlugin<PriceAlertsPlugin>('PriceAlerts') })))

interface PeriodicSync {
  register(tag: string, o: { minInterval: number }): Promise<void>
  unregister(tag: string): Promise<void>
}
const syncOf = (r: ServiceWorkerRegistration) => (r as unknown as { periodicSync?: PeriodicSync }).periodicSync

export function alertWay(): AlertWay {
  if (isNative) return 'app'
  const can = typeof Notification !== 'undefined' && typeof caches !== 'undefined' && 'serviceWorker' in navigator
  return can && typeof ServiceWorkerRegistration !== 'undefined' && 'periodicSync' in ServiceWorkerRegistration.prototype ? 'browser' : 'none'
}

export function planOf(s: ProfileSettings, place: string, url: string): AlertPlan {
  const same = s.seenFor === place
  return {
    url,
    place,
    items: (s.followed ?? []).map((f) => ({ key: f.key, name: f.name, target: f.target ?? null, seen: same ? (f.seen ?? null) : null })),
    seenAt: s.seenAt ?? '',
  }
}

/** Asks for permission and starts. Call it only from a press of the person. */
export async function turnOnAlerts(plan: AlertPlan): Promise<AlertState> {
  try {
    if (isNative) return (await (await native()).it.turnOn(plan)).state
    if ((await Notification.requestPermission()) !== 'granted') return 'denied'
    const r = await navigator.serviceWorker.getRegistration()
    const sync = r && syncOf(r)
    if (!sync) return 'failed'
    // The browser grants this by itself, and only to an app on the home screen.
    const grant = await navigator.permissions.query({ name: 'periodic-background-sync' as PermissionName }).catch(() => null)
    if (grant && grant.state !== 'granted') return 'install'
    await writePlan(plan)
    await sync.register(TAG, { minInterval: EVERY_MS })
    return 'on'
  } catch {
    return 'failed'
  }
}

/** The person followed something else, moved, or saw the newest prices. */
export async function saveAlerts(plan: AlertPlan): Promise<void> {
  if (isNative) await (await native()).it.save(plan)
  else if (alertWay() === 'browser') await writePlan(plan)
}

export async function stopAlerts(): Promise<void> {
  if (isNative) return (await native()).it.turnOff()
  if (alertWay() !== 'browser') return
  await caches.delete(BOX)
  const r = await navigator.serviceWorker.getRegistration()
  if (r) await syncOf(r)?.unregister(TAG)
}

/** Can still be switched off in the phone's or browser's settings. */
export async function alertsAllowed(): Promise<boolean> {
  if (isNative) return (await (await native()).it.allowed()).allowed
  return alertWay() === 'browser' && Notification.permission === 'granted'
}

/** A tap on the phone's notification opens the followed products. */
export async function listenForAlertTap(open: (route: string) => void) {
  if (isNative) await (await native()).it.addListener('open', (e) => e.route.startsWith('/') && open(e.route))
}

/** What the person saw in the app after the last check wins; otherwise the check's own prices stay. */
export function mergedPlan(plan: AlertPlan, old: (AlertPlan & { checkedAt?: string }) | null): AlertPlan & { checkedAt?: string } {
  if (!old || old.place !== plan.place || plan.seenAt > (old.checkedAt ?? '')) return { ...plan, checkedAt: old?.place === plan.place ? old.checkedAt : undefined }
  const seen = new Map(old.items.map((i) => [i.key, i.seen]))
  return { ...plan, checkedAt: old.checkedAt, items: plan.items.map((i) => ({ ...i, seen: seen.get(i.key) ?? i.seen })) }
}

async function writePlan(plan: AlertPlan) {
  const box = await caches.open(BOX)
  const old = await box
    .match(PLAN)
    .then((r) => r?.json())
    .catch(() => null)
  await box.put(PLAN, new Response(JSON.stringify(mergedPlan(plan, old ?? null)), { headers: { 'Content-Type': 'application/json' } }))
}
