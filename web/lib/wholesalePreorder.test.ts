import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { batchPricingFor, batchTotal, wholesaleLineTotals } from './wholesale'

beforeEach(() => vi.stubEnv('PREORDER', ''))
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

describe('партии пробирок и пипеток в предзаказ', () => {
  it.each([
    ['2027-01-02T12:00:00+03:00', 89, 282],
    ['2027-01-07T00:00:00+03:00', 94, 297],
    ['2027-01-14T00:00:00+03:00', 99, 313],
  ])('%s: 5 шт — %i ₽, 21 шт — %i ₽', (now, five, twentyOne) => {
    const pricing = batchPricingFor('probirka', new Date(now))!
    expect(batchTotal(pricing, 5)).toBe(five)
    expect(batchTotal(pricing, 21)).toBe(twentyOne)
  })

  it('сумма строки корзины берёт цену партии со скидкой', () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-02T12:00:00+03:00') })
    const totals = wholesaleLineTotals([{ slug: 'probirka', quantity: 5, priceRub: 23 }])
    expect(totals.get('probirka')).toBe(89)
  })
})
