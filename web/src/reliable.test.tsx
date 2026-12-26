// @vitest-environment jsdom
// Own data in a file and back, prices without a connection, a new version, and what got cheaper.
import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from './App'
import { api, type ProductAtBest } from './api'
import { createHttpApi } from './api/client'
import { deleteCopies, orCopy } from './lib/offline'
import { reloadOnce, reloadPage, watchForUpdate } from './lib/update'
import { makeBackup, ProfileStore, readBackup } from './storage/profileStore'

vi.mock('./lib/update', async (real) => ({ ...(await real<typeof import('./lib/update')>()), reloadPage: vi.fn() }))

const slow = { timeout: 4000 }

/** The browser's store of answers, as much of it as the app uses. */
class Box {
  map = new Map<string, string>()
  async keys() { return [...this.map.keys()] }
  async match(k: string) { const t = this.map.get(k); return t === undefined ? undefined : new Response(t) }
  async put(k: string, r: Response) { this.map.set(k, await r.text()) }
  async delete(k: string) { return this.map.delete(k) }
}
const boxes = new Map<string, Box>()

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory()
  boxes.clear()
  vi.stubGlobal('caches', {
    open: async (n: string) => boxes.get(n) ?? boxes.set(n, new Box()).get(n),
    delete: async (n: string) => boxes.delete(n),
  })
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false }
  window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as never
  window.scrollTo = () => {}
  sessionStorage.clear()
  vi.mocked(reloadPage).mockClear()
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const open = (path: string) => {
  window.location.hash = '#' + path
  render(<App />)
  return userEvent.setup()
}

async function fill() {
  const store = new ProfileStore()
  const d = await store.loadActive()
  await store.saveList({ ...d.list, name: 'Tjedna kupnja', items: [{ key: 'ean:1', name: 'Mlijeko', size: '1 l', qty: 2, match: 'exact', group: null, addedAt: '2026-12-01T10:00:00.000Z' }] })
  await store.saveSettings({
    ...d.settings,
    radiusKm: 7,
    followed: [{ key: 'p:101', name: 'Dukat trajno mlijeko', size: '1 l', price: 1.5, addedAt: '2026-12-01T10:00:00.000Z' }],
    cards: [{ id: 'card_1', name: 'Kartica', code: '1234567890128' }],
    spending: [{ id: 'buy_1', date: '2026-12-02', amount: 25.4, where: 'Spar' }],
    budget: 300,
  })
  const text = makeBackup(await store.loadActive())
  await store.close()
  return text
}

describe('a copy of own data', () => {
  it('comes back whole on another device, and only for the profile that asked', async () => {
    const text = await fill()
    globalThis.indexedDB = new IDBFactory() // the other device
    const store = new ProfileStore()
    const before = await store.loadActive()
    await store.restore(before.profile.id, readBackup(text))
    const after = await store.loadActive()
    expect(after.profile.id).toBe(before.profile.id)
    expect(after.lists).toHaveLength(1)
    expect(after.list).toMatchObject({ name: 'Tjedna kupnja', items: [{ key: 'ean:1', qty: 2 }] })
    expect(after.settings).toMatchObject({ profileId: before.profile.id, radiusKm: 7, budget: 300, cards: [{ code: '1234567890128' }], spending: [{ amount: 25.4 }], followed: [{ price: 1.5 }] })
    await store.close()
  })

  it('refuses other files and drops damaged entries, but keeps fields it does not know', async () => {
    for (const bad of ['', 'zdravo', '[]', '{"app":"cijene"}', '{"app":"drugo","version":1}']) expect(() => readBackup(bad)).toThrow(/nije kopija/)
    const b = JSON.parse(await fill())
    expect(() => readBackup(JSON.stringify({ ...b, version: 2 }))).toThrow(/novijoj verziji/)
    expect(() => readBackup(JSON.stringify({ ...b, lists: [] }))).toThrow(/nije kopija/)
    b.settings.place = { lat: 'x' }
    b.settings.radiusKm = 500
    b.settings.cards.push({ id: 'c' }, null, 5)
    b.settings.kasnije = { a: 1 }
    b.lists[0].items.push({ name: 'bez oznake' })
    const r = readBackup(JSON.stringify(b))
    expect(r.settings.place.label).toBe('Zagreb, centar')
    expect(r.settings.radiusKm).toBe(30)
    expect(r.settings.cards).toHaveLength(1)
    expect(r.settings).toHaveProperty('kasnije', { a: 1 })
    expect(r.lists[0].items).toHaveLength(1)
  })

  it('is shown before it replaces anything, and replaces only when told to', async () => {
    const text = await fill()
    globalThis.indexedDB = new IDBFactory()
    const user = open('/ja')
    await user.upload(await screen.findByLabelText('Datoteka s kopijom', {}, slow), new File(['nešto drugo'], 'x.txt', { type: 'text/plain' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/nije kopija/)

    await user.upload(screen.getByLabelText('Datoteka s kopijom'), new File([text], 'kopija.txt', { type: 'text/plain' }))
    const ask = await screen.findByRole('group', { name: /^Zamijeniti sadašnje podatke/ })
    expect(ask.textContent).toMatch(/U kopiji: popisi 1 \(artikli 1\), praćeni proizvodi 1, kartice 1, kupnje 1/)
    expect(ask.textContent).toMatch(/Sada na uređaju: popisi 1 \(artikli 0\)/)
    await user.click(within(ask).getByRole('button', { name: 'Odustani' }))
    expect(screen.queryByRole('group', { name: /^Zamijeniti/ })).toBeNull()
    expect(reloadPage).not.toHaveBeenCalled()

    // The same as pasted text, for phones where a file is not at hand.
    await user.click(screen.getByText('Imam kopiju kao tekst'))
    await user.click(screen.getByLabelText('Zalijepite tekst kopije'))
    await user.paste(text)
    await user.click(screen.getByRole('button', { name: 'Pregledaj kopiju' }))
    await user.click(await screen.findByRole('button', { name: 'Da, zamijeni podatke' }))
    await waitFor(() => expect(reloadPage).toHaveBeenCalledTimes(1), slow)

    cleanup()
    render(<App />)
    expect(await screen.findByText('Podaci iz kopije su učitani.', {}, slow)).toBeTruthy()
    expect(screen.getByRole('link', { name: /Kartice vjernosti/ }).textContent).toMatch(/1 spremljeno/)
  })

  it('gives the text to copy when the phone allows neither a file nor the clipboard', async () => {
    const user = open('/ja')
    const b = await screen.findByRole('button', { name: 'Kopiraj kao tekst' }, slow)
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('no'))
    await user.click(b)
    const box = (await screen.findByLabelText('Označite cijeli tekst i kopirajte ga')) as HTMLTextAreaElement
    expect(readBackup(box.value).lists).toHaveLength(1)
  })
})

describe('without a connection', () => {
  const near = { lat: 45.8, lon: 15.9, radius_km: 3 }
  const answer = { price_date: '2026-12-23', stores: [], items: [] }
  const ok = () => Promise.resolve(new Response(JSON.stringify(answer)))
  const fail = () => Promise.reject(new TypeError('Failed to fetch'))
  const settle = () => new Promise((r) => setTimeout(r, 20))

  it('shows the last answer to the same question with the day of its prices, until the server answers', async () => {
    const server = vi.fn(ok)
    const http = createHttpApi('https://x.test/api/v1', server as unknown as typeof fetch, 0)
    const basket = { ...near, items: [{ key: 'ean:1', qty: 1 }] } as never
    await http.basket(basket)
    await settle()
    server.mockImplementation(fail)
    open('/ja')
    await screen.findByRole('heading', { level: 1, name: 'Moje' }, slow)
    const screenOpen = new AbortController()
    await act(async () => expect(await http.basket(basket, screenOpen.signal)).toMatchObject({ price_date: '2026-12-23' }))
    expect(screen.getByText(/Poslužitelj se nije javio na vrijeme: prikazane su cijene od 23\. prosinca 2026\./)).toBeTruthy()
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    act(() => void window.dispatchEvent(new Event('offline')))
    expect(screen.getByText('Bez veze: prikazane su cijene od 23. prosinca 2026.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Pokušaj ponovno' })).toBeTruthy()
    // Another basket was never answered: that is still an error, not the wrong prices.
    await expect(http.basket({ ...near, items: [{ key: 'ean:2', qty: 1 }] } as never)).rejects.toMatchObject({ status: 0 })
    // Leaving the screen takes the line away.
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true)
    act(() => (screenOpen.abort(), void window.dispatchEvent(new Event('online'))))
    expect(screen.queryByText(/prikazane su cijene od/)).toBeNull()
  })

  it('asks the open screen again when told to', async () => {
    const offers = vi.spyOn(api, 'offers')
    const user = open('/akcije')
    await waitFor(() => expect(offers).toHaveBeenCalled(), slow)
    const asked = offers.mock.calls.length
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    act(() => void window.dispatchEvent(new Event('offline')))
    await user.click(await screen.findByRole('button', { name: 'Pokušaj ponovno' }))
    await waitFor(() => expect(offers.mock.calls.length).toBeGreaterThan(asked), slow)
  })

  it('does not hide a real "no", uses the copy when the server is slow, and stays small', async () => {
    const lost = () => true
    await orCopy('https://x.test/a', Promise.resolve(1), lost)
    await settle()
    await expect(orCopy('https://x.test/a', Promise.reject(new Error('404')), () => false)).rejects.toThrow('404')
    expect(await orCopy('https://x.test/a', new Promise<number>(() => {}), lost, null, 5)).toBe(1)
    for (let i = 0; i < 70; i++) await orCopy('https://x.test/p/' + i, Promise.resolve(i), lost)
    await settle()
    const box = boxes.get('cijene-odgovori')!
    expect(box.map.size).toBe(60)
    expect(box.map.has('https://x.test/p/69')).toBe(true)
    await deleteCopies()
    expect(boxes.size).toBe(0)
  })
})

describe('a new version', () => {
  it('is offered quietly and loaded only when the person says so', async () => {
    const sw = Object.assign(new EventTarget(), { controller: {} })
    Object.defineProperty(navigator, 'serviceWorker', { value: sw, configurable: true })
    watchForUpdate()
    const user = open('/ja')
    await screen.findByRole('heading', { level: 1, name: 'Moje' }, slow)
    expect(screen.queryByRole('button', { name: 'Osvježi' })).toBeNull()
    act(() => void sw.dispatchEvent(new Event('controllerchange')))
    const b = await screen.findByRole('button', { name: 'Osvježi' })
    expect(reloadPage).not.toHaveBeenCalled()
    await user.click(b)
    expect(reloadPage).toHaveBeenCalledTimes(1)
  })

  it('does not go round in circles when a file stays missing', () => {
    const reload = vi.fn()
    expect(reloadOnce(reload, 100_000)).toBe(true)
    expect(reloadOnce(reload, 110_000)).toBe(false)
    expect(reload).toHaveBeenCalledTimes(1)
  })
})

describe('followed prices', () => {
  it('puts the biggest drop first and says from which price and day', async () => {
    const store = new ProfileStore()
    const d = await store.loadActive()
    const f = (key: string, name: string, price: number | null) => ({ key, name, size: null, price, addedAt: '2026-12-01T10:00:00.000Z' })
    await store.saveSettings({ ...d.settings, followed: [f('p:1', 'Skuplje', 1), f('p:2', 'Deterdžent', 10), f('p:3', 'Mlijeko', 2), f('p:4', 'Isto', 3), f('p:5', 'Nestalo', 3)] })
    await store.close()
    const now = { 'p:1': 1.2, 'p:2': 9, 'p:3': 1.5, 'p:4': 3 }
    vi.spyOn(api, 'products').mockResolvedValue({
      products: Object.entries(now).map(([key, min_price]) => ({ key, asked: key, name: f(key, '', 0).key, min_price, on_special: false, quantity: null, unit: null }) as unknown as ProductAtBest),
    } as never)
    open('/pracenje')
    const cheaper = (await screen.findByRole('heading', { name: /^Pojeftinilo otkad pratite \(2\)/ }, slow)).closest('section')!
    const text = cheaper.textContent!.replace(/\u00a0/g, ' ')
    expect(text).toMatch(/0,50 € jeftinije \(25 %\).*Bilo 2,00 € kad ste počeli pratiti, 1\. prosinca 2026\..*1,00 € jeftinije \(10 %\)/)
    expect(screen.getByRole('heading', { name: /^Poskupjelo/ }).closest('section')!.textContent).toMatch(/0,20.€ skuplje \(20 %\)/)
    expect(screen.getByRole('heading', { name: /^Bez usporedbe/ }).closest('section')!.textContent).toMatch(/Nestalo.*Više nije u cjenicima/)
    expect(screen.getAllByRole('button', { name: /^Prestani pratiti/ })).toHaveLength(5)
  })
})
