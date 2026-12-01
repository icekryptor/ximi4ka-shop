import { existsSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { KIT_COMBOS } from './kitCombos'
import { kitCutout } from './kitCutouts'

const KITS = ['himichka-30', 'elektrohimichka', 'mini-himichka', 'bolshoi-nabor-dlya-oge']

describe('kitCutout', () => {
  it.each(KITS)('у набора %s есть фото без фона, и файл лежит в public', (slug) => {
    const src = kitCutout(slug)
    expect(src).toBe(`/img/kits/${slug}.webp`)
    expect(existsSync(path.join(__dirname, '..', 'public', src as string))).toBe(true)
  })

  it('у каждого комбо есть композиция, включая прод-слаг all-4-kits', () => {
    for (const combo of KIT_COMBOS) {
      const src = kitCutout(combo.slug)
      expect(src, combo.slug).toBe(`/img/kits/${combo.slug}.webp`)
      expect(existsSync(path.join(__dirname, '..', 'public', src as string))).toBe(true)
    }
    expect(kitCutout('all-4-kits')).toBe('/img/kits/vse-chetyre-nabora.webp')
  })

  it('у остальных товаров фото без фона нет', () => {
    expect(kitCutout('tri-kisloti')).toBeUndefined()
  })
})
