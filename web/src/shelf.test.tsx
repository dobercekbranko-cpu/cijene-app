// @vitest-environment jsdom
// The shelf screens when a shopper is in a hurry: the cheaper pack, no old prices, trying again.
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from './App'
import { api } from './api'
import { betterPack } from './components/PackList'
import type { Product, ProductAtBest, StorePrice } from './api'

const slow = { timeout: 4000 }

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
const open = (path: string) => {
  window.location.hash = '#' + path
  render(<App />)
  return userEvent.setup()
}

describe('from a mistyped search to the way to the shop', () => {
  it('makes every step visible: the right words, the cheaper pack, the closest Spar, directions', async () => {
    const user = open('/')
    await user.type(await screen.findByRole('searchbox', { name: 'Traži proizvod' }, slow), 'pini mini{Enter}')
    expect((await screen.findByText(/Prikazujemo rezultate za/, {}, slow)).textContent).toMatch(/„pini mini”.*„fini mini”/)
    await user.click(screen.getByRole('link', { name: /noodles goveđi okus 75 g/ }))
    // Said right beside the price, before the list of all chains.
    const pack = await screen.findByRole('link', { name: /Pakiranje od 5 kom je povoljnije.*€ po komadu umjesto/ }, slow)
    await user.click(pack)
    expect(await screen.findByRole('heading', { level: 1, name: /5x75 g/ }, slow)).toBeTruthy()
    const best = screen.getByRole('heading', { name: /^Najjeftinije/ }).closest('section')!
    expect(best.textContent).toMatch(/Po komadu, u pakiranju je 5 kom/)
    await user.click(within(best).getByRole('button', { name: /^Najbliži/ }))
    expect((await within(await screen.findByRole('dialog')).findAllByRole('link', { name: /^Upute do trgovine/ }, slow)).length).toBeGreaterThan(0)
  })

  it('never shows the old prices under the next product', async () => {
    const user = open('/proizvod/p:142')
    const link = await screen.findByRole('link', { name: /Pakiranje od 5 kom je povoljnije/ }, slow)
    vi.spyOn(api, 'productPrices').mockImplementation(() => new Promise(() => {}))
    await user.click(link)
    expect(await screen.findByText('Učitavam cijene…', {}, slow)).toBeTruthy()
    expect(screen.queryByRole('heading', { level: 1, name: /75 g/ })).toBeNull()
  })
})

describe('the cheaper pack', () => {
  const one = { key: 'p:1', name: 'A 75 g', quantity: '75', unit: 'g' } as Product
  const best = { effective_price: 0.65, unit_price: 8.67, unit_price_per: 'kg' } as StorePrice
  const pack = (unit_price: number, per: 'kg' | 'kom' = 'kg') => ({ key: 'p:2', name: 'A 5x75 g', quantity: '375', unit: 'g', pack_count: 5, min_price: 2, unit_price, unit_price_per: per, store: null }) as unknown as ProductAtBest
  it('is named only when it is clearly cheaper for the same amount', () => {
    expect(betterPack(one, best, [pack(5.33)])?.text).toMatch(/^0,40.€ po komadu umjesto 0,65.€$/)
    expect(betterPack(one, best, [pack(8.6)])).toBeNull()
    expect(betterPack(one, best, [pack(0.4, 'kom')])).toBeNull()
    expect(betterPack(one, best, [])).toBeNull()
  })
})

describe('when something does not load', () => {
  it('offers to try again, and does', async () => {
    const fail = vi.spyOn(api, 'productPrices').mockRejectedValueOnce(new Error('Nema veze s poslužiteljem.'))
    const user = open('/proizvod/p:101')
    expect((await screen.findByRole('alert', {}, slow)).textContent).toMatch(/Nema veze/)
    await user.click(screen.getByRole('button', { name: 'Pokušaj ponovno' }))
    expect(await screen.findByRole('heading', { name: /^Cijene u \d+/ }, slow)).toBeTruthy()
    expect(fail).toHaveBeenCalledTimes(2)
  })
})

describe('searching', () => {
  it('asks once for a word typed quickly', async () => {
    const search = vi.spyOn(api, 'search')
    const user = open('/')
    await user.type(await screen.findByRole('searchbox', { name: 'Traži proizvod' }, slow), 'mlijeko')
    await screen.findByRole('heading', { name: /proizvoda? u blizini/ }, slow)
    expect(search.mock.calls.map((c) => c[0])).toEqual(['mlijeko'])
  })
})

describe('the distance slider', () => {
  it('asks for new prices once, when it rests, also when the box is closed at once', async () => {
    const offers = vi.spyOn(api, 'offers')
    const user = open('/')
    await user.click(await screen.findByRole('button', { name: /Promijeni/ }, slow))
    const slider = await screen.findByRole('slider', { name: /Udaljenost do trgovine/ })
    await waitFor(() => expect(offers).toHaveBeenCalledTimes(1), slow)
    for (const km of ['4', '5', '6', '7']) fireEvent.change(slider, { target: { value: km } })
    expect(slider.getAttribute('aria-valuetext')).toBe('7 kilometara')
    await user.click(screen.getByRole('button', { name: 'Gotovo' }))
    await waitFor(() => expect(offers.mock.calls.map((c) => c[0].radius_km)).toEqual([3, 7]), slow)
  })
})

describe('own shops and cards', () => {
  it('finds a shop by several words without accents', async () => {
    const user = open('/moje-trgovine')
    await user.click(await screen.findByRole('radio', { name: /Samo moje trgovine/ }, slow))
    await screen.findAllByRole('button', { name: /^Dodaj/ }, slow)
    await user.type(screen.getByRole('searchbox', { name: 'Traži po lancu ili ulici' }), 'zagreb SPAR')
    await waitFor(() => {
      const left = screen.getAllByRole('button', { name: /^Dodaj/ })
      expect(left.length).toBeGreaterThan(0)
      expect(left.every((b) => /spar/i.test(b.textContent ?? ''))).toBe(true)
    }, slow)
  })

  it('asks once more before a loyalty card is deleted', async () => {
    const user = open('/kartice')
    await user.type(await screen.findByRole('textbox', { name: 'Trgovina' }, slow), 'Konzum')
    await user.type(screen.getByRole('textbox', { name: 'Broj ispod barkoda' }), '9385000123456')
    await user.click(screen.getByRole('button', { name: 'Spremi karticu' }))
    await user.click(await screen.findByRole('button', { name: /^Obriši karticu/ }))
    await user.click(screen.getByRole('button', { name: 'Odustani' }))
    expect(screen.getByRole('img', { name: 'Barkod kartice Konzum' })).toBeTruthy()
    await user.click(screen.getByRole('button', { name: /^Obriši karticu/ }))
    await user.click(screen.getByRole('button', { name: 'Obriši Konzum' }))
    expect(screen.queryByRole('img', { name: 'Barkod kartice Konzum' })).toBeNull()
  })
})
