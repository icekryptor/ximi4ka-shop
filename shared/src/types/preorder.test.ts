import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  activePreorder,
  formatDayMonth,
  preorderPriceRub,
  restockDate,
  restockDelayDays,
  withPreorderPrice,
} from './restock'

const NOW = new Date('2026-12-31T09:00:00Z')
const LAST_MOMENT = new Date('2027-01-13T20:59:59Z') // 23:59:59 по Москве
const SHIP_DAY = new Date('2027-01-13T21:00:00Z') // 14 января, 00:00 по Москве

afterEach(() => vi.unstubAllEnvs())

describe('предзаказ', () => {
  it('действует до полуночи 14 января по Москве', () => {
    expect(activePreorder(new Date('2026-12-30T12:00:00Z'))).toBeNull()
    expect(activePreorder(NOW)?.percent).toBe(10)
    expect(activePreorder(LAST_MOMENT)?.shipOn).toBe('2027-01-14')
    expect(activePreorder(SHIP_DAY)).toBeNull()
  })

  it('скидка 10% до 7 января, затем 5% до конца предзаказа', () => {
    const before = new Date('2027-01-06T20:59:59Z') // 6 января, 23:59:59 по Москве
    const after = new Date('2027-01-06T21:00:00Z') // 7 января, 00:00 по Москве
    const kit = { priceRub: 5900, compareAtPriceRub: null }
    expect(withPreorderPrice(kit, before).priceRub).toBe(5310)
    expect(withPreorderPrice(kit, after).priceRub).toBe(5605)
    expect(activePreorder(LAST_MOMENT)?.percent).toBe(5)
  })

  it('PREORDER=off выключает', () => {
    vi.stubEnv('PREORDER', 'off')
    expect(activePreorder(NOW)).toBeNull()
    expect(restockDate(['any'], NOW)).toBeNull()
  })

  it('цена: −10%, целые рубли, не меньше 1 ₽', () => {
    expect(preorderPriceRub(8880, 10)).toBe(7992)
    expect(preorderPriceRub(19, 10)).toBe(17)
    expect(preorderPriceRub(1, 10)).toBe(1)
    expect(preorderPriceRub(0, 10)).toBe(0)
  })

  it('цена «до» — текущая обычная; добавки и цены вне предзаказа не меняются', () => {
    const kit = { priceRub: 5900, compareAtPriceRub: 7000 }
    expect(withPreorderPrice(kit, NOW)).toEqual({ priceRub: 5310, compareAtPriceRub: 5900 })
    expect(withPreorderPrice(kit, SHIP_DAY)).toBe(kit)
    const addon = { priceRub: 100, compareAtPriceRub: null, isAddon: true }
    expect(withPreorderPrice(addon, NOW)).toBe(addon)
  })

  it('срок любого товара сдвигается до даты отправки', () => {
    expect(restockDate(['himichka-30'], NOW)).toBe('2027-01-14')
    expect(restockDelayDays(['himichka-30'], NOW)).toBe(14)
    expect(restockDelayDays(['himichka-30'], LAST_MOMENT)).toBe(1)
    expect(restockDelayDays(['himichka-30'], SHIP_DAY)).toBe(0)
    expect(restockDelayDays([], NOW)).toBe(0)
  })

  it('дата для покупателя', () => {
    expect(formatDayMonth('2027-01-14')).toBe('14 января')
  })
})
