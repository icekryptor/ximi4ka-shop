// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { isNewYearDecorOn, isNewYearSeason } from './newYearDecor'

describe('isNewYearSeason', () => {
  it('декабрь — сезон', () => {
    expect(isNewYearSeason(new Date('2026-12-01T00:00:00+03:00'))).toBe(true)
    expect(isNewYearSeason(new Date('2026-12-31T23:59:00+03:00'))).toBe(true)
  })

  it('январь по 14-е включительно — сезон, 15-го — уже нет', () => {
    expect(isNewYearSeason(new Date('2027-01-14T23:59:00+03:00'))).toBe(true)
    expect(isNewYearSeason(new Date('2027-01-15T00:00:00+03:00'))).toBe(false)
  })

  it('граница считается по Москве, а не по UTC', () => {
    // 30 ноября 22:00 UTC — в Москве уже 1 декабря, 01:00.
    expect(isNewYearSeason(new Date('2026-11-30T22:00:00Z'))).toBe(true)
    // 14 января 21:30 UTC — в Москве уже 15-е.
    expect(isNewYearSeason(new Date('2027-01-14T21:30:00Z'))).toBe(false)
  })

  it('остальной год — не сезон', () => {
    expect(isNewYearSeason(new Date('2026-11-30T12:00:00+03:00'))).toBe(false)
    expect(isNewYearSeason(new Date('2026-07-01T12:00:00+03:00'))).toBe(false)
  })
})

describe('isNewYearDecorOn', () => {
  const july = new Date('2026-07-01T12:00:00+03:00')
  const december = new Date('2026-12-05T12:00:00+03:00')

  it('без переменной — по календарю', () => {
    expect(isNewYearDecorOn(december, undefined)).toBe(true)
    expect(isNewYearDecorOn(july, undefined)).toBe(false)
  })

  it('NEW_YEAR_DECOR перекрывает календарь', () => {
    expect(isNewYearDecorOn(july, 'on')).toBe(true)
    expect(isNewYearDecorOn(december, 'off')).toBe(false)
  })

  it('незнакомое значение не ломает календарь', () => {
    expect(isNewYearDecorOn(december, 'yes')).toBe(true)
  })
})
