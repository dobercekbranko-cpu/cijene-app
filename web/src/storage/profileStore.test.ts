import 'fake-indexeddb/auto'
import { openDB } from 'idb'
import { describe, expect, it } from 'vitest'
import { ProfileStore } from './profileStore'

describe('device profile storage', () => {
  it('creates one anonymous profile with default settings and an empty list, and keeps it', async () => {
    const store = new ProfileStore('test-a')
    const first = await store.loadActive()
    expect(first.profile.kind).toBe('anonymous')
    expect(first.profile.linkedAccount).toBeNull()
    expect(first.settings.radiusKm).toBe(3)
    expect(first.list.items).toEqual([])

    await store.saveList({
      ...first.list,
      items: [{ key: 'p:101', name: 'Mlijeko', size: '1 l', qty: 2, match: 'similar', group: 'g:1', addedAt: 'x' }],
    })
    await store.saveSettings({ ...first.settings, radiusKm: 5 })
    await store.close()

    const again = await new ProfileStore('test-a').loadActive()
    expect(again.profile.id).toBe(first.profile.id)
    expect(again.list.items[0].qty).toBe(2)
    expect(again.list.items[0].match).toBe('similar')
    expect(again.settings.radiusKm).toBe(5)
  })

  it('deleting the profile starts fresh next time', async () => {
    const store = new ProfileStore('test-b')
    const first = await store.loadActive()
    await store.deleteProfile(first.profile.id)
    const next = await store.loadActive()
    expect(next.profile.id).not.toBe(first.profile.id)
    expect(await store.listProfiles()).toHaveLength(1)
  })

  it('upgrades a device saved by the first version without losing the list', async () => {
    // A version-1 database exactly as the first release left it.
    const v1 = await openDB('test-v1', 1, {
      upgrade(db) {
        db.createObjectStore('meta', { keyPath: 'key' })
        db.createObjectStore('profiles', { keyPath: 'id' })
        db.createObjectStore('settings', { keyPath: 'profileId' })
        db.createObjectStore('lists', { keyPath: 'id' }).createIndex('byProfile', 'profileId')
      },
    })
    await v1.put('meta', { key: 'activeProfileId', value: 'anon_old' })
    await v1.put('profiles', { id: 'anon_old', kind: 'anonymous', createdAt: '2026-11-26T10:00:00Z', linkedAccount: null })
    await v1.put('lists', {
      id: 'list_old',
      profileId: 'anon_old',
      name: 'Moja košarica',
      items: [{ key: 'ean:3850151202140', name: 'Podravka Vegeta 500 g', size: '500 g', qty: 3, addedAt: 'x' }],
      updatedAt: 'x',
    })
    v1.close()

    const data = await new ProfileStore('test-v1').loadActive()
    expect(data.profile.id).toBe('anon_old')
    expect(data.list.id).toBe('list_old')
    expect(data.list.items).toEqual([
      { key: 'ean:3850151202140', name: 'Podravka Vegeta 500 g', size: '500 g', qty: 3, match: 'exact', group: null, addedAt: 'x' },
    ])
  })
})
