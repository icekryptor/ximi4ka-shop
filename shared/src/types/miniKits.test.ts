import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { findKidsPositioning } from '../content/kidsPositioning.js'
import {
  MINI_KIT_COMPOSITIONS,
  MINI_KIT_SLUGS,
  MINI_KITS,
  REAGENT_COMBO_SLUGS,
  miniKitBySku,
} from './miniKits.js'

describe('MINI_KITS', () => {
  it('четыре комплекта, цены из спеки, состав трёх новых', () => {
    expect(MINI_KITS.map((k) => [k.slug, k.priceRub])).toEqual([
      ['tri-kisloti', 555],
      ['mini-nabor', 555],
      ['ovr-nabor', 666],
      ['cvetnye-reaktivy', 777],
    ])
    expect(MINI_KITS.map((k) => k.sku)).toEqual(['HHH', 'MINI26', 'OVR26', 'CVET26'])
    expect(MINI_KITS.find((k) => k.slug === 'mini-nabor')!.components!.map((c) => c.slug)).toEqual([
      'nabor-dlya-elektroliza',
      'hlorid-olova-ii',
      'mednaya-provoloka',
      'gidrosulfat-natriya',
    ])
    expect(MINI_KITS.find((k) => k.slug === 'ovr-nabor')!.components!.map((c) => c.slug)).toEqual([
      'permanganat-kaliya',
      'dihromat-kaliya',
      'perekis-vodoroda',
      'iodid-kaliya',
      'rastvor-iodata-kaliya',
      'tiosulfat-natriya',
    ])
    expect(
      MINI_KITS.find((k) => k.slug === 'cvetnye-reaktivy')!.components!.map((c) => c.slug),
    ).toEqual([
      'sulfat-medi-ii',
      'sulfat-zheleza-ii',
      'dihromat-kaliya',
      'sulfat-kobalta',
      'nitrat-nikelya',
      'gidroksid-natriya',
    ])
    expect(MINI_KITS.find((k) => k.slug === 'tri-kisloti')!.components).toBeNull()
  })

  it('слаги: четыре комплекта, и все они — комбо из реактивов', () => {
    const four = ['tri-kisloti', 'mini-nabor', 'ovr-nabor', 'cvetnye-reaktivy']
    expect(MINI_KIT_SLUGS).toEqual(four)
    expect(REAGENT_COMBO_SLUGS).toEqual(four)
  })

  it('MINI_KIT_COMPOSITIONS: только комплекты с известным составом', () => {
    expect(Object.keys(MINI_KIT_COMPOSITIONS)).toEqual([
      'mini-nabor',
      'ovr-nabor',
      'cvetnye-reaktivy',
    ])
    expect(MINI_KIT_COMPOSITIONS['ovr-nabor']).toEqual([
      'permanganat-kaliya',
      'dihromat-kaliya',
      'perekis-vodoroda',
      'iodid-kaliya',
      'rastvor-iodata-kaliya',
      'tiosulfat-natriya',
    ])
  })

  it('miniKitBySku: OVR26 → ОВР-набор, неизвестный и null → null', () => {
    expect(miniKitBySku('OVR26')?.slug).toBe('ovr-nabor')
    expect(miniKitBySku('HHH')?.slug).toBe('tri-kisloti')
    expect(miniKitBySku('NOPE')).toBeNull()
    expect(miniKitBySku(null)).toBeNull()
    expect(miniKitBySku(undefined)).toBeNull()
    expect(miniKitBySku('')).toBeNull()
  })

  it('тексты без запрещённого для 14+', () => {
    for (const k of MINI_KITS) {
      expect(
        findKidsPositioning([k.name, ...(k.components ?? []).map((c) => c.name)].join(' ')),
      ).toEqual([])
    }
  })
})

describe('единый источник REAGENT_COMBO_SLUGS', () => {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
  it.each([
    'api/src/lib/notifications/worker.ts',
    'api/src/seeds/_lib/prices-and-combos.ts',
    'web/lib/allReagents.ts',
  ])('%s импортирует константу из shared, а не держит копию', (file) => {
    const src = readFileSync(resolve(root, file), 'utf8')
    expect(src).toContain(
      "import { REAGENT_COMBO_SLUGS } from '@ximi4ka-shop/shared/types/miniKits'",
    )
    expect(src).not.toMatch(/const REAGENT_COMBO_SLUGS/)
  })
})
