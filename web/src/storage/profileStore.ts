// Everything a person keeps on this device, organised as "profiles".
//
// Today there is exactly one profile: the anonymous device profile.
// Later, with optional Google sign-in:
//   - "link": set linkedAccount on the anonymous profile and upload its lists;
//   - "keep separate": create a second profile with kind 'account' and switch
//     activeProfileId to it. The anonymous profile stays untouched, so after
//     signing out we switch back and the person sees their old data again.
// Lists and settings are always stored per profile, so neither path needs a rewrite.

import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import { MAX_BASKET_ITEMS, normalizeListItem, type ListItem } from '../lib/basket'
import { clampRadius, RADIUS_DEFAULT_KM } from '../lib/geo'

export interface PlaceSetting {
  lat: number
  lon: number
  /** What we show: "Zagreb", "Moja lokacija", "Točka na karti" */
  label: string
  source: 'default' | 'gps' | 'town' | 'map'
}

export interface Profile {
  id: string
  kind: 'anonymous' | 'account'
  createdAt: string
  /** Filled in only when an anonymous profile is linked to an account (later). */
  linkedAccount: { provider: 'google'; accountId: string; email: string; linkedAt: string } | null
}

export interface ProfileSettings {
  profileId: string
  place: PlaceSetting
  radiusKm: number
  /** When the person last closed the "data lives only on this device" note. */
  localDataNoticeSeenAt: string | null
  /** Euros an hour of the person's time is worth, for "two stores"; missing or 0 = not counted. */
  timeValue?: number
  /** The least saving, in percent, for which a second store is suggested. */
  splitPercent?: number
  /** How the person goes shopping; by car unless they say otherwise. */
  travelMode?: 'car' | 'bike' | 'foot'
  /** What to compare: every nearby shop, only the person's chains, or only their shops. */
  compare?: 'all' | 'chains' | 'stores'
  myChains?: string[]
  myStores?: MyStore[]
  theme?: Theme
  /** Products whose price the person follows, newest first. */
  followed?: Followed[]
  /** Where and when the person last saw the followed prices (useNear().id, time). */
  seenFor?: string
  seenAt?: string
  /** The device checks the followed prices by itself and tells when one gets cheaper. */
  alerts?: boolean
  /** Last searches, newest first. */
  recent?: string[]
  cards?: LoyaltyCard[]
  spending?: Purchase[]
  /** Euros a month. */
  budget?: number
  /** Dishes of the week. */
  plan?: PlanSetting
}

export interface PlanSetting {
  /** How many people eat. */
  portions: number
  /** Recipe ids, Monday first; null = nothing planned. */
  days: (string | null)[]
}

export type Theme = 'auto' | 'light' | 'dark'

export interface MyStore {
  id: number
  chain: string
  chain_name: string
  address: string
  city: string
}

export interface Followed {
  key: string
  name: string
  size: string | null
  /** The best nearby price on the day it was added. */
  price: number | null
  addedAt: string
  /** The best nearby price the person last saw. */
  seen?: number
  /** Tell only when the price comes down to this. */
  target?: number
}

export interface LoyaltyCard {
  id: string
  name: string
  code: string
}

export interface Purchase {
  id: string
  /** YYYY-MM-DD */
  date: string
  amount: number
  where: string
}

export interface ShoppingList {
  id: string
  profileId: string
  name: string
  items: ListItem[]
  updatedAt: string
  /** Missing on lists made before there could be several. */
  createdAt?: string
}

interface CijeneDB extends DBSchema {
  meta: { key: string; value: { key: string; value: string } }
  profiles: { key: string; value: Profile }
  settings: { key: string; value: ProfileSettings }
  lists: { key: string; value: ShoppingList; indexes: { byProfile: string } }
}

export const DB_NAME = 'cijene'
// Version history:
//   1 (26 Nov 2026): first release.
//   2 (27 Nov 2026): list items gain `match` ('exact' | 'similar') and `group`; old items become 'exact'.
export const DB_VERSION = 2

export const DEFAULT_PLACE: PlaceSetting = { lat: 45.8131, lon: 15.9775, label: 'Zagreb, centar', source: 'default' }

export function newId(prefix: string): string {
  const rnd = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : Math.random().toString(36).slice(2)
  return `${prefix}_${rnd}`
}

export function newList(profileId: string, name: string, now = new Date()): ShoppingList {
  return { id: newId('list'), profileId, name, items: [], updatedAt: now.toISOString(), createdAt: now.toISOString() }
}

export interface DeviceData {
  profile: Profile
  settings: ProfileSettings
  /** The list that is open. */
  list: ShoppingList
  /** All the person's lists, the open one included, oldest first. */
  lists: ShoppingList[]
}

export class ProfileStore {
  private dbp: Promise<IDBPDatabase<CijeneDB>>

  constructor(name = DB_NAME) {
    this.dbp = openDB<CijeneDB>(name, DB_VERSION, {
      async upgrade(db, oldVersion, _newVersion, tx) {
        if (oldVersion < 1) {
          db.createObjectStore('meta', { keyPath: 'key' })
          db.createObjectStore('profiles', { keyPath: 'id' })
          db.createObjectStore('settings', { keyPath: 'profileId' })
          const lists = db.createObjectStore('lists', { keyPath: 'id' })
          lists.createIndex('byProfile', 'profileId')
        }
        if (oldVersion >= 1 && oldVersion < 2) {
          // Keep every saved list; add the new fields to each item.
          let cursor = await tx.objectStore('lists').openCursor()
          while (cursor) {
            const list = cursor.value
            await cursor.update({ ...list, items: (list.items ?? []).map((i) => normalizeListItem(i)) })
            cursor = await cursor.continue()
          }
        }
      },
    })
  }

  /** Load the active profile with its settings and main list; create the anonymous one on first use. */
  async loadActive(now = new Date()): Promise<DeviceData> {
    const db = await this.dbp
    const tx = db.transaction(['meta', 'profiles', 'settings', 'lists'], 'readwrite')
    const meta = tx.objectStore('meta')
    let activeId = (await meta.get('activeProfileId'))?.value
    let profile = activeId ? await tx.objectStore('profiles').get(activeId) : undefined
    if (!profile) {
      profile = { id: newId('anon'), kind: 'anonymous', createdAt: now.toISOString(), linkedAccount: null }
      activeId = profile.id
      await tx.objectStore('profiles').put(profile)
      await meta.put({ key: 'activeProfileId', value: activeId })
    }
    let settings = await tx.objectStore('settings').get(profile.id)
    if (!settings) {
      settings = { profileId: profile.id, place: DEFAULT_PLACE, radiusKm: RADIUS_DEFAULT_KM, localDataNoticeSeenAt: null }
      await tx.objectStore('settings').put(settings)
    }
    const lists = (await tx.objectStore('lists').index('byProfile').getAll(profile.id))
      .map((l) => ({ ...l, items: l.items.map((i) => normalizeListItem(i)) }))
      .sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? ''))
    if (!lists.length) {
      const list = newList(profile.id, 'Moja košarica', now)
      lists.push(list)
      await tx.objectStore('lists').put(list)
    }
    const openId = (await meta.get('openList:' + profile.id))?.value
    await tx.done
    return { profile, settings, lists, list: lists.find((l) => l.id === openId) ?? lists[0] }
  }

  async openList(profileId: string, listId: string): Promise<void> {
    const db = await this.dbp
    await db.put('meta', { key: 'openList:' + profileId, value: listId })
  }

  async deleteList(listId: string): Promise<void> {
    const db = await this.dbp
    await db.delete('lists', listId)
  }

  async saveSettings(settings: ProfileSettings): Promise<void> {
    const db = await this.dbp
    await db.put('settings', settings)
  }

  async saveList(list: ShoppingList): Promise<void> {
    const db = await this.dbp
    await db.put('lists', list)
  }

  async listProfiles(): Promise<Profile[]> {
    const db = await this.dbp
    return db.getAll('profiles')
  }

  /** Delete one profile and everything stored for it. Used by "Obriši podatke s ovog uređaja". */
  async deleteProfile(profileId: string): Promise<void> {
    const db = await this.dbp
    const tx = db.transaction(['meta', 'profiles', 'settings', 'lists'], 'readwrite')
    const lists = await tx.objectStore('lists').index('byProfile').getAllKeys(profileId)
    for (const k of lists) await tx.objectStore('lists').delete(k)
    await tx.objectStore('settings').delete(profileId)
    await tx.objectStore('profiles').delete(profileId)
    const active = await tx.objectStore('meta').get('activeProfileId')
    if (active?.value === profileId) await tx.objectStore('meta').delete('activeProfileId')
    await tx.objectStore('meta').delete('openList:' + profileId)
    await tx.done
  }

  /** Put a saved copy in place of everything this profile has: all of it, or nothing if it fails. */
  async restore(profileId: string, backup: Backup, now = new Date()): Promise<void> {
    const db = await this.dbp
    const tx = db.transaction(['meta', 'settings', 'lists'], 'readwrite')
    const lists = tx.objectStore('lists')
    for (const k of await lists.index('byProfile').getAllKeys(profileId)) await lists.delete(k)
    const made = backup.lists.map((l, i): ShoppingList => ({ ...l, id: newId('list'), profileId, createdAt: l.createdAt ?? new Date(now.getTime() + i).toISOString() }))
    for (const l of made) await lists.put(l)
    await tx.objectStore('settings').put({ ...backup.settings, profileId })
    await tx.objectStore('meta').put({ key: 'openList:' + profileId, value: made[backup.open].id })
    await tx.done
  }

  async close(): Promise<void> {
    ;(await this.dbp).close()
  }
}

// ---------------------------------------------------------------------------
// A copy of the person's data in a file of their own
// ---------------------------------------------------------------------------

type Saved<T> = Omit<T, 'profileId'>
export interface Backup {
  app: 'cijene'
  version: 1
  savedAt: string
  settings: Saved<ProfileSettings>
  lists: Omit<ShoppingList, 'id' | 'profileId'>[]
  /** Which of the lists was open. */
  open: number
}

/** Bigger than any real copy; a wrong file is refused before it is read. */
export const BACKUP_MAX_CHARS = 3_000_000

export function makeBackup(d: DeviceData, now = new Date()): string {
  const { profileId: _p, ...settings } = d.settings
  const lists = d.lists.map(({ id: _i, profileId: _q, ...l }) => l)
  const backup: Backup = { app: 'cijene', version: 1, savedAt: now.toISOString(), settings, lists, open: Math.max(0, d.lists.findIndex((l) => l.id === d.list.id)) }
  return JSON.stringify(backup)
}

type Raw = Record<string, unknown>
const isObj = (x: unknown): x is Raw => typeof x === 'object' && x !== null && !Array.isArray(x)
const isText = (x: unknown): x is string => typeof x === 'string' && x.length > 0 && x.length <= 300
const isNum = (x: unknown, min: number, max: number): x is number => typeof x === 'number' && x >= min && x <= max
const isDay = (x: unknown): x is string => typeof x === 'string' && /^\d{4}-\d\d-\d\d/.test(x) && !Number.isNaN(Date.parse(x))
const textOrNull = (x: unknown) => x == null || isText(x)
const rows = (x: unknown, ok: (r: Raw) => boolean, max: number) => (Array.isArray(x) ? x.filter((r): r is Raw => isObj(r) && ok(r)).slice(0, max) : [])

/**
 * Reads a saved copy. Throws an Error with a message for the person when it is not one.
 * A single damaged entry is left out; fields this version does not know are kept.
 */
export function readBackup(text: string): Backup {
  const wrong = new Error('Ovo nije kopija podataka iz aplikacije Cijene ili nije potpuna.')
  if (text.length > BACKUP_MAX_CHARS) throw wrong
  let b: unknown
  try {
    b = JSON.parse(text.replace(/^\uFEFF/, '').trim())
  } catch {
    throw wrong
  }
  if (!isObj(b) || b.app !== 'cijene' || !isDay(b.savedAt) || !isObj(b.settings) || !Array.isArray(b.lists)) throw wrong
  if (b.version !== 1) throw new Error('Kopija je spremljena u novijoj verziji aplikacije. Najprije osvježite aplikaciju.')

  const s = b.settings
  const { profileId: _p, ...rest } = s
  const place = isObj(s.place) && isNum(s.place.lat, -90, 90) && isNum(s.place.lon, -180, 180) && isText(s.place.label) ? (s.place as unknown as PlaceSetting) : DEFAULT_PLACE
  const settings = {
    ...rest,
    place,
    radiusKm: clampRadius(isNum(s.radiusKm, 0, 1000) ? s.radiusKm : RADIUS_DEFAULT_KM),
    localDataNoticeSeenAt: isDay(s.localDataNoticeSeenAt) ? s.localDataNoticeSeenAt : null,
    timeValue: isNum(s.timeValue, 0, 10_000) ? s.timeValue : undefined,
    travelMode: s.travelMode === 'car' || s.travelMode === 'bike' || s.travelMode === 'foot' ? s.travelMode : undefined,
    splitPercent: isNum(s.splitPercent, 0, 100) ? s.splitPercent : undefined,
    budget: isNum(s.budget, 0, 1_000_000) ? s.budget : undefined,
    theme: s.theme === 'light' || s.theme === 'dark' ? s.theme : 'auto',
    compare: s.compare === 'chains' || s.compare === 'stores' ? s.compare : 'all',
    myChains: Array.isArray(s.myChains) ? s.myChains.filter(isText).slice(0, 100) : [],
    recent: Array.isArray(s.recent) ? s.recent.filter(isText).slice(0, 20) : [],
    myStores: rows(s.myStores, (r) => Number.isInteger(r.id) && isText(r.chain) && isText(r.chain_name) && typeof r.address === 'string' && typeof r.city === 'string', 50),
    followed: rows(s.followed, (r) => isText(r.key) && isText(r.name) && textOrNull(r.size) && (r.price === null || isNum(r.price, 0, 1_000_000)) && isDay(r.addedAt) && (r.seen === undefined || isNum(r.seen, 0, 1_000_000)) && (r.target === undefined || isNum(r.target, 0, 1_000_000)), 60),
    alerts: undefined, // permission is given on each device anew
    cards: rows(s.cards, (r) => isText(r.id) && isText(r.name) && isText(r.code), 200),
    spending: rows(s.spending, (r) => isText(r.id) && isDay(r.date) && isNum(r.amount, 0, 1_000_000) && typeof r.where === 'string', 20_000),
  } as unknown as Saved<ProfileSettings>

  const lists = rows(b.lists, (l) => isText(l.name) && Array.isArray(l.items), 200).map((l) => {
    const items = rows(l.items, (i) => isText(i.key) && (i.name === undefined || isText(i.name)) && textOrNull(i.size) && (i.addedAt === undefined || isDay(i.addedAt)), MAX_BASKET_ITEMS)
    return {
      ...l,
      name: l.name as string,
      items: items.map((i) => ({ ...i, ...normalizeListItem(i as Partial<ListItem> & { key: string }) })),
      updatedAt: isDay(l.updatedAt) ? l.updatedAt : (b.savedAt as string),
      createdAt: isDay(l.createdAt) ? l.createdAt : undefined,
    }
  })
  if (!lists.length) throw wrong
  return { app: 'cijene', version: 1, savedAt: b.savedAt, settings, lists, open: Number.isInteger(b.open) && lists[b.open as number] ? (b.open as number) : 0 }
}
