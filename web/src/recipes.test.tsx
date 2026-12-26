// @vitest-environment jsdom
// Recipes and the weekly plan, from the dish to the shopping list, with the sample data.
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from './App'

const slow = { timeout: 4000 }
beforeEach(() => {
  window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as never
  window.scrollTo = () => {}
})
afterEach(async () => {
  cleanup()
  const { IDBFactory } = await import('fake-indexeddb')
  globalThis.indexedDB = new IDBFactory()
})
const open = (path: string) => {
  window.location.hash = '#' + path
  render(<App />)
  return userEvent.setup()
}

describe('recipes', () => {
  it('can be narrowed down, and one dish opens', async () => {
    const user = open('/recepti')
    const list = await screen.findByRole('list', { name: 'Recepti' }, slow)
    const all = within(list).getAllByRole('link').length
    await user.click(screen.getByRole('button', { name: 'Bez mesa' }))
    await user.click(screen.getByRole('button', { name: 'Do 30 minuta' }))
    const few = within(screen.getByRole('list', { name: 'Recepti' })).getAllByRole('link')
    expect(few.length).toBeLessThan(all)
    expect(few.every((l) => /bez mesa/.test(l.textContent!))).toBe(true)
    await user.click(screen.getByRole('button', { name: 'S ribom' }))
    expect(screen.getByText('Nijedan recept ne odgovara svim oznakama.')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Prikaži sve recepte' }))
    await user.click(screen.getByRole('link', { name: /^Palačinke/ }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Palačinke s džemom' }, slow)).toBeTruthy()
  })

  it('puts the ticked ingredients on the list, says what was not found, and takes it back', async () => {
    const user = open('/recepti/palacinke')
    const oil = (await screen.findByRole('checkbox', { name: /Suncokretovo ulje/ }, slow)) as HTMLInputElement
    expect(oil.checked).toBe(false)
    expect((screen.getByRole('checkbox', { name: /Mlijeko.*500 ml/ }) as HTMLInputElement).checked).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Jedna osoba više' }))
    expect(screen.getByRole('checkbox', { name: /Mlijeko.*630 ml/ })).toBeTruthy()
    await user.click(screen.getByRole('checkbox', { name: /Jaja/ }))
    await user.click(oil)
    await user.click(screen.getByRole('button', { name: 'Dodaj na popis (3)' }))
    expect(await screen.findByRole('heading', { name: 'Na popisu: 2 proizvoda' }, slow)).toBeTruthy()
    const added = screen.getByRole('list', { name: 'Dodani proizvodi' })
    expect(added.textContent).toMatch(/mlijeko 2,8%.*ili sličan/)
    expect(added.textContent).not.toMatch(/jaja/i)
    expect(screen.getByRole('link', { name: /^Potraži: Džem/ }).getAttribute('href')).toContain('/?q=')
    expect(screen.getByRole('link', { name: /Košarica/ }).textContent).toContain('2')
    await user.click(screen.getByRole('button', { name: 'Poništi dodavanje' }))
    expect(screen.getByRole('link', { name: /Košarica/ }).textContent).not.toContain('2')
  })
})

describe('the weekly plan', () => {
  it('takes a dish from its page, adds the week to the list and stays on the device', async () => {
    const user = open('/recepti/przene-snite')
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Dan' }, slow), 'Srijeda')
    await user.click(screen.getByRole('button', { name: 'Stavi u tjedni plan' }))
    await user.click(await screen.findByRole('link', { name: 'Otvori tjedni plan' }))
    const wednesday = (await screen.findByRole('combobox', { name: /^Srijeda/ }, slow)) as HTMLSelectElement
    expect(wednesday.value).toBe('przene-snite')
    await user.selectOptions(screen.getByRole('combobox', { name: /^Petak/ }), 'palacinke')
    expect(screen.getByRole('checkbox', { name: /Jaja.*6 kom/ })).toBeTruthy()
    await user.click(screen.getByRole('button', { name: /^Dodaj sve na popis/ }))
    await screen.findByRole('heading', { name: /^Na popisu: \d/ }, slow)

    cleanup() // the app is closed and opened again
    render(<App />)
    await waitFor(() => expect((screen.getByRole('combobox', { name: /^Petak/ }) as HTMLSelectElement).value).toBe('palacinke'), slow)
    await user.click(screen.getByRole('button', { name: 'Popuni prazne dane' }))
    expect(screen.queryByRole('button', { name: 'Popuni prazne dane' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Isprazni plan' }))
    expect(screen.queryByRole('heading', { name: 'Sastojci za cijeli tjedan' })).toBeNull()
  })
})
