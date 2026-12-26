// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { HoursCredit, OpenHours } from '../components/OpenHours'
import { easter, hoursOn, isHoliday, openState, parseHours } from './hours'

afterEach(cleanup)

const USUAL = 'Mo-Sa 07:00-21:00; Su 08:00-14:00; PH off'
/** Winter time in Zagreb is UTC+1. December 2026: 7 = Monday, 12 = Saturday, 13 = Sunday. */
const dec = (d: number, time: string) => new Date(`2026-12-${String(d).padStart(2, '0')}T${time}:00+01:00`)
const say = (text: string, now: Date) => openState(text, now)?.text ?? null
const on = (text: string, y: number, m: number, d: number) => hoursOn(parseHours(text)!, { y, m, d })

describe('reading the value', () => {
  it('reads the common forms', () => {
    expect(on(USUAL, 2026, 12, 7)).toEqual([[420, 1260]])
    expect(on(USUAL, 2026, 12, 13)).toEqual([[480, 840]])
    expect(on('07:00-21:00', 2026, 12, 13)).toEqual([[420, 1260]])
    expect(on('24/7', 2026, 12, 13)).toEqual([[0, 1440]])
    expect(on('Mo-Fr 07:00-12:00,17:00-20:00; Sa off', 2026, 12, 7)).toEqual([[420, 720], [1020, 1200]])
    expect(on('Mo-Fr 07:00-21:00, Sa 07:00-15:00', 2026, 12, 12)).toEqual([[420, 900]])
    expect(on('Mo,We,Fr 7:00-12:00', 2026, 12, 8)).toEqual([])
    expect(on('Sa-Mo 07:00-12:00', 2026, 12, 13)).toEqual([[420, 720]])
    expect(on('Mo-Su 07:00-21:00; Su off', 2026, 12, 13)).toEqual([])
    expect(on('Mo-Sa 07:00 - 21:00 ;Su closed;', 2026, 12, 7)).toEqual([[420, 1260]])
  })

  it('reads seasons', () => {
    const summer = 'Mo-Sa 07:00-20:00; Jun 15-Sep 15: Mo-Su 07:00-22:00'
    expect(on(summer, 2026, 7, 5)).toEqual([[420, 1320]])
    expect(on(summer, 2026, 9, 16)).toEqual([[420, 1200]])
    expect(on('Oct-Apr Mo-Sa 07:00-20:00; May-Sep Mo-Su 07:00-22:00', 2027, 1, 4)).toEqual([[420, 1200]])
    expect(on('Jun-Aug 07:00-22:00', 2026, 12, 7)).toBeNull()
  })

  it('gives null for anything it does not fully understand', () => {
    for (const text of [
      '', null, undefined, 'by appointment', 'Mo-Sa 07:00+', 'Mo-Sa sunrise-sunset', 'Mo-Sa 0700-2100', 'Su[1] 08:00-13:00', 'SH off',
      'Mo-Sa 07:00-21:00 Su 08:00-14:00', 'Mo-Sa 07:00-21:00; "nedjeljom zatvoreno"', 'Mo-Sa 07:00-21:00 || "nazovite"', 'Mo-Sa 07:00-25:00',
      'Mo-Sa 07:60-21:00', 'Mo-Sa', 'easter off', 'week 1-20 Mo-Sa 07:00-21:00', 'Mo-Sa 07:00-07:00', '2026 Dec 24 07:00-14:00', 'Pon-Sub 07:00-21:00',
      'Jun 15-Sep Mo-Sa 07:00-21:00', 'Mo-Sa 07:00-21:00;; Su off',
    ])
      expect(parseHours(text), String(text)).toBeNull()
  })
})

describe('holidays', () => {
  it('knows Easter and the days that move with it', () => {
    expect([2024, 2025, 2026, 2027, 2038].map((y) => { const e = easter(y); return `${e.d}.${e.m}.` })).toEqual(['31.3.', '20.4.', '5.4.', '28.3.', '25.4.'])
    expect(isHoliday({ y: 2026, m: 4, d: 6 })).toBe(true)
    expect(isHoliday({ y: 2026, m: 6, d: 4 })).toBe(true)
    expect(isHoliday({ y: 2026, m: 5, d: 30 })).toBe(true)
    expect(isHoliday({ y: 2026, m: 10, d: 8 })).toBe(false)
  })

  it('does not guess on a holiday without a rule', () => {
    expect(openState('Mo-Su 07:00-21:00', dec(25, '10:00'))).toMatchObject({ open: null, text: 'Praznik: provjerite radno vrijeme' })
    expect(say(USUAL, dec(25, '10:00'))).toBe('Zatvoreno, otvara se u nedjelju u 8:00')
    expect(say('Mo-Su,PH 07:00-21:00', dec(25, '10:00'))).toBe('Otvoreno do 21:00')
    expect(say('PH off; Mo-Su 07:00-21:00', dec(25, '10:00'))).toBe('Zatvoreno, otvara se u nedjelju u 7:00')
    expect(say('Mo-Su 07:00-21:00; Dec 25 off', dec(25, '10:00'))).toBe('Zatvoreno')
  })
})

describe('what it says now', () => {
  it('open and closed', () => {
    expect(openState(USUAL, dec(7, '10:00'))).toEqual({ open: true, text: 'Otvoreno do 21:00', today: '7:00 do 21:00', sunday: '8:00 do 14:00', checkSunday: false })
    expect(say(USUAL, dec(7, '06:59'))).toBe('Zatvoreno, otvara se u 7:00')
    expect(say(USUAL, dec(7, '07:00'))).toBe('Otvoreno do 21:00')
    expect(say(USUAL, dec(7, '21:00'))).toBe('Zatvoreno, otvara se sutra u 7:00')
    expect(say('Mo-Fr 07:00-20:00', dec(12, '12:00'))).toBe('Zatvoreno, otvara se u ponedjeljak u 7:00')
    expect(say('Mo-Fr 07:00-12:00,17:00-20:00', dec(7, '13:00'))).toBe('Zatvoreno, otvara se u 17:00')
    expect(say('24/7', dec(7, '03:00'))).toBe('Otvoreno cijeli dan')
    expect(say('Mo-Su 18:00-02:00', dec(8, '01:00'))).toBe('Otvoreno do 2:00')
    expect(say('Mo-Su 18:00-02:00', dec(8, '19:00'))).toBe('Otvoreno do 2:00')
    expect(say('Mo-Su off', dec(8, '19:00'))).toBe('Zatvoreno')
  })

  it('uses the time in Croatia, summer time too', () => {
    expect(say(USUAL, new Date('2026-07-06T18:59:00Z'))).toBe('Otvoreno do 21:00')
    expect(say(USUAL, new Date('2026-07-06T19:00:00Z'))).toBe('Zatvoreno, otvara se sutra u 7:00')
  })
})

describe('the line on the page', () => {
  it('is short, and empty when the hours are not known', () => {
    const { container, rerender } = render(<OpenHours hours={USUAL} now={dec(7, '10:00')} />)
    expect(container.textContent).toBe('Otvoreno do 21:00')
    rerender(<OpenHours hours={USUAL} now={dec(7, '10:00')} week />)
    expect(container.textContent).toBe('Otvoreno do 21:00, danas 7:00 do 21:00, nedjeljom 8:00 do 14:00')
    rerender(<OpenHours hours={USUAL} now={dec(13, '10:00')} />)
    expect(container.textContent).toBe('Otvoreno do 14:00, nedjeljom provjerite')
    rerender(<OpenHours hours={USUAL} now={dec(12, '22:00')} />)
    expect(container.textContent).toBe('Zatvoreno, otvara se sutra u 8:00, nedjeljom provjerite')
    rerender(<OpenHours hours="Mo-Su 07:00-21:00" now={dec(25, '10:00')} week />)
    expect(container.textContent).toBe('Praznik: provjerite radno vrijeme')
    rerender(<OpenHours hours="po dogovoru" now={dec(7, '10:00')} />)
    expect(container.textContent).toBe('')
  })

  it('credits the map', () => {
    render(<HoursCredit />)
    expect(screen.getByRole('link').getAttribute('href')).toBe('https://opendatacommons.org/licenses/odbl/')
  })
})
