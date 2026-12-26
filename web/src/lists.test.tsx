// @vitest-environment jsdom
// Lines without a price, shopping by department, undo and sharing, met the way a screen reader meets them.
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from './App'
import { addFreeItems, addToList, freeKey, isFree, MAX_BASKET_ITEMS, mergeLists, normalizeListItem, parseItems, putBack, removeFromList, type ListItem } from './lib/basket'
import { byDepartment, departmentOf } from './lib/departments'
import { decodeList, decodeShared, encodeList, listAsText, shareLink } from './lib/share'

const slow = { timeout: 4000 }
const product = (key: string, name: string, more: Partial<ListItem> = {}) => normalizeListItem({ key, name, ...more })
const own = (name: string, qty = 1) => product(freeKey(name), name, { qty })

describe('lines in own words', () => {
  it('are read from one row or a pasted list, with quantities', () => {
    expect(parseItems('krpe, 1,5 l mlijeka, 2x jogurt; baterije x3')).toEqual([
      { name: 'krpe', qty: 1 },
      { name: '1,5 l mlijeka', qty: 1 },
      { name: 'jogurt', qty: 2 },
      { name: 'baterije', qty: 3 },
    ])
    expect(parseItems('Popis:\n- kruh, narezan\n[x] sir\n\n , ')).toEqual([{ name: 'kruh, narezan', qty: 1 }, { name: 'sir', qty: 1 }])
  })

  it('do not double, and do not take the place of products', () => {
    const full = Array.from({ length: MAX_BASKET_ITEMS }, (_, n) => product('p:' + (n + 1), 'x'))
    const r = addFreeItems(full, [{ name: 'Krpe', qty: 1 }, { name: ' krpe ', qty: 2 }])
    expect(r.items).toHaveLength(MAX_BASKET_ITEMS + 1)
    expect(r.items.at(-1)).toMatchObject({ name: 'Krpe', qty: 3 })
    expect(() => addToList(r.items, { key: 'p:999', name: 'y', size: null })).toThrow(/50 proizvoda/)
  })

  it('leave items saved by older versions as they were', () => {
    const old = { key: 'p:1', name: 'Mlijeko', size: '1 l', qty: 2, match: 'exact' as const, group: null, addedAt: '2026-12-01T00:00:00.000Z' }
    expect(normalizeListItem(old)).toEqual(old)
    expect(isFree(old)).toBe(false)
  })
})

describe('undo', () => {
  it('puts an item back in its place and keeps later changes', () => {
    const before = [product('p:1', 'a'), product('p:2', 'b', { qty: 4 }), product('p:3', 'c')]
    const later = addToList(addToList(removeFromList(before, 'p:2'), { key: 'p:3', name: 'c', size: null }), { key: 'p:4', name: 'd', size: null })
    expect(putBack(later, before).map((i) => [i.key, i.qty])).toEqual([['p:1', 1], ['p:2', 4], ['p:3', 2], ['p:4', 1]])
  })
})

describe('departments', () => {
  it('follow the category, else the first telling word of the name', () => {
    expect(departmentOf({ name: 'Keks', category: 'smrznuta-jela' })).toBe('Smrznuto')
    expect(departmentOf({ name: 'Keks s mlijekom' })).toBe('Slatko i slano')
    expect(departmentOf({ name: 'krpe' })).toBe('Kućanstvo')
    expect(departmentOf({ name: 'Sirup od bazge' })).toBe('Ostalo')
    expect(byDepartment([own('sladoled'), own('nešto za ručak'), own('banane'), own('kruh')]).map((d) => d.name)).toEqual(['Voće i povrće', 'Kruh i peciva', 'Ostalo', 'Smrznuto'])
  })
})

describe('sharing', () => {
  const list = [product('p:101', 'Mlijeko', { qty: 2, group: 'g:1', match: 'similar' }), own('nešto za desert', 3)]

  it('keeps own words, quantities and the name of the list, in the link and in the text', () => {
    const got = decodeShared(encodeList(list, 'Roštilj'))!
    expect(got.name).toBe('Roštilj')
    expect(got.items.map(({ key, name, qty, match }) => [key, name, qty, match])).toEqual(list.map(({ key, name, qty, match }) => [key, name, qty, match]))
    expect(parseItems(listAsText(list, 'Roštilj'))).toEqual([{ name: 'Mlijeko ili sličan', qty: 2 }, { name: 'nešto za desert', qty: 3 }])
  })

  it('opens links made by older versions', () => {
    const old = btoa(JSON.stringify([['p:101', 2, 1, 'Mlijeko', 'g:1'], ['p:7', 1, 0, 'Kruh', null]]))
    expect(decodeShared(old)).toMatchObject({ name: null, items: [{ key: 'p:101', qty: 2, match: 'similar' }, { key: 'p:7', qty: 1 }] })
  })

  it('makes no link that would be cut on the way', () => {
    const long = Array.from({ length: 50 }, (_, n) => [product('p:' + (n + 1), 'š'.repeat(80)), own(`${n} ${'ž'.repeat(55)}`)]).flat()
    expect(shareLink('https://x.hr/', long, '')).toBeNull()
    expect(decodeList(encodeList(long))).toHaveLength(100)
    expect(mergeLists(long, [own('još nešto')]).left).toBe(1)
  })
})

describe('the basket and the shop', () => {
  const release = vi.fn(async () => {})
  const request = vi.fn(async () => ({ release, addEventListener() {} }))
  beforeEach(() => {
    HTMLDialogElement.prototype.showModal = function () { this.open = true }
    HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event('close')) }
    window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as never
    window.scrollTo = () => {}
    Object.defineProperty(navigator, 'wakeLock', { value: { request }, configurable: true })
    request.mockClear()
    release.mockClear()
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
  const shared = [product('p:101', 'Dukat mlijeko'), product('p:130', 'Banane', { qty: 2 }), own('krpe')]

  it('adds lines without a price, keeps them out of the total, and brings back what was removed', async () => {
    const user = open('/popis/' + encodeList(shared))
    expect(await screen.findByText(/^2 proizvoda i 1 stavka bez cijene/, undefined, slow)).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Stavi u moju košaricu' }))
    await screen.findByRole('heading', { name: '2 proizvoda, 3 kom.' }, slow)
    await user.type(screen.getByRole('textbox', { name: 'Što još trebate?' }), 'svijeće, nešto za desert{Enter}')
    const own = (await screen.findByRole('heading', { name: 'Dopisano, bez cijene' })).closest('section')!
    expect(within(own).getAllByRole('listitem').map((r) => r.textContent)).toEqual([expect.stringMatching(/^krpe/), expect.stringMatching(/^svijeće/), expect.stringMatching(/^nešto za desert/)])
    expect(await screen.findByText(/Zbroj je bez 3 dopisane stavke/, undefined, slow)).toBeTruthy()

    await user.click(screen.getByRole('button', { name: 'Ukloni svijeće' }))
    const back = await screen.findByRole('button', { name: 'Vrati na popis: svijeće' })
    expect(document.activeElement).toBe(back)
    await user.click(back)
    expect(within(own).getAllByRole('listitem')[1].textContent).toMatch(/^svijeće/)

    await user.click(screen.getByRole('button', { name: 'Isprazni' }))
    await user.click(screen.getByRole('button', { name: 'Da, isprazni' }))
    expect(await screen.findByText('Košarica je prazna')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Vrati sve na popis' }))
    expect(await screen.findByRole('heading', { name: '2 proizvoda, 3 kom.' })).toBeTruthy()
  })

  it('takes a list pasted from a message', async () => {
    open('/kosarica')
    fireEvent.paste(await screen.findByRole('textbox', { name: 'Što još trebate?' }, slow), { clipboardData: { getData: () => '- kruh\n- 2 x sir' } })
    expect(await screen.findByRole('button', { name: 'Smanji količinu, sir' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Ukloni kruh' })).toBeTruthy()
  })

  it('goes through the shop by department, ticked items last, with the screen on until leaving', async () => {
    const user = open('/popis/' + encodeList(shared))
    await user.click(await screen.findByRole('button', { name: 'Stavi u moju košaricu' }, slow))
    await user.click(await screen.findByRole('link', { name: 'Krećem u kupnju' }, slow))
    const parts = () => screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)
    await screen.findByText('U kolicima 0 od 3.', undefined, slow)
    expect(parts()).toEqual(['Voće i povrće', 'Mliječno i jaja', 'Kućanstvo'])
    await screen.findByText('Ekran ostaje upaljen dok kupujete.')

    await user.click(screen.getByRole('checkbox', { name: /Banane/ }))
    await screen.findByText('U kolicima 1 od 3.')
    expect(parts()).toEqual(['Mliječno i jaja', 'Kućanstvo', 'U kolicima', 'Gotova kupnja?'])
    expect(document.activeElement).toBe(screen.getByRole('checkbox', { name: /Dukat mlijeko/ }))
    expect(screen.getByRole('checkbox', { name: /krpe.*bez cijene/ })).toBeTruthy()

    await user.click(screen.getByRole('link', { name: 'Košarica' }))
    await waitFor(() => expect(release).toHaveBeenCalledTimes(1))
    expect(request).toHaveBeenCalledTimes(1)
  })
})
