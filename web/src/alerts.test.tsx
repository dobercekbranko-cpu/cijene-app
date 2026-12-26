// @vitest-environment jsdom
// Telling a person that something they follow got cheaper: on the first screen and by the device itself.
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from './App'
import { api, type ProductAtBest } from './api'
import { ProfileStore, type Followed } from './storage/profileStore'

const slow = { timeout: 4000 }
const HERE = '45.8131|15.9775|3||'
const follow = (key: string, name: string, seen: number, more: Partial<Followed> = {}): Followed => ({ key, name, size: null, price: seen, seen, addedAt: '2026-12-01T10:00:00.000Z', ...more })

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event('close')) }
  window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as never
  window.scrollTo = () => {}
})
afterEach(async () => {
  cleanup()
  vi.restoreAllMocks()
  const { IDBFactory } = await import('fake-indexeddb')
  globalThis.indexedDB = new IDBFactory()
})

async function start(path: string, followed: Followed[], now: Record<string, number>, seenFor = HERE) {
  const store = new ProfileStore()
  const d = await store.loadActive()
  await store.saveSettings({ ...d.settings, radiusKm: 3, followed, seenFor })
  await store.close()
  vi.spyOn(api, 'products').mockResolvedValue({
    products: Object.entries(now).map(([key, min_price]) => ({ key, asked: key, name: key, min_price, on_special: false, quantity: null, unit: null, store: null }) as unknown as ProductAtBest),
  })
  window.location.hash = '#' + path
  render(<App />)
  return userEvent.setup()
}
const kept = async () => {
  const store = new ProfileStore()
  const s = (await store.loadActive()).settings
  await store.close()
  return s
}

describe('the first screen', () => {
  it('says what got cheaper since the prices were last seen, until they are seen', async () => {
    await start('/', [follow('p:1', 'Kava', 5), follow('p:2', 'Mlijeko', 1), follow('p:3', 'Ulje', 3, { target: 2 })], { 'p:1': 4.2, 'p:2': 1, 'p:3': 2.5 })
    const news = (await screen.findByRole('heading', { name: 'Pojeftinilo je što pratite' }, slow)).closest('section')!
    expect(news.textContent!.replace(/\u00a0/g, ' ')).toMatch(/Kava4,20 €, prije 5,00 €/)
    expect(within(news).getAllByRole('listitem')).toHaveLength(1) // oil is not down to the wished price yet
    await userEvent.setup().click(within(news).getByRole('link', { name: 'Svi praćeni proizvodi' }))
    await waitFor(async () => expect((await kept()).followed?.map((f) => f.seen)).toEqual([4.2, 1, 2.5]), slow)
  })

  it('takes prices of another place as they are, without news', async () => {
    await start('/', [follow('p:1', 'Kava', 5)], { 'p:1': 4 }, 'elsewhere')
    await waitFor(async () => expect((await kept()).seenFor).not.toBe('elsewhere'), slow)
    expect(screen.queryByRole('heading', { name: 'Pojeftinilo je što pratite' })).toBeNull()
  })
})

describe('the wished price', () => {
  it('is set, shown and taken away', async () => {
    const user = await start('/pracenje', [follow('p:1', 'Kava', 5)], { 'p:1': 4 })
    await user.click(await screen.findByRole('button', { name: 'Željena cijena: Kava' }, slow))
    const box = screen.getByRole('textbox', { name: /Javi tek kad cijena bude ova ili manja/ })
    await user.type(box, 'abc{Enter}')
    expect(screen.getByRole('alert').textContent).toMatch(/Upišite cijenu/)
    await user.clear(box)
    await user.type(box, '3,50{Enter}')
    const button = await screen.findByRole('button', { name: /Željena cijena: 3,50.€: Kava/ })
    await waitFor(async () => expect((await kept()).followed?.[0].target).toBe(3.5), slow)
    await user.click(button)
    await user.click(screen.getByRole('button', { name: 'Ukloni' }))
    await waitFor(async () => expect((await kept()).followed?.[0].target).toBeUndefined(), slow)
  })
})

describe('the check by the device itself', () => {
  it('is not offered where the browser cannot do it, and says where the news will be', async () => {
    await start('/pracenje', [follow('p:1', 'Kava', 5)], { 'p:1': 4 })
    expect(await screen.findByText(/vidjet ćete na prvom zaslonu/, {}, slow)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Uključi obavijesti' })).toBeNull()
  })

  it('asks for permission only when pressed, then hands over what to ask', async () => {
    const box = new Map<string, string>()
    const ask = vi.fn(async () => 'granted')
    const register = vi.fn(async () => {})
    vi.stubGlobal('Notification', Object.assign(function () {}, { requestPermission: ask, permission: 'granted' }))
    vi.stubGlobal('caches', { open: async () => ({ match: async (k: string) => (box.has(k) ? new Response(box.get(k)) : undefined), put: async (k: string, r: Response) => void box.set(k, await r.text()), keys: async () => [], delete: async () => true }), delete: async () => box.clear() })
    vi.stubGlobal('ServiceWorkerRegistration', class { get periodicSync() { return null } })
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { getRegistration: async () => ({ periodicSync: { register, unregister: vi.fn(async () => {}) } }), addEventListener() {} } })
    Object.defineProperty(navigator, 'permissions', { configurable: true, value: { query: async () => ({ state: 'granted' }) } })
    try {
      const user = await start('/pracenje', [follow('p:1', 'Kava', 5, { target: 4 })], { 'p:1': 4.5 })
      const on = await screen.findByRole('button', { name: 'Uključi obavijesti' }, slow)
      expect(ask).not.toHaveBeenCalled()
      await user.click(on)
      await screen.findByRole('button', { name: 'Isključi obavijesti' }, slow)
      expect(ask).toHaveBeenCalledTimes(1)
      expect(register).toHaveBeenCalledWith('cijene-pojeftinjenja', { minInterval: 8 * 3600 * 1000 })
      expect(JSON.parse(box.get('/javljanje/plan')!)).toMatchObject({ url: expect.stringContaining('p:1'), items: [{ key: 'p:1', name: 'Kava', target: 4, seen: 4.5 }] })
      await user.click(screen.getByRole('button', { name: 'Isključi obavijesti' }))
      await waitFor(() => expect(box.size).toBe(0), slow)
    } finally {
      vi.unstubAllGlobals()
      delete (navigator as { serviceWorker?: unknown }).serviceWorker
      delete (navigator as { permissions?: unknown }).permissions
    }
  })
})
