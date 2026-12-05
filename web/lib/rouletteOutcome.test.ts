import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  readRouletteOutcome,
  rememberRouletteOutcome,
  rouletteOutcomeText,
} from './rouletteOutcome'

beforeEach(() => {
  window.sessionStorage.clear()
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('rouletteOutcomeText — одна строка про приз на странице заказа', () => {
  it.each([
    [
      { outcome: 'applied', prizeName: 'Три кислоты' },
      '🎰 Приз рулетки «Три кислоты» поедет с заказом',
    ],
    [{ outcome: 'applied', prizeName: null }, '🎰 Приз рулетки поедет с заказом'],
    [
      { outcome: 'phone_used', prizeName: 'Три кислоты' },
      'Приз рулетки не добавлен: на этот номер уже оформлен заказ с призом',
    ],
    [{ outcome: 'claimed', prizeName: null }, 'Приз рулетки уже в другом вашем заказе'],
    [{ outcome: 'out_of_stock', prizeName: null }, 'Приз закончился на складе — напишите нам'],
    [{ outcome: 'expired', prizeName: null }, 'Срок приза истёк'],
  ] as const)('%o → «%s»', (stored, text) => {
    expect(rouletteOutcomeText(stored)).toBe(text)
  })

  it('below_threshold — ничего', () => {
    expect(rouletteOutcomeText({ outcome: 'below_threshold', prizeName: 'Три кислоты' })).toBeNull()
  })
})

describe('хранение исхода в sessionStorage', () => {
  it('запомнил по номеру заказа — прочитал тот же исход и имя приза', () => {
    rememberRouletteOutcome('XM-2026-00042', 'applied', 'Три кислоты')

    expect(readRouletteOutcome('XM-2026-00042')).toEqual({
      outcome: 'applied',
      prizeName: 'Три кислоты',
    })
    expect(readRouletteOutcome('XM-2026-00043')).toBeNull()
  })

  it('спина не было (поля roulette нет) — ничего не пишется', () => {
    rememberRouletteOutcome('XM-2026-00042', undefined, 'Три кислоты')

    expect(window.sessionStorage.length).toBe(0)
    expect(readRouletteOutcome('XM-2026-00042')).toBeNull()
  })

  it('мусор в хранилище — null', () => {
    window.sessionStorage.setItem('ximi4ka-roulette-outcome:XM-1', '{"outcome":"jackpot"}')
    window.sessionStorage.setItem('ximi4ka-roulette-outcome:XM-2', 'not json')

    expect(readRouletteOutcome('XM-1')).toBeNull()
    expect(readRouletteOutcome('XM-2')).toBeNull()
  })

  it('хранилище бросает — без исключения', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError')
    })
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError')
    })

    expect(() => rememberRouletteOutcome('XM-1', 'applied', null)).not.toThrow()
    expect(readRouletteOutcome('XM-1')).toBeNull()
  })
})
