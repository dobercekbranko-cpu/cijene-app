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
import { normalizeListItem, type ListItem } from '../lib/basket'
import { RADIUS_DEFAULT_KM } from '../lib/geo'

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
  /** What to compare: every nearby shop, only the person's chains, or only their shops. */
  compare?: 'all' | 'chains' | 'stores'
  myChains?: string[]
  myStores?: MyStore[]
  theme?: Theme
  /** Products whose price the person follows, newest first. */
  followed?: Followed[]
  /** Last searches, newest first. */
  recent?: string[]
  cards?: LoyaltyCard[]
  spending?: Purchase[]
  /** Euros a month. */
  budget?: number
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

  async close(): Promise<void> {
    ;(await this.dbp).close()
  }
}
