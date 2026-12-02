import { describe, expect, it } from 'vitest'
import {
  ROULETTE_TIER_LABELS,
  ROULETTE_TIERS,
  ROULETTE_TIER_WEIGHTS,
} from '@ximi4ka-shop/shared/types/roulette'
import {
  ROULETTE_SPIN_DURATION_S,
  ROULETTE_TIER_FRAME,
  RULES_PATH,
  formatOddsPercent,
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
    expect(formatOddsPercent(600)).toBe('60 %')
    expect(formatOddsPercent(250)).toBe('25 %')
  })

  it('шансы всех редкостей форматируются', () => {
    expect(ROULETTE_TIERS.map((t) => formatOddsPercent(ROULETTE_TIER_WEIGHTS[t]))).toEqual([
      '60 %',
      '25 %',
      '10 %',
      '4,5 %',
      '0,5 %',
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

  it('свечение — только у легендарной рамки', () => {
    for (const t of ROULETTE_TIERS) {
      expect(ROULETTE_TIER_FRAME[t].includes('shadow-')).toBe(t === 'legendary')
    }
    expect(ROULETTE_TIER_FRAME.legendary).toContain(
      'shadow-[0_0_24px_-4px_var(--x-tier-legendary)]',
    )
  })
})
