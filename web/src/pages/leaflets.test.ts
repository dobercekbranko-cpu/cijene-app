import { expect, it } from 'vitest'
import { leafletDates, today } from '../lib/leaflets'

it('says when a leaflet is valid', () => {
  expect(leafletDates({ valid_from: '2026-12-28', valid_to: '2027-01-04' })).toMatch(/^28\.\s?12\..* do 4\.\s?1\./)
  expect(leafletDates({ valid_from: null, valid_to: '2027-02-28' })).toBe('Za veljaču')
  expect(leafletDates({ valid_from: '2026-12-31', valid_to: '2026-12-31' })).toMatch(/^Samo 31/)
})

it('counts days by the Croatian clock', () => {
  expect(today(new Date('2026-12-30T23:30:00Z'))).toBe('2026-12-31')
})
