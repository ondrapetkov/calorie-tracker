import { describe, expect, it } from 'vitest'
import { addDays, dayLabel, lastEatenText, localDate, parseLocalDate } from './dates'

describe('dates', () => {
  it('formats a local date without timezone shifts', () => {
    expect(localDate(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05')
    expect(localDate(parseLocalDate('2026-03-01'))).toBe('2026-03-01')
  })

  it('adds days across month and year boundaries', () => {
    expect(addDays('2026-01-31', 1)).toBe('2026-02-01')
    expect(addDays('2026-01-01', -1)).toBe('2025-12-31')
    expect(addDays('2026-03-28', 2)).toBe('2026-03-30')
  })

  it('labels nearby days', () => {
    expect(dayLabel('2026-10-08', '2026-10-08')).toBe('Today')
    expect(dayLabel('2026-10-07', '2026-10-08')).toBe('Yesterday')
    expect(dayLabel('2026-10-09', '2026-10-08')).toBe('Tomorrow')
    expect(dayLabel('2026-10-01', '2026-10-08')).toMatch(/Thu/)
  })
})

describe('lastEatenText', () => {
  it('says when a meal was last eaten, by diary day', () => {
    expect(lastEatenText(null, '2026-12-16')).toBe('Not eaten yet')
    expect(lastEatenText('2026-12-16', '2026-12-16')).toBe('Last eaten today')
    expect(lastEatenText('2026-12-15', '2026-12-16')).toBe('Last eaten yesterday')
    expect(lastEatenText('2026-12-13', '2026-12-16')).toBe('Last eaten 3 days ago · Sun 13 Dec')
    expect(lastEatenText('2026-11-16', '2026-12-16')).toBe('Last eaten 30 days ago · Mon 16 Nov')
  })

  it('names a day ahead as planned', () => {
    expect(lastEatenText('2026-12-17', '2026-12-16')).toBe('Planned for tomorrow')
    expect(lastEatenText('2026-12-19', '2026-12-16')).toBe('Planned for Sat 19 Dec')
  })
})
