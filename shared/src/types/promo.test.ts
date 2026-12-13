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

  it('finds the partner code MARKOVC in any case', () => {
    const promo = findPromo('MarkovC')
    expect(promo?.code).toBe('MARKOVC')
    expect(promo?.kind).toBe('partner')
    // Код выдан партнёру как MarkovC; прежний MARKOV не действует.
    expect(findPromo('MARKOV')).toBeNull()
  })

  it('finds the second partner code MARKOVO with the same terms as MARKOVC', () => {
    const o = findPromo(' MarkovO ')
    const c = findPromo('MARKOVC')
    expect(o?.code).toBe('MARKOVO')
    expect({ ...o, code: '' }).toEqual({ ...c, code: '' })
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

const line = (slug: string, quantity: number, priceRub: number): PromoLine => ({
  slug,
  quantity,
  lineTotalRub: priceRub * quantity,
})

describe('promoAmounts — percent code', () => {
  it('takes the percent of all goods and pays no partner reward', () => {
    const promo = findPromo('RENATA2026')!
    expect(promoAmounts(promo, [line('himichka-30', 1, 3099)])).toEqual({
      discountRub: 155,
      rewardRub: 0,
    })
    expect(promoAmounts(promo, [line('himichka-30', 1, 2000), line('copper', 5, 290)])).toEqual({
      discountRub: Math.round((2000 + 1450) * 0.05),
      rewardRub: 0,
    })
  })
})

describe.each(['MARKOVC', 'MARKOVO'])('promoAmounts — partner code %s', (code) => {
  const markov = findPromo(code)!

  it.each([
    ['mini-himichka', 150],
    ['himichka-30', 200],
    ['elektrohimichka', 200],
    ['bolshoi-nabor-dlya-oge', 250],
    ['himichka-i-elektrohimichka', 300],
    ['vse-tri-nabora', 400],
    ['all-4-kits', 500],
    ['himichka-elektro-oge', 450],
    ['zapas-reaktivov-1', 300],
    ['zapas-vseh-reaktivov', 500],
  ])('%s: −%i ₽ с каждой штуки', (slug, off) => {
    expect(promoAmounts(markov, [line(slug, 1, 5000)]).discountRub).toBe(off)
    expect(promoAmounts(markov, [line(slug, 3, 5000)]).discountRub).toBe(off * 3)
  })

  it('reward is 10% of what the buyer paid for all goods, after the code discount', () => {
    // Химичка 3.0 2990 − 200 = 2790 → 279 ₽.
    expect(promoAmounts(markov, [line('himichka-30', 1, 2990)])).toEqual({
      discountRub: 200,
      rewardRub: 279,
    })
  })

  it('goods without a discount still earn the reward', () => {
    // 2 × Химичка 3.0 (2990, −200 каждая) + реактив 290 без скидки:
    // оплачено 5580 + 290 = 5870 → 587 ₽.
    expect(
      promoAmounts(markov, [line('himichka-30', 2, 2990), line('copper-sulfate', 1, 290)]),
    ).toEqual({ discountRub: 400, rewardRub: 587 })
    expect(promoAmounts(markov, [line('copper-sulfate', 3, 290)])).toEqual({
      discountRub: 0,
      rewardRub: 87,
    })
  })

  it('rounds the reward to whole rubles', () => {
    // 1649 − 150 = 1499 → 149,9 → 150.
    expect(promoAmounts(markov, [line('mini-himichka', 1, 1649)]).rewardRub).toBe(150)
  })

  it('counts the line total after wholesale discounts', () => {
    // 5 Химичек с оптовой скидкой: строка 5 × 2691 = 13 455; −1000 по коду → 12 455 → 1246.
    const wholesale: PromoLine = { slug: 'himichka-30', quantity: 5, lineTotalRub: 13455 }
    expect(promoAmounts(markov, [wholesale])).toEqual({ discountRub: 1000, rewardRub: 1246 })
  })

  it('keeps at least 1 ₽ per unit when the line is cheaper than the discount', () => {
    expect(promoAmounts(markov, [line('himichka-30', 2, 150)])).toEqual({
      discountRub: 298,
      rewardRub: 0,
    })
  })

  it('empty cart gives nothing', () => {
    expect(promoAmounts(markov, [])).toEqual({ discountRub: 0, rewardRub: 0 })
  })
})

describe('promoLabel', () => {
  it('describes percent and partner codes', () => {
    expect(promoLabel(findPromo('RENATA2026')!)).toBe('−5%')
    expect(promoLabel(findPromo('MARKOVC')!)).toBe('скидка на наборы, комбо и запасы реактивов')
  })
})

describe('PARTNER_PROMO_CODES', () => {
  it('lists only partner codes', () => {
    expect(PARTNER_PROMO_CODES).toEqual(['MARKOVC', 'MARKOVO'])
  })
})
