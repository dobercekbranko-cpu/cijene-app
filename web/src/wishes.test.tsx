// @vitest-environment jsdom
// The basket in the whole country, price differences inside one chain, leaflets, a year of spending.
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from './App'
import { api } from './api'
import { encodeList } from './lib/share'
import { normalizeListItem } from './lib/basket'
import * as reader from './lib/readReceipt'
import { todayIso } from './lib/spending'

const slow = { timeout: 4000 }
const words = (e: Element) => e.textContent!.replace(/\u00a0/g, ' ')
const open = (path: string) => {
  window.location.hash = '#' + path
  render(<App />)
  return userEvent.setup()
}
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false }
  window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as never
  window.scrollTo = () => {}
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

it('compares the basket in the whole country only when asked', async () => {
  const asked = vi.spyOn(api, 'basketCountry')
  const user = open('/popis/' + encodeList(['p:101', 'p:107'].map((key) => normalizeListItem({ key, name: key, qty: 1 }))))
  await user.click(await screen.findByRole('button', { name: /^(Stavi|Zamijeni).*košaricu/ }, slow))
  const button = await screen.findByRole('button', { name: 'Usporedi u cijeloj Hrvatskoj' }, slow)
  expect(asked).not.toHaveBeenCalled()
  await user.click(button)
  const part = (await screen.findByRole('heading', { name: 'U cijeloj Hrvatskoj' })).closest('section')!
  await within(part).findByText(/Za svaki lanac prikazana je najpovoljnija trgovina/)
  expect(within(part).getAllByRole('listitem')).toHaveLength(4)
  expect(words(part)).toMatch(/Sve ima \d+ od \d+ trgovin/)
})

it('shows what one chain charges in different shops', async () => {
  const user = open('/razlike')
  const list = (await screen.findByRole('heading', { name: 'Najveće razlike' }, slow)).closest('section')!
  expect(words(within(list).getAllByRole('listitem')[0])).toMatch(/1,29 €Ilica 1, Zagreb i još 11.*1,99 €Riva 5, Split/)
  await user.selectOptions(screen.getByRole('combobox', { name: 'Lanac' }), 'konzum')
  expect(await screen.findByText(/proizvoda nema istu cijenu/)).toBeTruthy()
})

it('shows leaflets by chain, opens one with all its pages, and says where the others are', async () => {
  const user = open('/letci')
  const chain = (await screen.findByRole('heading', { name: 'Kaufland' }, slow)).closest('section')!
  const [now, soon] = within(chain).getAllByRole('link')
  expect(words(soon)).toContain('Počinje uskoro')
  expect(words(now)).not.toContain('Počinje uskoro')
  const outside = within(screen.getByRole('heading', { name: 'Lidl' }).closest('section')!).getByRole('link')
  expect([words(outside).includes('Na stranici lanca'), outside.getAttribute('target')]).toEqual([true, '_blank'])
  expect(words(screen.getByRole('link', { name: /^Spar/ }))).toContain('Letak je samo na stranici lanca')
  await user.click(now)
  expect(await screen.findAllByRole('img', { name: /^Kaufland: Tjedni letak, stranica/ }, slow)).toHaveLength(3)
  expect(screen.getByRole('link', { name: /Otvori na stranici lanca/ }).getAttribute('href')).toMatch(/^https:/)
})

it('shows a viewer of the chain in a closed-off frame', async () => {
  vi.spyOn(api, 'leaflets').mockResolvedValue({
    chains: [{ chain: 'ktc', chain_name: 'KTC', page: 'https://example.com/', readable: true, checked: '2026-12-30', leaflets: [{ title: 'Katalog', valid_from: null, valid_to: '2099-12-31', url: 'https://example.com/a', frame_url: 'https://example.com/v', pictures: [], cover: null }] }],
  })
  open('/letci/ktc/0')
  const frame = await screen.findByTitle('Letak, KTC: Katalog', undefined, slow)
  expect(frame.getAttribute('src')).toBe('https://example.com/v')
  expect(frame.getAttribute('sandbox')).not.toContain('allow-top-navigation')
  cleanup()
  open('/letci/ktc/7')
  expect(await screen.findByText('Taj letak više ne vrijedi.', undefined, slow)).toBeTruthy()
})

it('shows food prices of any period, in every region, and the summer on the coast', async () => {
  const user = open('/inflacija')
  const part = (await screen.findByRole('heading', { name: 'Koliko je poskupjelo' }, slow)).closest('section')!
  expect(words(part)).toMatch(/Hrana i piće u cijeloj Hrvatskoj u prosjeku su poskupjeli \d+,\d % od 16\. svibnja 2025\./)
  await user.click(within(part).getByRole('radio', { name: '2026.' }))
  expect(words(part)).toMatch(/od 1\. siječnja 2026\. do 16\. prosinca 2026\./)
  await user.click(within(part).getByRole('radio', { name: 'Obala' }))
  await user.selectOptions(within(part).getByRole('combobox', { name: 'Do' }), '1. kolovoza 2026.')
  expect(words(part)).toMatch(/Hrana i piće na obali .* do 1\. kolovoza 2026\./)
  const sea = screen.getByRole('heading', { name: 'Obala i turistička sezona' }).closest('section')!
  expect(words(sea)).toMatch(/Ljeto 2025\.Srpanj i kolovoz: \+3,3 %, ostatak godine: \+0,3 %/)
})

it('says which basket products will be cheaper in a few days, and lists all coming offers', async () => {
  const user = open('/popis/' + encodeList(['p:101', 'p:130'].map((key) => normalizeListItem({ key, name: key, qty: 1 }))))
  await user.click(await screen.findByRole('button', { name: /^(Stavi|Zamijeni).*košaricu/ }, slow))
  const soon = (await screen.findByRole('heading', { name: 'Uskoro jeftinije' }, slow)).closest('section')!
  expect(words(soon)).toMatch(/Dukat trajno mlijeko.*Kaufland, od .* do .*0,89 €sada 1,29 €/)
  await user.click(within(soon).getByRole('link', { name: 'Sve akcije koje dolaze' }))
  expect(await screen.findByText(/Primjer bez proizvoda/, undefined, slow)).toBeTruthy()
})

it('reads a receipt, compares it with the price list and adds it to the spending', async () => {
  const day = todayIso()
  const read = vi.spyOn(reader, 'readReceipt').mockResolvedValue({
    texts: [`KONZUM plus d.o.o.\n${day.split('-').reverse().join('.')}. 17:45\nDUKAT TRAJ. MLIJ. 2,8% 1L\n2 x 1,99  3,98 A\nKRUH POLUBIJELI 600G  1,19 A\nNEPOZNATO 1,00 A\nUKUPNO EUR 6,17`],
    code: null,
  })
  const user = open('/racun')
  const picture = new File(['x'], 'racun.jpg', { type: 'image/jpeg' })
  await user.upload(await screen.findByLabelText('Odaberi sliku', undefined, slow), picture)
  await screen.findByRole('heading', { name: 'Provjerite podatke' }, slow)
  expect(read).toHaveBeenCalledOnce()
  expect((screen.getByLabelText('Iznos u eurima') as HTMLInputElement).value).toBe('6,17')
  expect((screen.getByLabelText('Datum') as HTMLInputElement).value).toBe(day)
  expect((screen.getByLabelText('Lanac') as HTMLSelectElement).value).toBe('konzum')
  await user.click(screen.getByRole('button', { name: 'Usporedi s cjenikom: Konzum' }))
  const items = screen.getByRole('heading', { name: '3 stavke s računa' }).closest('section')!
  await within(items).findByText(/Prepoznato 2 od 3/, undefined, slow)
  expect(words(items)).toMatch(/DUKAT TRAJ\. MLIJ\. 2,8% 1L × 23,98 €Dukat trajno mlijeko 2,8% m\.m\. 1 l.*Platili ste 0,\d\d € više po komadu/)
  expect(words(items)).toMatch(/NEPOZNATO1,00 €Nema u cjeniku ili nije prepoznato/)
  await user.click(screen.getByRole('button', { name: 'Dodaj u potrošnju' }))
  await user.click(await screen.findByRole('link', { name: 'Vidi potrošnju' }))
  expect((await screen.findAllByText('Konzum', undefined, slow)).length).toBeGreaterThan(0)
  expect(screen.getAllByText(/6,17/).length).toBeGreaterThan(0)
})

it('says so when a picture has no prices', async () => {
  vi.spyOn(reader, 'readReceipt').mockResolvedValue({ texts: ['mačka na kauču'], code: null })
  const user = open('/racun')
  await user.upload(await screen.findByLabelText('Odaberi sliku', undefined, slow), new File(['x'], 'a.jpg', { type: 'image/jpeg' }))
  expect((await screen.findByRole('alert', undefined, slow)).textContent).toMatch(/nismo našli cijene/)
})
