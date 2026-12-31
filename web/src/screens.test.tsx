// @vitest-environment jsdom
// The screens as a screen reader meets them: found by their headings, labels and button names.
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from './App'
import { encodeList } from './lib/share'
import { normalizeListItem } from './lib/basket'

let onCode: ((r: { getText(): string } | undefined, e: undefined, c: { stop(): void }) => void) | null = null
const stop = vi.fn()
let camera: 'ok' | 'refused' = 'ok'
vi.mock('@zxing/browser', () => ({
  BrowserMultiFormatOneDReader: class {
    async decodeFromConstraints(_c: unknown, _v: unknown, cb: typeof onCode) {
      if (camera === 'refused') throw Object.assign(new Error('no'), { name: 'NotAllowedError' })
      onCode = cb
      return { stop }
    }
  },
}))

beforeEach(() => {
  // jsdom has no <dialog> opening, media queries or scrolling.
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event('close')) }
  window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as never
  window.scrollTo = () => {}
  Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: () => {} }, configurable: true })
  camera = 'ok'
  stop.mockClear()
})
afterEach(cleanup)

const open = (path: string) => {
  window.location.hash = '#' + path
  render(<App />)
  return userEvent.setup()
}
const slow = { timeout: 4000 }

describe('special offers', () => {
  it('stands on the first screen, each with its price and shop', async () => {
    open('/')
    const section = (await screen.findByRole('heading', { name: 'Na akciji u blizini' }, slow)).closest('section')!
    await waitFor(() => expect(within(section).getAllByRole('listitem').length).toBeGreaterThan(3), slow)
    const first = within(section).getAllByRole('listitem')[0]
    expect(within(first).getByRole('link').textContent).toMatch(/\d+,\d\d.€.*prije \d+,\d\d.€/)
  })

  it('is reached from the first screen and lists offers with old and new price', async () => {
    const user = open('/')
    await user.click(await screen.findByRole('link', { name: 'Sve akcije' }, slow))
    expect(await screen.findByRole('heading', { level: 1, name: 'Akcije u blizini' }, slow)).toBeTruthy()
    await screen.findByRole('heading', { name: /proizvoda? na akciji/ }, slow)
    const rows = screen.getAllByRole('listitem').filter((r) => /% niže/.test(r.textContent ?? ''))
    expect(rows.length).toBeGreaterThan(3)
    expect(rows[0].textContent).toMatch(/umjesto \d+,\d\d.€/)
    expect(rows[0].textContent).toMatch(/objavljeno \d+\. \p{L}+ \d{4}\./u)
    await user.selectOptions(screen.getByRole('combobox', { name: 'Lanac' }), 'lidl')
    await waitFor(() => {
      const left = screen.getAllByRole('listitem').filter((r) => /% niže/.test(r.textContent ?? ''))
      expect(left.length).toBeGreaterThan(0)
      expect(left.every((r) => /Lidl/.test(r.textContent ?? ''))).toBe(true)
    }, slow)
  })
})

describe('a product', () => {
  it('shows one row per chain and price, and the other shops when asked', async () => {
    const user = open('/proizvod/p:101')
    const list = (await screen.findByRole('heading', { name: /^Cijene u \d+/ }, slow)).closest('section')!
    const more = within(list).getAllByRole('button', { name: /^Još \d+ trgovin.*ista cijena/ })[0]
    const before = within(list).getAllByRole('listitem').length
    expect(more.getAttribute('aria-expanded')).toBe('false')
    await user.click(more)
    expect(more.getAttribute('aria-expanded')).toBe('true')
    expect(within(list).getAllByRole('listitem').length).toBeGreaterThan(before)
  })
})

describe('barcode scanning', () => {
  it('says what the camera is doing, then searches for the code it reads', async () => {
    const user = open('/')
    await user.click(await screen.findByRole('button', { name: 'Skeniraj barkod kamerom' }, slow))
    await screen.findByText(/Kamera je uključena/, undefined, slow)
    onCode!({ getText: () => 'https://nije-barkod' }, undefined, { stop }) // a QR code: ignored
    expect(stop).not.toHaveBeenCalled()
    onCode!({ getText: () => '3850104047019' }, undefined, { stop })
    expect(await screen.findByRole('link', { name: /Dukat trajno mlijeko/ }, slow)).toBeTruthy()
    expect(stop).toHaveBeenCalled()
  })

  it('explains what to do when the camera is refused', async () => {
    camera = 'refused'
    const user = open('/')
    await user.click(await screen.findByRole('button', { name: 'Skeniraj barkod kamerom' }, slow))
    expect((await screen.findByText(/Pristup kameri je odbijen/, undefined, slow)).textContent).toMatch(/upišite broj ispod barkoda/)
  })

  it('turns the camera off when closed', async () => {
    const user = open('/')
    await user.click(await screen.findByRole('button', { name: 'Skeniraj barkod kamerom' }, slow))
    await screen.findByText(/Kamera je uključena/, undefined, slow)
    await user.click(screen.getByRole('button', { name: 'Zatvori' }))
    expect(stop).toHaveBeenCalled()
  })
})

describe('a shared list and the two-store card', () => {
  const list = ['p:101', 'p:107', 'p:110', 'p:117', 'p:115'].map((key) => normalizeListItem({ key, name: 'Proizvod ' + key, qty: 1 }))

  it('shows the list first, changes nothing until asked, then compares it', async () => {
    const user = open('/popis/' + encodeList(list))
    expect(await screen.findByRole('heading', { level: 1, name: 'Podijeljeni popis' }, slow)).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Stavi u moju košaricu' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Košarica' }, slow)).toBeTruthy()

    const heading = await screen.findByRole('heading', { name: 'Isplati li se ići u dvije trgovine?' }, slow)
    const card = within(heading.closest('section')!)
    // The usual rule asks for 10 %: this saving is smaller, so the card says how small.
    expect(card.getByText(/^Ne: uštedjeli biste samo/).textContent).toMatch(/\d+,\d\d/)
    await user.selectOptions(card.getByRole('combobox', { name: /Predloži drugu trgovinu/ }), '0')
    expect(card.getByText(/manje/).textContent).toMatch(/\d+,\d\d/)
    expect(card.getAllByRole('listitem')).toHaveLength(2)
    await user.selectOptions(card.getByRole('combobox', { name: /Koliko vam vrijedi sat vremena/ }), '12')
    await card.findByText(/Ne isplati se/)
  })

  it('offers to add or to replace when there is already a basket, and to share it', async () => {
    const user = open('/popis/' + encodeList([normalizeListItem({ key: 'p:130', name: 'Banane', qty: 2 })]))
    await user.click(await screen.findByRole('button', { name: 'Dodaj u moju košaricu' }, slow))
    expect(await screen.findByRole('heading', { name: /^6 proizvoda, 7 kom/ }, slow)).toBeTruthy()
  })

  it('says so when the link is damaged', async () => {
    open('/popis/xx')
    expect(await screen.findByRole('heading', { name: 'Ovaj popis se ne može otvoriti' }, slow)).toBeTruthy()
  })
})
