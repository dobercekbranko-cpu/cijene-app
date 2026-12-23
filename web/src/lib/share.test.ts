import { describe, expect, it } from 'vitest'
import { normalizeListItem } from './basket'
import { decodeList, encodeList, publicUrl } from './share'

const items = [
  normalizeListItem({ key: 'p:101', name: 'Dukat svježe mlijeko „3,2%” 1 l', qty: 2, group: 'g:1', match: 'similar' }),
  normalizeListItem({ key: 'ean:3850104047019', name: 'Čokolada', qty: 1 }),
]

describe('sharing a basket in a link', () => {
  it('comes back the same, in letters a link can carry', () => {
    const text = encodeList(items)
    expect(text).toMatch(/^[A-Za-z0-9_-]+$/)
    expect(decodeList(text)!.map(({ key, name, qty, match, group }) => ({ key, name, qty, match, group }))).toEqual(
      items.map(({ key, name, qty, match, group }) => ({ key, name, qty, match, group })),
    )
  })

  it('refuses a damaged link and drops odd items', () => {
    expect(decodeList('%%%')).toBeNull()
    expect(decodeList(btoa('{"a":1}'))).toBeNull()
    const odd = btoa(JSON.stringify([['javascript:1', 1, 0, 'x', null], ['p:5', 5000, 1, 'Kruh', 'g:x'], ['p:6', 1, 0, '', null]]))
    expect(decodeList(odd)!).toMatchObject([{ key: 'p:5', qty: 99, match: 'exact', group: null }])
  })

  it('knows the public address, also inside the Android app', () => {
    expect(publicUrl({ origin: 'https://x.hr', hostname: 'x.hr', pathname: '/' })).toBe('https://x.hr/')
    expect(publicUrl({ origin: 'https://localhost', hostname: 'localhost', pathname: '/' })).toBeNull()
    expect(publicUrl({ origin: 'https://localhost', hostname: 'localhost', pathname: '/' }, 'https://x.hr')).toBe('https://x.hr/')
  })
})
