// @vitest-environment jsdom
// The parts a person uses beyond searching and comparing, met the way a screen reader meets them.
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from './App'
import { directionsUrl } from './lib/directions'

const slow = { timeout: 4000 }
const locate = vi.fn((ok: (p: unknown) => void) => ok({ coords: { latitude: 45.8, longitude: 15.96 } }))

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event('close')) }
  window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as never
  window.scrollTo = () => {}
  Object.defineProperty(navigator, 'geolocation', { value: { getCurrentPosition: locate }, configurable: true })
  locate.mockClear()
})
afterEach(async () => {
  cleanup()
  // A fresh device for the next test: closing connections is not needed, a new factory is.
  const { IDBFactory } = await import('fake-indexeddb')
  globalThis.indexedDB = new IDBFactory()
})
const open = (path: string) => {
  window.location.hash = '#' + path
  render(<App />)
  return userEvent.setup()
}

describe('the closest shop of a chain', () => {
  it('opens from the chain price, works without location, and asks for it only when pressed', async () => {
    const user = open('/proizvod/p:101')
    const list = (await screen.findByRole('heading', { name: /^Cijene u \d+/ }, slow)).closest('section')!
    expect(within(list).getAllByRole('button', { name: 'Najbliži Spar' })).toHaveLength(1) // once per chain
    await user.click(within(list).getByRole('button', { name: 'Najbliži Spar' }))
    const dialog = await screen.findByRole('dialog', { name: 'Najbliži Spar' })
    const way = (await within(dialog).findAllByRole('link', { name: /^Upute do trgovine/ }, slow))[0]
    expect(way.getAttribute('href')).toMatch(/^https:\/\/www\.google\.com\/maps\/dir\/\?api=1&destination=/)
    expect(dialog.textContent).toMatch(/od mjesta „Zagreb, centar”/)
    expect(locate).not.toHaveBeenCalled()
    await user.click(within(dialog).getByRole('button', { name: 'Traži od moje lokacije' }))
    expect(locate).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(dialog.textContent).toMatch(/od vaše lokacije/), slow)
  })

  it('looks a shop up by its address when only the town is known', () => {
    const s = { chain_name: 'Spar', address: 'Vlaška ulica', city: 'Zagreb', lat: 45.8, lon: 15.9 }
    expect(directionsUrl({ ...s, location_precision: 'town' })).toContain(encodeURIComponent('Spar, Vlaška ulica, Zagreb'))
    expect(directionsUrl({ ...s, location_precision: 'address' })).toContain(encodeURIComponent('45.8,15.9'))
  })
})

describe('packs of the same product', () => {
  it('finds the noodles typed with a mistake and shows the 5-pack beside the single one', async () => {
    const user = open('/')
    await user.type(await screen.findByRole('searchbox', { name: 'Traži proizvod' }, slow), 'pini mini')
    expect((await screen.findByText(/Prikazujemo rezultate za/, {}, slow)).textContent).toContain('fini mini')
    expect(screen.getByText(/Pakiranje od 5 kom, \d,\d\d.€ po komadu/)).toBeTruthy()
    await user.click(screen.getByRole('link', { name: /noodles goveđi okus 75 g/ }))
    const packs = (await screen.findByRole('heading', { name: 'Druga pakiranja' }, slow)).closest('section')!
    expect(packs.textContent).toMatch(/Za istu količinu možete platiti \d+ % manje/)
    expect(within(packs).getByRole('link').textContent).toMatch(/5x75 g.*5 kom u pakiranju.*po komadu/)
  })
})

describe('departments', () => {
  it('open to kinds of products, which can be sorted', async () => {
    const user = open('/')
    await user.click(await screen.findByText('Mliječno i jaja', {}, slow))
    await user.click(screen.getByRole('link', { name: 'Mlijeko' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Mlijeko' }, slow)).toBeTruthy()
    await user.selectOptions(screen.getByRole('combobox', { name: 'Poredaj' }), 'price')
    await waitFor(() => {
      const prices = screen.getAllByRole('listitem').map((r) => /(\d+,\d\d).€/.exec(r.textContent ?? '')?.[1]).filter(Boolean).map((x) => Number(x!.replace(',', '.')))
      expect(prices.length).toBeGreaterThan(3)
      expect(prices).toEqual([...prices].sort((a, b) => a - b))
    }, slow)
  })
})

describe('own things', () => {
  it('follows a product and lists it', async () => {
    const user = open('/proizvod/p:101')
    const b = await screen.findByRole('button', { name: 'Prati cijenu' }, slow)
    await user.click(b)
    expect(screen.getByRole('button', { name: 'Cijena se prati' }).getAttribute('aria-pressed')).toBe('true')
    window.location.hash = '#/pracenje'
    // In the list, and among the coming offers.
    expect((await screen.findAllByRole('link', { name: /Dukat trajno mlijeko/ }, slow)).length).toBe(2)
    await user.click(screen.getByRole('button', { name: /Prestani pratiti/ }))
    expect(await screen.findByText('Još ništa ne pratite')).toBeTruthy()
  })

  it('compares only the chosen chains', async () => {
    const user = open('/moje-trgovine')
    await user.click(await screen.findByRole('radio', { name: /Samo moji lanci/ }, slow))
    await user.click(await screen.findByRole('checkbox', { name: /Lidl/ }, slow))
    window.location.hash = '#/proizvod/p:101'
    const list = (await screen.findByRole('heading', { name: /^(Cijene u \d+|Samo jedna)/ }, slow)).closest('section')!
    expect(within(list).getAllByRole('button', { name: /^Najbliži/ }).map((b) => b.textContent)).toEqual(['Najbliži Lidl'])
    // The others are still told about, apart.
    expect(within(screen.getByRole('heading', { name: 'Imaju ga i drugi lanci' }).closest('section')!).getByRole('button', { name: 'Najbliži Spar' })).toBeTruthy()
  })

  it('keeps several lists, ticks products off in the shop and writes the bill into spending', async () => {
    const user = open('/proizvod/p:109')
    await user.click(await screen.findByRole('button', { name: 'Dodaj u košaricu' }, slow))
    window.location.hash = '#/kosarica'
    await user.click(await screen.findByRole('link', { name: 'Krećem u kupnju' }, slow))
    await user.click(await screen.findByRole('checkbox', { name: /Franck Jubilarna/ }, slow))
    expect(await screen.findByText('Sve je u kolicima.')).toBeTruthy()
    await user.type(screen.getByRole('textbox', { name: 'Iznos u eurima' }), '6,49')
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Trgovina' }), 'Spar')
    await user.click(screen.getByRole('button', { name: 'Završi kupnju' }))
    await user.click(await screen.findByRole('button', { name: 'Novi popis' }, slow))
    await user.type(screen.getByRole('textbox', { name: 'Ime novog popisa' }), 'Roštilj')
    await user.click(screen.getByRole('button', { name: 'Napravi' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Roštilj' })).toBeTruthy()
    expect(screen.getByText('Košarica je prazna')).toBeTruthy()
    await user.selectOptions(screen.getByRole('combobox', { name: 'Popis' }), 'Moja košarica (1)')
    expect(await screen.findByRole('link', { name: /Franck Jubilarna/ })).toBeTruthy()
    window.location.hash = '#/potrosnja'
    await screen.findByRole('heading', { level: 1, name: 'Potrošnja' }, slow)
    expect((await screen.findByRole('heading', { name: '1 kupnja' })).closest('section')!.textContent).toMatch(/Spar.*6,49/)
  })

  it('draws a loyalty card and refuses a number it cannot draw', async () => {
    const user = open('/kartice')
    await user.type(await screen.findByRole('textbox', { name: 'Trgovina' }, slow), 'Konzum')
    await user.type(screen.getByRole('textbox', { name: 'Broj ispod barkoda' }), 'čšž')
    await user.click(screen.getByRole('button', { name: 'Spremi karticu' }))
    expect(screen.getByRole('alert').textContent).toMatch(/Upišite broj s kartice/)
    await user.clear(screen.getByRole('textbox', { name: 'Broj ispod barkoda' }))
    await user.type(screen.getByRole('textbox', { name: 'Broj ispod barkoda' }), '9385000123456')
    await user.click(screen.getByRole('button', { name: 'Spremi karticu' }))
    expect(await screen.findByRole('img', { name: 'Barkod kartice Konzum' })).toBeTruthy()
  })

  it('switches to the dark look', async () => {
    const user = open('/ja')
    await user.click(await screen.findByRole('radio', { name: 'Tamno' }, slow))
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe('dark'))
  })
})
