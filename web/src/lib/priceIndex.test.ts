import { expect, it } from 'vitest'
import { changeBetween, periods, seasons } from './priceIndex'

it('compares any two days', () => {
  const v = [null, 0, Math.log(1.1), Math.log(1.21)]
  expect(changeBetween(v, 1, 3)).toBeCloseTo(21)
  expect(changeBetween(v, 2, 3)).toBeCloseTo(10)
  expect(changeBetween(v, 0, 3)).toBeNull()
})

it('offers whole years and everything', () => {
  const p = periods(['2025-05-16', '2025-12-16', '2026-01-01', '2026-06-01', '2027-01-01'])
  expect(p.map((x) => [x.label, x.from, x.to])).toEqual([['Sve', 0, 4], ['2026.', 2, 3], ['2025.', 0, 1]])
})

it('sets the summer against the quiet months', () => {
  const days = ['2025-05-16', '2025-07-01', '2025-08-01', '2025-09-01', '2025-11-01', '2026-01-01']
  const s = seasons(days, [0, Math.log(1.02), Math.log(1.04), 5, Math.log(1.002), 0])
  expect(s).toHaveLength(1)
  expect(s[0].summer).toBeCloseTo(3, 1)
  expect(s[0].rest).toBeCloseTo(0.1, 1)
})
