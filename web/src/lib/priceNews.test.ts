import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { mergedPlan, type AlertPlan } from './alerts'
import { isNews } from './priceNews'

const rows = readFileSync('src/lib/priceNews.cases.txt', 'utf8')
  .split('\n')
  .filter((l) => l.trim() && !l.startsWith('#'))
  .map((l) => l.split('|').map((x) => x.trim()))
const n = (x: string) => (x ? Number(x) : null)

/** The browser's background script, run with what a service worker has. */
function worker(plan: unknown, products: unknown[]) {
  const box = new Map<string, string>()
  if (plan) box.set('/javljanje/plan', JSON.stringify(plan))
  const showNotification = vi.fn(async () => {})
  const self = { addEventListener: vi.fn(), registration: { showNotification, scope: 'https://x.test/' } } as unknown as { priceAlerts: { isNews: typeof isNews; check(): Promise<void> } }
  const caches = { open: async () => ({ match: async (k: string) => (box.has(k) ? new Response(box.get(k)) : undefined), put: async (k: string, r: Response) => void box.set(k, await r.text()) }) }
  const fetch = vi.fn(async () => new Response(JSON.stringify({ products })))
  new Function('self', 'caches', 'fetch', readFileSync('public/price-alerts.js', 'utf8'))(self, caches, fetch)
  return { ...self.priceAlerts, showNotification, fetch, saved: () => JSON.parse(box.get('/javljanje/plan')!) }
}
const plan = (seen: number | null, more: Partial<AlertPlan> = {}): AlertPlan => ({
  url: 'https://x.test/api/v1/products?keys=p:1',
  place: 'a',
  items: [{ key: 'p:1', name: 'Kava 250 g', target: null, seen }],
  seenAt: '2026-12-26T10:00:00.000Z',
  ...more,
})

describe('when a price is news', () => {
  it.each(rows)('%s', (_name, target, seen, now, want) => {
    expect(isNews(n(now), n(seen), n(target))).toBe(want === 'yes')
    expect(worker(null, []).isNews(n(now), n(seen), n(target))).toBe(want === 'yes')
  })
})

describe('the check in the background of a browser', () => {
  const at = (hour: number) => vi.useFakeTimers({ now: new Date(2026, 11, 26, hour), toFake: ['Date'] })
  it('tells once, and remembers the new price', async () => {
    at(12)
    const w = worker(plan(2.99), [{ key: 'p:9', asked: 'p:1', min_price: 2.49, store: { chain_name: 'Lidl' } }])
    await w.check()
    expect(w.showNotification).toHaveBeenCalledWith('Pojeftinilo: Kava 250 g', expect.objectContaining({ body: '2,49 €, prije 2,99 € (Lidl)' }))
    expect(w.saved().items[0].seen).toBe(2.49)
    await w.check()
    expect(w.showNotification).toHaveBeenCalledTimes(1)
    vi.useRealTimers()
  })
  it('is quiet at night, without a plan and without products', async () => {
    at(23)
    const night = worker(plan(2.99), [{ key: 'p:1', min_price: 1 }])
    await night.check()
    at(12)
    const none = worker(null, [])
    await none.check()
    const empty = worker(plan(1, { items: [] }), [])
    await empty.check()
    for (const w of [night, none, empty]) expect(w.fetch).not.toHaveBeenCalled()
    vi.useRealTimers()
  })
})

describe('what the app hands over', () => {
  const old = { ...plan(2.49), checkedAt: '2026-12-26T12:00:00.000Z' }
  it('does not bring back a price the check already told about', () => {
    expect(mergedPlan(plan(2.99), old).items[0].seen).toBe(2.49)
  })
  it('takes what the person saw later in the app', () => {
    expect(mergedPlan(plan(2.2, { seenAt: '2026-12-26T13:00:00.000Z' }), old).items[0].seen).toBe(2.2)
  })
  it('starts anew at another place', () => {
    expect(mergedPlan(plan(null, { place: 'b' }), old)).toMatchObject({ checkedAt: undefined, items: [{ seen: null }] })
  })
})
