import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { api, type CijeneApi, type MatchMode, type MetaResponse, type ProductAtBest, type ProductKey } from '../api'
import { addFreeItems, addToList, parseItems, putBack, removeFromList, setMatch, setQty, withinLimits, MAX_FREE_ITEMS, type ListItem, type NewListItem } from '../lib/basket'
import { applyTheme } from '../lib/theme'
import { clampRadius } from '../lib/geo'
import { seenNow, byAsked } from '../lib/priceNews'
import { newId, newList, ProfileStore, type DeviceData, type PlaceSetting, type ProfileSettings, type ShoppingList } from '../storage/profileStore'

interface AppState {
  api: CijeneApi
  ready: boolean
  /** Set when IndexedDB is not available (private mode on some phones): nothing will be kept. */
  storageError: string | null
  data: DeviceData | null
  meta: MetaResponse | null
  setPlace(place: PlaceSetting): void
  setRadius(km: number): void
  setTimeValue(eurPerHour: number): void
  addItem(item: NewListItem): string | null
  /** Add lines in the person's own words, without a price. Returns what went wrong, or null. */
  addFree(text: string): string | null
  /** Put back what was removed since the list looked like this. */
  undoRemove(before: ListItem[]): void
  /** Remember which department products belong to. */
  setCategories(found: Map<ProductKey, string>): void
  setItemMatch(key: ProductKey, match: MatchMode): void
  setItemQty(key: ProductKey, qty: number): void
  removeItem(key: ProductKey): void
  clearList(): void
  replaceList(items: ListItem[]): void
  /** Tick an item off in the shop, or back. */
  setItemDone(key: ProductKey, done: boolean): void
  /** Untick everything. */
  resetDone(): void
  openList(id: string): void
  /** Makes an empty list and opens it. */
  createList(name: string): void
  renameList(name: string): void
  /** Deletes the open list; the last one is only emptied. */
  deleteOpenList(): void
  /** Followed products, own shops, cards, spending and the like. */
  setSettings(change: Partial<ProfileSettings> | ((s: ProfileSettings) => Partial<ProfileSettings>)): void
  /** Follow a product's price, or stop. */
  toggleFollow(p: { key: ProductKey; name: string; size: string | null; price: number | null }): void
  /** The person sees these prices of followed products now. */
  sawPrices(products: ProductAtBest[], place: string): void
  markNoticeSeen(): void
  deleteDeviceData(): Promise<void>
}

const Ctx = createContext<AppState | null>(null)

export function AppStateProvider({ children }: { children: ReactNode }) {
  const storeRef = useRef<ProfileStore | null>(null)
  const [data, setData] = useState<DeviceData | null>(null)
  const [storageError, setStorageError] = useState<string | null>(null)
  const [meta, setMeta] = useState<MetaResponse | null>(null)

  useEffect(() => {
    let alive = true
    try {
      storeRef.current = new ProfileStore()
      storeRef.current
        .loadActive()
        .then((d) => alive && setData(d))
        .catch(() => {
          if (!alive) return
          setStorageError('Ovaj preglednik ne dopušta spremanje podataka. Košarica će nestati kad zatvorite aplikaciju.')
          setData(memoryOnlyData())
        })
    } catch {
      setStorageError('Ovaj preglednik ne dopušta spremanje podataka. Košarica će nestati kad zatvorite aplikaciju.')
      setData(memoryOnlyData())
    }
    api.meta().then((m) => alive && setMeta(m)).catch(() => {})
    return () => {
      alive = false
    }
  }, [])

  const update = useCallback((fn: (d: DeviceData) => DeviceData, save: 'list' | 'settings') => {
    setData((prev) => {
      if (!prev) return prev
      const changed = fn(prev)
      const next = changed.list === prev.list ? changed : { ...changed, lists: changed.lists.map((l) => (l.id === changed.list.id ? changed.list : l)) }
      const store = storeRef.current
      if (store) {
        const p = save === 'list' ? store.saveList(next.list) : store.saveSettings(next.settings)
        p.catch(() => setStorageError('Spremanje na uređaj nije uspjelo. Promjene možda neće ostati.'))
      }
      return next
    })
  }, [])

  const theme = data?.settings.theme ?? 'auto'
  useEffect(() => (data ? applyTheme(theme) : undefined), [theme, data != null]) // eslint-disable-line react-hooks/exhaustive-deps

  const value = useMemo<AppState>(
    () => ({
      api,
      ready: data != null,
      storageError,
      data,
      meta,
      setPlace: (place) => update((d) => ({ ...d, settings: { ...d.settings, place } }), 'settings'),
      setRadius: (km) => update((d) => ({ ...d, settings: { ...d.settings, radiusKm: clampRadius(km) } }), 'settings'),
      setTimeValue: (timeValue) => update((d) => ({ ...d, settings: { ...d.settings, timeValue } }), 'settings'),
      addItem: (item) => {
        try {
          addToList(data?.list.items ?? [], item)
        } catch (e) {
          return (e as Error).message
        }
        update((d) => {
          try {
            return { ...d, list: { ...d.list, items: addToList(d.list.items, item), updatedAt: new Date().toISOString() } }
          } catch {
            return d
          }
        }, 'list')
        return null
      },
      addFree: (text) => {
        const parsed = parseItems(text)
        if (!parsed.length) return 'Upišite što želite dodati.'
        const { left } = addFreeItems(data?.list.items ?? [], parsed)
        update((d) => ({ ...d, list: { ...d.list, items: addFreeItems(d.list.items, parsed).items, updatedAt: new Date().toISOString() } }), 'list')
        return left ? `Na popis stane najviše ${MAX_FREE_ITEMS} dopisanih stavki, pa ih ${left} nismo dodali.` : null
      },
      undoRemove: (before) =>
        update((d) => ({ ...d, list: { ...d.list, items: putBack(d.list.items, before), updatedAt: new Date().toISOString() } }), 'list'),
      setCategories: (found) =>
        update((d) => ({ ...d, list: { ...d.list, items: d.list.items.map((i) => (found.has(i.key) ? { ...i, category: found.get(i.key) } : i)) } }), 'list'),
      setItemMatch: (key, match) =>
        update((d) => ({ ...d, list: { ...d.list, items: setMatch(d.list.items, key, match), updatedAt: new Date().toISOString() } }), 'list'),
      setItemQty: (key, qty) =>
        update((d) => ({ ...d, list: { ...d.list, items: setQty(d.list.items, key, qty), updatedAt: new Date().toISOString() } }), 'list'),
      removeItem: (key) =>
        update((d) => ({ ...d, list: { ...d.list, items: removeFromList(d.list.items, key), updatedAt: new Date().toISOString() } }), 'list'),
      clearList: () => update((d) => ({ ...d, list: { ...d.list, items: [], updatedAt: new Date().toISOString() } }), 'list'),
      replaceList: (items) =>
        update((d) => ({ ...d, list: { ...d.list, items: withinLimits(items), updatedAt: new Date().toISOString() } }), 'list'),
      setItemDone: (key, done) =>
        update((d) => ({ ...d, list: { ...d.list, items: d.list.items.map((i) => (i.key === key ? { ...i, done } : i)) } }), 'list'),
      resetDone: () => update((d) => ({ ...d, list: { ...d.list, items: d.list.items.map((i) => ({ ...i, done: false })) } }), 'list'),
      openList: (id) => {
        const d = data
        if (!d || !d.lists.some((l) => l.id === id)) return
        storeRef.current?.openList(d.profile.id, id).catch(() => {})
        setData((prev) => (prev ? { ...prev, list: prev.lists.find((l) => l.id === id) ?? prev.list } : prev))
      },
      createList: (name) => {
        if (!data) return
        const list: ShoppingList = newList(data.profile.id, name.trim().slice(0, 40) || 'Novi popis')
        storeRef.current?.openList(data.profile.id, list.id).catch(() => {})
        update((d) => ({ ...d, list, lists: [...d.lists, list] }), 'list')
      },
      renameList: (name) => update((d) => ({ ...d, list: { ...d.list, name: name.trim().slice(0, 40) || d.list.name } }), 'list'),
      deleteOpenList: () => {
        if (!data) return
        const rest = data.lists.filter((l) => l.id !== data.list.id)
        if (!rest.length) {
          update((d) => ({ ...d, list: { ...d.list, items: [], updatedAt: new Date().toISOString() } }), 'list')
          return
        }
        storeRef.current?.deleteList(data.list.id).catch(() => {})
        storeRef.current?.openList(data.profile.id, rest[0].id).catch(() => {})
        setData((prev) => (prev ? { ...prev, lists: rest, list: rest[0] } : prev))
      },
      setSettings: (change) =>
        update((d) => ({ ...d, settings: { ...d.settings, ...(typeof change === 'function' ? change(d.settings) : change) } }), 'settings'),
      toggleFollow: (p) =>
        update((d) => {
          const now = d.settings.followed ?? []
          const followed = now.some((f) => f.key === p.key)
            ? now.filter((f) => f.key !== p.key)
            : [{ ...p, addedAt: new Date().toISOString(), ...(p.price == null ? {} : { seen: p.price }) }, ...now].slice(0, MAX_FOLLOWED)
          return { ...d, settings: { ...d.settings, followed } }
        }, 'settings'),
      sawPrices: (products, place) =>
        update((d) => ({ ...d, settings: { ...d.settings, followed: seenNow(d.settings.followed ?? [], byAsked(products)), seenFor: place, seenAt: new Date().toISOString() } }), 'settings'),
      markNoticeSeen: () =>
        update((d) => ({ ...d, settings: { ...d.settings, localDataNoticeSeenAt: new Date().toISOString() } }), 'settings'),
      deleteDeviceData: async () => {
        const store = storeRef.current
        if (!store || !data) return
        await store.deleteProfile(data.profile.id)
        setData(await store.loadActive())
      },
    }),
    [data, meta, storageError, update],
  )

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

/** As many as the API prices in one question. */
export const MAX_FOLLOWED = 60

function memoryOnlyData(): DeviceData {
  const now = new Date().toISOString()
  const list = newList(newId('memory'), 'Moja košarica')
  return {
    profile: { id: 'memory', kind: 'anonymous', createdAt: now, linkedAccount: null },
    settings: { profileId: 'memory', place: { lat: 45.8131, lon: 15.9775, label: 'Zagreb, centar', source: 'default' }, radiusKm: 3, localDataNoticeSeenAt: null },
    list,
    lists: [list],
  }
}

export function useApp(): AppState {
  const v = useContext(Ctx)
  if (!v) throw new Error('useApp outside AppStateProvider')
  return v
}

/** The place, radius and choice of shops every search uses. id changes when any of them does. */
export function useNear() {
  const { data } = useApp()
  const s = data?.settings
  if (!s) return null
  const chains = s.compare === 'chains' && s.myChains?.length ? s.myChains : undefined
  const stores = s.compare === 'stores' && s.myStores?.length ? s.myStores.map((x) => x.id) : undefined
  return {
    lat: s.place.lat,
    lon: s.place.lon,
    radius_km: s.radiusKm,
    label: s.place.label,
    source: s.place.source,
    chains,
    stores,
    id: [s.place.lat, s.place.lon, s.radiusKm, chains?.join(), stores?.join()].join('|'),
  }
}
