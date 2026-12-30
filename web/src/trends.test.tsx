// @vitest-environment jsdom
// The page about how food prices move.
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from './App'
import { api, type PriceMover, type TrendsResponse } from './api'
import { formatChange } from './lib/format'

const slow = { timeout: 4000 }
const mover = (i: number, change: number): PriceMover => ({ key: `p:${i}`, name: `Proizvod ${i}`, brand: null, quantity: '500', unit: 'g', change, old_price: 2, new_price: 2.4, chains: 5 })
const answer: TrendsResponse = {
  from: '2026-11-24', until: '2026-12-29', change: 1.42,
  points: [{ date: '2026-11-24', change: 0 }, { date: '2026-12-29', change: 1.42 }],
  departments: [{ name: 'Kruh i peciva', change: 2.1 }, { name: 'Voće i povrće', change: -1.25 }],
  chains: [{ chain: 'spar', chain_name: 'Spar', change: 1, from: '2026-11-24' }, { chain: 'metro', chain_name: 'Metro', change: 0, from: '2026-12-22' }],
  up: Array.from({ length: 12 }, (_, i) => mover(i + 1, 20 - i)), down: [],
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
const words = (e: Element) => e.textContent!.replace(/\u00a0/g, ' ')

describe('price trend', () => {
  it('writes changes with a sign and never as "-0,0"', () => {
    expect([1.42, -0.31, 0.04, -0.04, 12].map((n) => formatChange(n).replace(/\u00a0/g, ' '))).toEqual(['+1,4 %', '−0,3 %', '0,0 %', '0,0 %', '+12,0 %'])
  })

  it('says the average, the departments, the chains and the biggest rises', async () => {
    const asked = vi.spyOn(api, 'trends').mockResolvedValue(answer)
    window.location.hash = '#/kretanje-cijena'
    render(<App />)
    const all = (await screen.findByRole('heading', { name: 'Sve zajedno' }, slow)).closest('section')!
    expect(words(all)).toContain('Hrana i piće u prosjeku su poskupjeli 1,4 % od 24. studenoga 2026. do 29. prosinca 2026.')
    const chains = screen.getByRole('heading', { name: 'Po lancima' }).closest('section')!
    expect(within(chains).getAllByRole('listitem').map(words)).toEqual(['Spar+1,0 %', 'Metrood 22. prosinca 2026.0,0 %'])
    const up = screen.getByRole('heading', { name: 'Najviše poskupjelo' }).closest('section')!
    expect(within(up).getAllByRole('listitem')).toHaveLength(10)
    expect(words(within(up).getAllByRole('link')[0])).toBe('Proizvod 1 (500 g)2,40 €, prije 2,00 €, 5 lanaca+20,0 %')
    expect(screen.queryByRole('heading', { name: 'Najviše pojeftinilo' })).toBeNull()
    const user = userEvent.setup()
    await user.click(within(up).getByRole('button', { name: 'Prikaži još 2' }))
    expect(within(up).getAllByRole('listitem')).toHaveLength(12)
    await user.click(screen.getByRole('radio', { name: '30 dana' }))
    expect(asked).toHaveBeenLastCalledWith(30, expect.anything())
  })

  it('says so when there is nothing yet', async () => {
    vi.spyOn(api, 'trends').mockResolvedValue({ from: null, until: null, change: null, points: [], departments: [], chains: [], up: [], down: [] })
    window.location.hash = '#/kretanje-cijena'
    render(<App />)
    expect(await screen.findByText('Još nema dovoljno podataka.', {}, slow)).toBeTruthy()
  })
})
