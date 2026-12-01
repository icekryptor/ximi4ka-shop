import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'
import { FLUID_BACKGROUNDS, fluidClassName } from './fluidBackgrounds'

const css = readFileSync(
  createRequire(import.meta.url).resolve('@ximi4ka-shop/design-tokens/backgrounds.css'),
  'utf8',
)

describe('библиотека флюидных фонов', () => {
  it('содержит десять рисунков с разными классами', () => {
    expect(FLUID_BACKGROUNDS).toHaveLength(10)
    expect(new Set(FLUID_BACKGROUNDS.map((bg) => bg.cls)).size).toBe(10)
  })

  it('каждый рисунок стенда объявлен в backgrounds.css и задаёт оба слоя', () => {
    for (const { cls } of FLUID_BACKGROUNDS) {
      const rule = new RegExp(`\\.${cls} \\{([^}]*)\\}`).exec(css)
      expect(rule, cls).not.toBeNull()
      expect(rule![1], cls).toContain('--fluid-1:')
      expect(rule![1], cls).toContain('--fluid-2:')
    }
  })

  it('в backgrounds.css нет рисунков, которых нет на стенде', () => {
    const declared = [...css.matchAll(/^\.(x-fluid-[a-z]+) \{[^}]*--fluid-1:/gm)].map((m) => m[1])
    expect(declared.sort()).toEqual(FLUID_BACKGROUNDS.map((bg) => bg.cls).sort())
  })

  it('движение выключается при prefers-reduced-motion и модификатором calm', () => {
    expect(css).toMatch(
      /prefers-reduced-motion: reduce\) \{\s*\.x-fluid::before,\s*\.x-fluid::after \{\s*animation: none/,
    )
    expect(css).toMatch(
      /\.x-fluid\.x-fluid-calm::before,\s*\.x-fluid\.x-fluid-calm::after \{\s*animation: none/,
    )
  })

  it('собирает классы блока с модификаторами', () => {
    expect(fluidClassName('x-fluid-ribbon', {})).toBe('x-fluid x-fluid-ribbon')
    expect(fluidClassName('x-fluid-plasma', { calm: true, grain: true })).toBe(
      'x-fluid x-fluid-plasma x-fluid-calm x-fluid-grain',
    )
  })
})
