import { existsSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { kitCutout } from './kitCutouts'

const KITS = ['himichka-30', 'elektrohimichka', 'mini-himichka', 'bolshoi-nabor-dlya-oge']

describe('kitCutout', () => {
  it.each(KITS)('у набора %s есть фото без фона, и файл лежит в public', (slug) => {
    const src = kitCutout(slug)
    expect(src).toBe(`/img/kits/${slug}.webp`)
    expect(existsSync(path.join(__dirname, '..', 'public', src as string))).toBe(true)
  })

  it('у остальных товаров фото без фона нет', () => {
    expect(kitCutout('tri-kisloti')).toBeUndefined()
    expect(kitCutout('himichka-i-elektrohimichka')).toBeUndefined()
  })
})
