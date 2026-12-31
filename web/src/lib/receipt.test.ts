import { expect, it } from 'vitest'
import { bestMatch, bestReading, judge, parseReceipt, parseTaxCode, searchWords, sizeOf } from './receipt'

const CHAINS = [
  { code: 'konzum', name: 'Konzum' },
  { code: 'lidl', name: 'Lidl' },
  { code: 'dukat', name: 'Dukat' },
]
// Just as the reader gave them from trial photos with shadows, taken askew.
const KONZUM = `          KONZUM plus d.o.o.
     Marijana Čavića la, 10000 Zagreb
018: 62226620908
:   SUPERMARKET 0123  Ilica 100, Zagreb
RAČUN 12345/123/4
30.12.2026. 17:45
   Naziv      Kol.   Cijena    Iznos
E   MLIJEKO TRAJ.DUKAT 2,8% 1L
k           2 x    1,29     2,58 A
:   KRUH BIJELI 500G             1,49 A
i   BANANE
:       1,254 kg x     1,59      1,99 A
VODA JAMNICA 1,5L            1,09 8B
   POVRATNA NAKNADA             0,10
   KAVA FRANCK 250G             4,99 B
   POPUST                      -1,00
ČOKOLADA DORINA 100G         1,79 8
   UKUPNO EUR                  13,03
i   Gotovina                    20,00
    Povrat                        6,97`
const LIDL = `    4    Lidl Hrvatska d.o.o. k.d.
:    Ulica kneza Ljudevita Posavskog 53
i    Velika Gorica , OIB 66089976432
                                                       EUR
   Mlijeko trajno 2,8%         0,95 A
:   Jaja M 10/1                 2,49 A
3   Maslac 250g                 2,29 A
1   Rajčica grapolo
0,642 kg x 2,49 EUR/kg    1,60 A
   Piletina file 600g          5,49 B
E     Lidl Plus popust         -0,55
Sir gouda 400g   2 x 3,19   6,38 A
:   Za platiti                 18,65
   Kartica                    18,65
PDV A 5% 13,71 0,65
   28.12.26 09:12                         i`

it('reads a receipt with the quantity under the name', () => {
  const r = parseReceipt(KONZUM, '2026-12-31', CHAINS)
  expect(r).toMatchObject({ chain: 'konzum', date: '2026-12-30', total: 13.03, complete: true })
  expect(r.items).toEqual([
    { name: 'MLIJEKO TRAJ.DUKAT 2,8% 1L', qty: 2, paid: 2.58 },
    { name: 'KRUH BIJELI 500G', qty: 1, paid: 1.49 },
    { name: 'BANANE', qty: 1.254, paid: 1.99 },
    { name: 'VODA JAMNICA 1,5L', qty: 1, paid: 1.09 },
    { name: 'POVRATNA NAKNADA', qty: 1, paid: 0.1 },
    { name: 'KAVA FRANCK 250G', qty: 1, paid: 3.99 },
    { name: 'ČOKOLADA DORINA 100G', qty: 1, paid: 1.79 },
  ])
})
it('reads a receipt with the quantity in the same line', () => {
  const r = parseReceipt(LIDL, '2026-12-31', CHAINS)
  expect(r).toMatchObject({ chain: 'lidl', date: '2026-12-28', total: 18.65, complete: true })
  expect(r.items.map((i) => [i.name, i.qty, i.paid])).toEqual([
    ['Mlijeko trajno 2,8%', 1, 0.95],
    ['Jaja M 10/1', 1, 2.49],
    ['Maslac 250g', 1, 2.29],
    ['Rajčica grapolo', 0.642, 1.6],
    ['Piletina file 600g', 1, 4.94],
    ['Sir gouda 400g', 2, 6.38],
  ])
})
it('says when lines are missing, and takes the quantity from the line below', () => {
  const r = parseReceipt('Jogurt čvrsti 1,58 A\n2 x 0,79\nUKUPNO: 5,00', '2026-12-31')
  expect(r).toEqual({ chain: null, date: null, total: 5, items: [{ name: 'Jogurt čvrsti', qty: 2, paid: 1.58 }], complete: false })
  expect(parseReceipt('nejasna slika', '2026-12-31')).toMatchObject({ total: null, items: [] })
})
it('prefers the reading that adds up', () => {
  const read = (sum: string) => parseReceipt(`SIR 1,29 A\nKRUH 1,49 A\nUKUPNO EUR ${sum}`, '2026-12-31')
  expect(bestReading([read('2,18'), read('2,178'), read('2,78')])).toMatchObject({ total: 2.78, complete: true })
  expect(bestReading([parseReceipt('SIR 1,29 A', '2026-12-31'), read('2,18')]).items).toHaveLength(2)
})
it('takes the sum after the discounts', () => {
  expect(parseReceipt('SIR 5,00 A\nUKUPNO 5,00\nPOPUST -1,00\nZA PLATITI 4,00', '2026-12-31').total).toBe(4)
})
it('reads the code of the tax office', () => {
  const code = (sum: string) => `https://porezna.gov.hr/rn?jir=2fd4affb-c702&datv=20261230_1745&izn=${sum}`
  expect(parseTaxCode(code('1303'))).toEqual({ date: '2026-12-30', total: 13.03 })
  expect(parseTaxCode(code('13,03'))?.total).toBe(13.03)
  expect(parseTaxCode(code('1.013,03'))?.total).toBe(1013.03)
  expect(parseTaxCode(code('25'), 25)?.total).toBe(25)
  expect(parseTaxCode('https://example.com/?izn=5')).toBeNull()
})
it('knows sizes and words', () => {
  expect(['2,8% 1L', '10/1', '250G', '1,5 l', '4x125g'].map(sizeOf)).toEqual([1000, null, 250, 1500, 500])
  expect(searchWords('MLIJEKO TRAJ.DUKAT 2,8% 1L')).toBe('mlijeko traj dukat')
})
it('finds the product that is meant', () => {
  const p = (name: string, quantity: string, min_price: number) => ({ name, brand: null, quantity, unit: null, min_price, max_price: min_price })
  const milk = { name: 'MLIJEKO TRAJ.DUKAT 2,8% 1L', qty: 2, paid: 2.58 }
  const list = [p('Dukat trajno mlijeko 2,8% m.m.', '0.5 L', 0.79), p('Dukat trajno mlijeko 2,8% m.m.', '1 L', 1.19), p('Dukat svježe mlijeko', '1 L', 1.29)]
  expect(bestMatch(milk, list)).toBe(list[1])
  expect(bestMatch({ ...milk, name: 'KRUH BIJELI' }, list)).toBeNull()
  expect(bestMatch({ ...milk, paid: 20 }, list)).toBeNull()
})
it('compares what was paid with the published prices', () => {
  const item = { name: 'x', qty: 2, paid: 2.58 }
  expect(judge(item, 1.19, 1.19)).toEqual({ paid: 1.29, over: 0.1 })
  expect(judge(item, 1.19, 1.29).over).toBe(0)
  expect(judge(item, 1.39, 1.49).over).toBe(-0.1)
})
