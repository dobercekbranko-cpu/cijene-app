import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { api, type CijeneApi, type MatchMode, type MetaResponse, type ProductKey } from '../api'
import { addToList, removeFromList, setMatch, setQty, MAX_BASKET_ITEMS, type ListItem, type NewListItem } from '../lib/basket'
import { clampRadius } from '../lib/geo'
import { ProfileStore, type DeviceData, type PlaceSetting } from '../storage/profileStore'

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
  setItemMatch(key: ProductKey, match: MatchMode): void
  setItemQty(key: ProductKey, qty: number): void
  removeItem(key: ProductKey): void
  clearList(): void
  replaceList(items: ListItem[]): void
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
      const next = fn(prev)
      const store = storeRef.current
      if (store) {
        const p = save === 'list' ? store.saveList(next.list) : store.saveSettings(next.settings)
        p.catch(() => setStorageError('Spremanje na uređaj nije uspjelo. Promjene možda neće ostati.'))
      }
      return next
    })
  }, [])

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
        const items = data?.list.items ?? []
        if (!items.some((i) => i.key === item.key) && items.length >= MAX_BASKET_ITEMS) {
          return `Košarica može imati najviše ${MAX_BASKET_ITEMS} artikala.`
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
      setItemMatch: (key, match) =>
        update((d) => ({ ...d, list: { ...d.list, items: setMatch(d.list.items, key, match), updatedAt: new Date().toISOString() } }), 'list'),
      setItemQty: (key, qty) =>
        update((d) => ({ ...d, list: { ...d.list, items: setQty(d.list.items, key, qty), updatedAt: new Date().toISOString() } }), 'list'),
      removeItem: (key) =>
        update((d) => ({ ...d, list: { ...d.list, items: removeFromList(d.list.items, key), updatedAt: new Date().toISOString() } }), 'list'),
      clearList: () => update((d) => ({ ...d, list: { ...d.list, items: [], updatedAt: new Date().toISOString() } }), 'list'),
      replaceList: (items) =>
        update((d) => ({ ...d, list: { ...d.list, items: items.slice(0, MAX_BASKET_ITEMS), updatedAt: new Date().toISOString() } }), 'list'),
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

function memoryOnlyData(): DeviceData {
  const now = new Date().toISOString()
  return {
    profile: { id: 'memory', kind: 'anonymous', createdAt: now, linkedAccount: null },
    settings: { profileId: 'memory', place: { lat: 45.8131, lon: 15.9775, label: 'Zagreb, centar', source: 'default' }, radiusKm: 3, localDataNoticeSeenAt: null },
    list: { id: 'memory', profileId: 'memory', name: 'Moja košarica', items: [], updatedAt: now },
  }
}

export function useApp(): AppState {
  const v = useContext(Ctx)
  if (!v) throw new Error('useApp outside AppStateProvider')
  return v
}

/** The place and radius every search uses. */
export function useNear() {
  const { data } = useApp()
  const s = data?.settings
  return s ? { lat: s.place.lat, lon: s.place.lon, radius_km: s.radiusKm, label: s.place.label, source: s.place.source } : null
}
