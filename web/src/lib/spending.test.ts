import { expect, it } from 'vitest'
import { byMonth, byShop, parseAmount } from './spending'

const P = (date: string, amount: number, where = 'Spar') => ({ id: date + amount, date, amount, where })

it('sums months across a new year, empty ones included', () => {
  const m = byMonth([P('2026-12-31', 10.1), P('2026-12-01', 0.2), P('2027-01-02', 5)], '2027-01-15', 3)
  expect(m).toEqual([
    { month: '2027-01', total: 5, count: 1 },
    { month: '2026-12', total: 10.3, count: 2 },
    { month: '2026-11', total: 0, count: 0 },
  ])
})
it('sums shops, biggest first', () => {
  expect(byShop([P('2026-12-01', 5), P('2026-12-02', 9, 'Lidl'), P('2026-12-03', 6), P('2026-11-03', 90)], '2026-12')).toEqual([
    { where: 'Spar', total: 11 },
    { where: 'Lidl', total: 9 },
  ])
})
it('reads amounts the way people write them', () => {
  expect(['12,50', '12.5', '1.234,00', '7 €', '0', 'x', '-3'].map(parseAmount)).toEqual([12.5, 12.5, 1234, 7, null, null, null])
})
