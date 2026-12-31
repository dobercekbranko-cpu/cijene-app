import { expect, it } from 'vitest'
import { byMonth, byShop, byYear, parseAmount, yearsOf } from './spending'

const P = (date: string, amount: number, where = 'Spar') => ({ id: date + amount, date, amount, where })

it('sums months across a new year, empty ones included', () => {
  const m = byMonth([P('2026-12-31', 10.1), P('2026-12-01', 0.2), P('2027-01-02', 5)], '2027-01-15', 3)
  expect(m).toEqual([
    { month: '2027-01', total: 5, count: 1 },
    { month: '2026-12', total: 10.3, count: 2 },
    { month: '2026-11', total: 0, count: 0 },
  ])
})
it('sums a year', () => {
  const list = [P('2025-11-20', 30), P('2025-12-01', 10), P('2026-01-05', 5), P('2026-03-05', 7)]
  expect(yearsOf(list, '2027-01-02')).toEqual(['2027', '2026', '2025'])
  expect(byYear(list, '2025', '2026-03-10')).toMatchObject({ total: 40, count: 2, average: 20 }) // November and December
  const now = byYear(list, '2026', '2026-03-10')
  expect(now).toMatchObject({ total: 12, count: 2, average: 4 })
  expect(now.months.map((m) => [m.month, m.total])).toEqual([['2026-01', 5], ['2026-02', 0], ['2026-03', 7]])
  expect(byYear([], '2026', '2026-03-10')).toMatchObject({ total: 0, average: 0 })
  expect(byShop(list, '2025')).toEqual([{ where: 'Spar', total: 40 }])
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
