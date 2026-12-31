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
  await user.click(await screen.findByRole('button', { name: /mo[jJ]u košaricu/ }, slow))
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
