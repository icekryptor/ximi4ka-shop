import { describe, it, expect } from 'vitest'
import { hasHolidayTag, REAGENT_STOCK_COMBO_SKUS } from './holidayTag'
import { ALL_REAGENTS_ONE_SKU, ALL_REAGENTS_SKU } from './allReagents'

describe('hasHolidayTag', () => {
  it('наборы и комбо из наборов — по фото без фона', () => {
    for (const slug of [
      'himichka-30',
      'elektrohimichka',
      'mini-himichka',
      'bolshoi-nabor-dlya-oge',
      'himichka-i-elektrohimichka',
      'vse-tri-nabora',
      'himichka-elektro-oge',
      'all-4-kits',
    ]) {
      expect(hasHolidayTag({ slug, sku: null }), slug).toBe(true)
    }
  })

  it('комбо «Запас всех реактивов» — по артикулу', () => {
    expect(hasHolidayTag({ slug: 'zapas-reaktivov', sku: 'RRR' })).toBe(true)
    expect(hasHolidayTag({ slug: 'zapas-reaktivov-1', sku: 'RRR1' })).toBe(true)
  })

  it('реактивы и оборудование — без плашки', () => {
    expect(hasHolidayTag({ slug: 'naoh', sku: 'R-12' })).toBe(false)
    expect(hasHolidayTag({ slug: 'probirka', sku: null })).toBe(false)
  })

  it('артикулы совпадают с lib/allReagents.ts', () => {
    expect([...REAGENT_STOCK_COMBO_SKUS].sort()).toEqual(
      [ALL_REAGENTS_SKU, ALL_REAGENTS_ONE_SKU].sort(),
    )
  })
})
