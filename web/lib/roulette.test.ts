import { describe, expect, it } from 'vitest'
import {
  ROULETTE_TIER_LABELS,
  ROULETTE_TIERS,
  ROULETTE_TIER_WEIGHTS,
} from '@ximi4ka-shop/shared/types/roulette'
import {
  ROULETTE_AUTO_OPEN_DELAY_MS,
  ROULETTE_SHOWN_STORAGE_KEY,
  ROULETTE_SPIN_DURATION_S,
  ROULETTE_TIER_FRAME,
  RULES_PATH,
  formatOddsPercent,
  formatPrizeDeadline,
  isRouletteHiddenPath,
  reelTargetX,
} from './roulette'

describe('reelTargetX', () => {
  it('ставит центр карточки 44 под указатель в центре ленты', () => {
    // центр карточки 44: 44 × (100 + 8) + 50 = 4802; центр ленты: 324 / 2 = 162
    expect(reelTargetX(44, 100, 8, 324)).toBe(-4640)
  })

  it('нулевая карточка в центре — сдвиг на половину ленты минус половина карточки', () => {
    expect(reelTargetX(0, 100, 8, 300)).toBe(100)
  })
})

describe('formatOddsPercent', () => {
  it('промилле → проценты с запятой', () => {
    expect(formatOddsPercent(45)).toBe('4,5 %')
    expect(formatOddsPercent(5)).toBe('0,5 %')
    expect(formatOddsPercent(2)).toBe('0,2 %')
    expect(formatOddsPercent(328)).toBe('32,8 %')
    expect(formatOddsPercent(600)).toBe('60 %')
    expect(formatOddsPercent(250)).toBe('25 %')
  })

  it('шансы всех редкостей форматируются', () => {
    expect(ROULETTE_TIERS.map((t) => formatOddsPercent(ROULETTE_TIER_WEIGHTS[t]))).toEqual([
      '75 %',
      '22 %',
      '2,5 %',
      '0,4 %',
      '0,1 %',
    ])
  })
})

describe('константы ленты', () => {
  it('прокрутка 6 секунд (в пределах 5–7)', () => {
    expect(ROULETTE_SPIN_DURATION_S).toBe(6)
  })

  it('путь страницы правил', () => {
    expect(RULES_PATH).toBe('/ruletka-pravila')
  })

  it('у каждой редкости своя рамка', () => {
    const frames = ROULETTE_TIERS.map((t) => ROULETTE_TIER_FRAME[t])
    expect(frames.every((f) => typeof f === 'string' && f.length > 0)).toBe(true)
    expect(new Set(frames).size).toBe(ROULETTE_TIERS.length)
    expect(Object.keys(ROULETTE_TIER_FRAME).sort()).toEqual(
      Object.keys(ROULETTE_TIER_LABELS).sort(),
    )
  })

  it('рамки редкостей — токены --x-tier-*, без hex', () => {
    for (const t of ROULETTE_TIERS) {
      expect(ROULETTE_TIER_FRAME[t]).toContain(`border-[var(--x-tier-${t})]`)
      expect(ROULETTE_TIER_FRAME[t]).toContain(`[--tier:var(--x-tier-${t})]`)
      expect(ROULETTE_TIER_FRAME[t]).not.toMatch(/#[0-9a-f]{3,8}/i)
    }
  })

  it('свечение цветом редкости у каждой рамки; у легендарной — сильнее', () => {
    for (const t of ROULETTE_TIERS) {
      expect(ROULETTE_TIER_FRAME[t]).toContain(`_var(--x-tier-${t})]`)
      expect(ROULETTE_TIER_FRAME[t]).toMatch(/\bshadow-\[/)
    }
    expect(ROULETTE_TIER_FRAME.common).toContain('shadow-[0_0_16px_-4px_var(--x-tier-common)]')
    expect(ROULETTE_TIER_FRAME.legendary).toContain(
      'shadow-[0_0_28px_-2px_var(--x-tier-legendary)]',
    )
  })
})

describe('isRouletteHiddenPath', () => {
  it('скрывает чекаут, заказ, кабинет, админку и правила — в том числе с префиксом языка', () => {
    for (const p of [
      '/checkout',
      '/ru/order/XM-1',
      '/en/checkout',
      '/orders/track',
      '/success',
      '/fail',
      '/account/login',
      '/account',
      '/admin/orders',
      '/ruletka-pravila',
      '/ru/ruletka-pravila',
    ])
      expect(isRouletteHiddenPath(p), p).toBe(true)
  })

  it('витрина остаётся открытой, в том числе похожие по началу пути', () => {
    for (const p of ['/', '/ru', '/catalog', '/product/himichka-30', '/cart', '/ordering-guide'])
      expect(isRouletteHiddenPath(p), p).toBe(false)
  })
})

describe('formatPrizeDeadline', () => {
  it('считает дату по Москве: 23:59 МСК — ещё 9 декабря, 00:30 МСК — уже 10-е', () => {
    expect(formatPrizeDeadline('2026-12-09T20:59:00Z')).toBe('9 декабря')
    expect(formatPrizeDeadline('2026-12-09T21:30:00Z')).toBe('10 декабря')
  })

  it('битая дата не роняет рендер — «конца срока»', () => {
    expect(formatPrizeDeadline('garbage')).toBe('конца срока')
    expect(formatPrizeDeadline('')).toBe('конца срока')
  })
})

describe('константы окна', () => {
  it('задержка авто-открытия и ключ localStorage — значения из спеки', () => {
    expect(ROULETTE_AUTO_OPEN_DELAY_MS).toBe(6000)
    expect(ROULETTE_SHOWN_STORAGE_KEY).toBe('ximi4ka_roulette_shown')
  })
})
