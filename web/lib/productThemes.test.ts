import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { KIT_COMBOS } from './kitCombos'
import { LEARN_THEME, productTheme } from './productThemes'

const tokens = readFileSync(path.join(__dirname, '..', '..', 'design-tokens', 'tokens.css'), 'utf8')
const declared = new Set([...tokens.matchAll(/\[data-theme='([\w-]+)'\]/g)].map((m) => m[1]))

describe('productTheme', () => {
  it('даёт свою схему каждому из четырёх наборов', () => {
    expect(productTheme('himichka-30')).toBe('himichka-30')
    expect(productTheme('elektrohimichka')).toBe('elektrohimichka')
    expect(productTheme('mini-himichka')).toBe('mini-himichka')
    expect(productTheme('bolshoi-nabor-dlya-oge')).toBe('oge')
  })

  it('даёт схему каждому комбо, включая прод-слаг all-4-kits', () => {
    for (const combo of KIT_COMBOS) expect(productTheme(combo.slug)).toBe(combo.slug)
    expect(productTheme('all-4-kits')).toBe('vse-chetyre-nabora')
  })

  it('оставляет реактивы и методички в общей схеме', () => {
    expect(productTheme('tri-kisloti')).toBeUndefined()
    expect(productTheme('himichka-metodichka')).toBeUndefined()
  })

  it('называет только схемы, объявленные в design-tokens/tokens.css', () => {
    const used = [
      'himichka-30',
      'elektrohimichka',
      'mini-himichka',
      'bolshoi-nabor-dlya-oge',
      ...KIT_COMBOS.map((combo) => combo.slug),
    ].map((slug) => productTheme(slug))
    for (const theme of [...used, LEARN_THEME]) {
      expect(declared.has(theme as string), `нет блока [data-theme='${theme}']`).toBe(true)
    }
  })
})
