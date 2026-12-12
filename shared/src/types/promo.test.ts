import { describe, expect, it } from 'vitest'
import {
  findPromo,
  normalizePromoCode,
  promoAmounts,
  promoDiscountRub,
  promoLabel,
  PARTNER_PROMO_CODES,
  type PromoLine,
} from './promo'

describe('normalizePromoCode', () => {
  it('trims and upper-cases', () => {
    expect(normalizePromoCode('  renata2026 ')).toBe('RENATA2026')
  })
})

describe('findPromo', () => {
  it('finds RENATA2026 regardless of case and spaces', () => {
    expect(findPromo('RENATA2026')).toEqual({ kind: 'percent', code: 'RENATA2026', percent: 5 })
    expect(findPromo(' renata2026 ')?.code).toBe('RENATA2026')
  })

  it('finds the partner code MARKOV in any case', () => {
    const promo = findPromo('markov')
    expect(promo?.code).toBe('MARKOV')
    expect(promo?.kind).toBe('per_unit')
  })

  it('returns null for unknown or empty codes', () => {
    expect(findPromo('NOPE')).toBeNull()
    expect(findPromo('')).toBeNull()
    expect(findPromo('   ')).toBeNull()
  })

  it('does not match inherited object keys', () => {
    expect(findPromo('constructor')).toBeNull()
    expect(findPromo('__proto__')).toBeNull()
  })
})

describe('promoDiscountRub', () => {
  it('takes the percent of the goods total, rounded to whole rubles', () => {
    expect(promoDiscountRub(3099, 5)).toBe(155)
    expect(promoDiscountRub(1000, 5)).toBe(50)
    expect(promoDiscountRub(0, 5)).toBe(0)
  })

  it('never goes below zero or above the goods total', () => {
    expect(promoDiscountRub(-10, 5)).toBe(0)
    expect(promoDiscountRub(100, 150)).toBe(100)
  })
})

const kit = (quantity: number, lineTotalRub = 3990 * quantity): PromoLine => ({
  quantity,
  lineTotalRub,
  categories: ['kits'],
})
const combo = (quantity: number, lineTotalRub = 6990 * quantity): PromoLine => ({
  quantity,
  lineTotalRub,
  categories: ['combo'],
})
const reagent = (quantity: number): PromoLine => ({
  quantity,
  lineTotalRub: 290 * quantity,
  categories: ['reagents'],
})

describe('promoAmounts — percent code', () => {
  it('takes the percent of all goods and pays no partner reward', () => {
    const promo = findPromo('RENATA2026')!
    expect(promoAmounts(promo, [kit(1, 3099)])).toEqual({ discountRub: 155, rewardRub: 0 })
    expect(promoAmounts(promo, [kit(1, 2000), reagent(5)])).toEqual({
      discountRub: Math.round((2000 + 1450) * 0.05),
      rewardRub: 0,
    })
  })
})

describe('promoAmounts — partner code MARKOV', () => {
  const markov = findPromo('MARKOV')!

  it('gives 200 ₽ off and 200 ₽ reward for each kit', () => {
    expect(promoAmounts(markov, [kit(1)])).toEqual({ discountRub: 200, rewardRub: 200 })
    expect(promoAmounts(markov, [kit(3)])).toEqual({ discountRub: 600, rewardRub: 600 })
  })

  it('gives 400 ₽ off and 400 ₽ reward for each combo', () => {
    expect(promoAmounts(markov, [combo(1)])).toEqual({ discountRub: 400, rewardRub: 400 })
    expect(promoAmounts(markov, [combo(2)])).toEqual({ discountRub: 800, rewardRub: 800 })
  })

  it('sums kits and combos, ignoring reagents and equipment', () => {
    expect(promoAmounts(markov, [kit(2), combo(1), reagent(10)])).toEqual({
      discountRub: 800,
      rewardRub: 800,
    })
  })

  it('gives nothing when the cart has no kits or combos', () => {
    expect(promoAmounts(markov, [reagent(3)])).toEqual({ discountRub: 0, rewardRub: 0 })
    expect(promoAmounts(markov, [])).toEqual({ discountRub: 0, rewardRub: 0 })
  })

  it('counts a product in both categories once, at the combo rate', () => {
    const both: PromoLine = { quantity: 1, lineTotalRub: 6990, categories: ['kits', 'combo'] }
    expect(promoAmounts(markov, [both])).toEqual({ discountRub: 400, rewardRub: 400 })
  })

  it('keeps at least 1 ₽ per unit when the line is cheaper than the discount', () => {
    expect(promoAmounts(markov, [kit(2, 300)])).toEqual({ discountRub: 298, rewardRub: 400 })
  })
})

describe('promoLabel', () => {
  it('describes percent and partner codes', () => {
    expect(promoLabel(findPromo('RENATA2026')!)).toBe('−5%')
    expect(promoLabel(findPromo('MARKOV')!)).toBe('−400 ₽ на комбо, −200 ₽ на наборы')
  })
})

describe('PARTNER_PROMO_CODES', () => {
  it('lists only partner codes', () => {
    expect(PARTNER_PROMO_CODES).toEqual(['MARKOV'])
  })
})
