import { describe, expect, it } from 'vitest'
import {
  RESTOCK_DATES,
  delayDates,
  delayPeriod,
  formatDayMonthShort,
  restockDate,
  restockDelayDays,
} from './restock'

// Полдень по Москве нужного дня.
const msk = (day: number) => new Date(`2026-12-${day}T09:00:00Z`)

describe('restockDelayDays', () => {
  it('Электрохимичка и все комбо с ней поступают 24 декабря', () => {
    for (const slug of [
      'elektrohimichka',
      'himichka-i-elektrohimichka',
      'himichka-elektro-oge',
      'vse-tri-nabora',
      'all-4-kits',
    ]) {
      expect(RESTOCK_DATES[slug]).toBe('2026-12-24')
    }
  })

  it('22-го +2 дня, 23-го +1, с 24-го обычный срок', () => {
    expect(restockDelayDays(['elektrohimichka'], msk(21))).toBe(3)
    expect(restockDelayDays(['elektrohimichka'], msk(22))).toBe(2)
    expect(restockDelayDays(['himichka-elektro-oge'], msk(23))).toBe(1)
    expect(restockDelayDays(['elektrohimichka'], msk(24))).toBe(0)
    expect(restockDelayDays(['elektrohimichka'], msk(28))).toBe(0)
  })

  it('день считается по Москве', () => {
    // 22 декабря 22:30 UTC — в Москве уже 23-е, 01:30.
    expect(restockDelayDays(['elektrohimichka'], new Date('2026-12-22T22:30:00Z'))).toBe(1)
  })

  it('корзина без этих товаров — без сдвига; с ними — сдвиг', () => {
    expect(restockDelayDays(['himichka-30', 'mini-himichka'], msk(22))).toBe(0)
    expect(restockDelayDays(['himichka-30', 'all-4-kits'], msk(22))).toBe(2)
    expect(restockDate(['himichka-30', 'all-4-kits'], msk(22))).toBe('2026-12-24')
    expect(restockDate(['himichka-30'], msk(22))).toBeNull()
  })
})

describe('delayPeriod / delayDates', () => {
  it('прибавляет дни к сроку СДЭК, null не трогает', () => {
    expect(delayPeriod({ periodMin: 2, periodMax: 4, x: 1 }, 2)).toEqual({
      periodMin: 4,
      periodMax: 6,
      x: 1,
    })
    expect(delayPeriod({ periodMin: null, periodMax: null }, 2)).toEqual({
      periodMin: null,
      periodMax: null,
    })
    const p = { periodMin: 1, periodMax: 2 }
    expect(delayPeriod(p, 0)).toBe(p)
  })

  it('сдвигает даты через границу года, today оставляет', () => {
    expect(
      delayDates({ today: '2026-12-22', dateMin: '2026-12-30', dateMax: '2026-12-31' }, 2),
    ).toEqual({ today: '2026-12-22', dateMin: '2027-01-01', dateMax: '2027-01-02' })
  })

  it('короткая дата для менеджера', () => {
    expect(formatDayMonthShort('2026-12-24')).toBe('24.12')
  })
})
