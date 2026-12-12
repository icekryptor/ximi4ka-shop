import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { recallOrderToken, rememberOrderToken } from './orderToken'

const DAY = 24 * 60 * 60 * 1000

describe('секрет заказа в браузере', () => {
  beforeEach(() => {
    window.localStorage.clear()
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('запоминает секрет по номеру заказа', () => {
    rememberOrderToken('XM-2026-00042', 'abc')
    rememberOrderToken('XM-2026-00043', 'def')
    expect(recallOrderToken('XM-2026-00042')).toBe('abc')
    expect(recallOrderToken('XM-2026-00043')).toBe('def')
    expect(recallOrderToken('XM-2026-00044')).toBeNull()
  })

  it('забывает секрет через 90 дней и чистит просроченные при записи', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-01T00:00:00Z'))
    rememberOrderToken('XM-2026-00001', 'old')
    vi.setSystemTime(Date.now() + 89 * DAY)
    expect(recallOrderToken('XM-2026-00001')).toBe('old')
    vi.setSystemTime(Date.now() + 2 * DAY)
    rememberOrderToken('XM-2026-00002', 'new')
    expect(window.localStorage.getItem('ximi4ka-order-token:XM-2026-00001')).toBeNull()
    expect(recallOrderToken('XM-2026-00001')).toBeNull()
    expect(recallOrderToken('XM-2026-00002')).toBe('new')
  })

  it('битая запись и пустые значения — как нет секрета', () => {
    window.localStorage.setItem('ximi4ka-order-token:XM-2026-00042', '{not json')
    expect(recallOrderToken('XM-2026-00042')).toBeNull()
    rememberOrderToken('XM-2026-00042', '')
    expect(recallOrderToken('XM-2026-00042')).toBeNull()
  })

  it('закрытое хранилище не роняет страницу', () => {
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new Error('SecurityError')
    })
    expect(() => rememberOrderToken('XM-2026-00042', 'abc')).not.toThrow()
    expect(recallOrderToken('XM-2026-00042')).toBeNull()
  })
})
