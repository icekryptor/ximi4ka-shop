import { describe, expect, it } from 'vitest'
import { contrast, hexToLch, INK, lchToCss, lchToHex, textOn, toGamut, WHITE } from './schemeColor'

describe('schemeColor', () => {
  it('переводит опорные цвета OKLCH в hex', () => {
    expect(lchToHex([1, 0, 0])).toBe('#ffffff')
    expect(lchToHex([0, 0, 0])).toBe('#000000')
    // Чистый красный sRGB в OKLCH — 0.628 0.2577 29.23.
    expect(lchToHex([0.628, 0.2577, 29.23])).toBe('#ff0000')
  })

  it('возвращает тот же hex после перевода туда и обратно', () => {
    for (const hex of ['#836efe', '#c8f542', '#0a0a0a', '#f4f1ff', '#ff6b35']) {
      expect(lchToHex(hexToLch(hex))).toBe(hex)
    }
  })

  it('не принимает строку, которая не является цветом', () => {
    expect(() => hexToLch('violet')).toThrow()
  })

  it('считает контраст по WCAG', () => {
    expect(contrast(WHITE, [0, 0, 0])).toBeCloseTo(21, 1)
    expect(contrast(WHITE, WHITE)).toBe(1)
  })

  it('выбирает для заливки более контрастный цвет текста', () => {
    expect(textOn([0.5, 0.24, 290])).toBe(WHITE)
    expect(textOn([0.9, 0.2, 125])).toBe(INK)
  })

  it('оставляет цвет из охвата sRGB как есть и обрезает цвет вне охвата', () => {
    const inside = [0.55, 0.25, 292] as const
    expect(toGamut(inside)).toBe(inside)
    // Светлота 1 с насыщенностью не существует на экране: остаётся светлый лайм.
    const clipped = toGamut([1, 0.25, 134])
    expect(clipped[0]).toBeLessThan(1)
    expect(lchToHex(clipped)).toBe(lchToHex([1, 0.25, 134]))
    expect(toGamut(clipped)).toEqual(clipped)
  })

  it('пишет цвет в синтаксисе CSS', () => {
    expect(lchToCss([0.55, 0.25, 292])).toBe('oklch(0.55 0.25 292)')
  })
})
