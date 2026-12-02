import { describe, expect, it } from 'vitest'
import { findKidsPositioning } from '../content/kidsPositioning.js'
import {
  ROULETTE_AUTOSPIN_AFTER_MS,
  ROULETTE_EPIC_SLUGS,
  ROULETTE_GREY_MAX_PRICE_RUB,
  ROULETTE_IP_DAILY_LIMIT,
  ROULETTE_LEGENDARY_SLUGS,
  ROULETTE_POOL_RULES,
  ROULETTE_PRIZE_TTL_DAYS,
  ROULETTE_RARE_SLUGS,
  ROULETTE_REEL_LENGTH,
  ROULETTE_TIERS,
  ROULETTE_TIER_LABELS,
  ROULETTE_TIER_WEIGHTS,
  ROULETTE_WEIGHT_TOTAL,
  ROULETTE_WIN_INDEX,
} from './roulette.js'

describe('контракт рулетки', () => {
  it('шансы 60/25/10/4,5/0,5 % в сумме дают 1000 промилле', () => {
    expect(ROULETTE_TIER_WEIGHTS).toEqual({
      common: 600,
      uncommon: 250,
      rare: 100,
      epic: 45,
      legendary: 5,
    })
    expect(Object.values(ROULETTE_TIER_WEIGHTS).reduce((a, b) => a + b, 0)).toBe(
      ROULETTE_WEIGHT_TOTAL,
    )
    expect(ROULETTE_WEIGHT_TOTAL).toBe(1000)
  })

  it('редкости — от низшей к высшей', () => {
    expect(ROULETTE_TIERS).toEqual(['common', 'uncommon', 'rare', 'epic', 'legendary'])
  })

  it('пулы фиксированных редкостей', () => {
    expect(ROULETTE_RARE_SLUGS).toEqual([
      'tri-kisloti',
      'mini-nabor',
      'ovr-nabor',
      'cvetnye-reaktivy',
    ])
    expect(ROULETTE_EPIC_SLUGS).toEqual(['mini-himichka'])
    expect(ROULETTE_LEGENDARY_SLUGS).toEqual([
      'himichka-30',
      'elektrohimichka',
      'bolshoi-nabor-dlya-oge',
    ])
  })

  it('порог серого пула и автоспин', () => {
    expect(ROULETTE_GREY_MAX_PRICE_RUB).toBe(119)
    expect(ROULETTE_AUTOSPIN_AFTER_MS).toBe(15 * 60_000)
  })

  it('версия 2: приз живёт 7 дней, с одного IP не больше 3 спинов в сутки', () => {
    expect(ROULETTE_PRIZE_TTL_DAYS).toBe(7)
    expect(ROULETTE_IP_DAILY_LIMIT).toBe(3)
  })

  it('лента 40–60 карточек, выигрыш ближе к концу', () => {
    expect(ROULETTE_REEL_LENGTH).toBe(50)
    expect(ROULETTE_WIN_INDEX).toBe(44)
    expect(ROULETTE_REEL_LENGTH).toBeGreaterThanOrEqual(40)
    expect(ROULETTE_REEL_LENGTH).toBeLessThanOrEqual(60)
    expect(ROULETTE_WIN_INDEX).toBeGreaterThan(ROULETTE_REEL_LENGTH * 0.75)
    expect(ROULETTE_WIN_INDEX).toBeLessThan(ROULETTE_REEL_LENGTH - 3)
  })

  it('подписи и правила есть для каждой редкости', () => {
    expect(ROULETTE_TIER_LABELS).toEqual({
      common: 'обычный',
      uncommon: 'необычный',
      rare: 'редкий',
      epic: 'эпический',
      legendary: 'легендарный',
    })
    for (const t of ROULETTE_TIERS) expect(ROULETTE_POOL_RULES[t].length).toBeGreaterThan(10)
    expect(ROULETTE_POOL_RULES.common).toContain(String(ROULETTE_GREY_MAX_PRICE_RUB))
    expect(ROULETTE_POOL_RULES.uncommon).toContain(String(ROULETTE_GREY_MAX_PRICE_RUB))
  })

  it('правила пулов без детского позиционирования', () => {
    for (const t of Object.values(ROULETTE_POOL_RULES))
      expect(findKidsPositioning(t, 'body')).toEqual([])
  })
})
