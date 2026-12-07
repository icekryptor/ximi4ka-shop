import { describe, expect, it } from 'vitest'
import {
  finalState,
  isScene,
  resolveColor,
  resolveLiquid,
  stateAt,
  type ReactionScene,
} from './scene'

const sol = (label: string, color?: string) =>
  ({ form: 'solution', label, ...(color ? { color } : {}) }) as const

const scene = (steps: ReactionScene['steps']): ReactionScene => ({
  v: 1,
  start: sol('A'),
  add: sol('B'),
  steps,
})

describe('stateAt / finalState', () => {
  it('первый осадок сцены — итоговый', () => {
    const s = scene([
      {
        trigger: 'mix',
        show: [
          { kind: 'precipitate', color: 'white', texture: 'curdy' },
          { kind: 'precipitate', color: 'yellow', texture: 'plain' },
        ],
      },
    ])
    expect(finalState(s).precipitate).toEqual({ color: 'white', texture: 'curdy' })
  })

  it('осадок растворился в избытке', () => {
    const s = scene([
      { trigger: 'mix', show: [{ kind: 'precipitate', color: 'white', texture: 'gelatinous' }] },
      { trigger: 'excess', show: [{ kind: 'precipitate_dissolves' }] },
    ])
    expect(stateAt(s, 0).precipitate).not.toBeNull()
    expect(finalState(s).precipitate).toBeNull()
  })

  it('газ с пробой и скоростью, растворение твёрдого, нагрев', () => {
    const s = scene([
      {
        trigger: 'mix',
        show: [
          { kind: 'solid_dissolves' },
          { kind: 'gas', odor: 'none', probe: 'limewater_turbid', rate: 'vigorous' },
          { kind: 'heat_release' },
        ],
      },
    ])
    const f = finalState(s)
    expect(f.solidGone).toBe(true)
    expect(f.gas).toEqual({ odor: 'none', probe: 'limewater_turbid', rate: 'vigorous' })
    expect(f.heat).toBe(true)
  })

  it('шаг нагревания: до него газа нет, после — газ с резким запахом', () => {
    const s = scene([
      { trigger: 'mix', show: [{ kind: 'none' }] },
      { trigger: 'heat', show: [{ kind: 'gas', odor: 'pungent', probe: 'litmus_blue' }] },
    ])
    expect(stateAt(s, 0).gas).toBeNull()
    expect(finalState(s).gas).toEqual({ odor: 'pungent', probe: 'litmus_blue' })
  })
})

describe('цвета', () => {
  it('токен → hex, hex как есть', () => {
    expect(resolveColor('blue')).toMatch(/^#[0-9a-f]{6}$/i)
    expect(resolveColor('#d6336c')).toBe('#d6336c')
  })
  it('голубой раствор светлее голубого осадка', () => {
    expect(resolveLiquid('blue')).not.toBe(resolveColor('blue'))
    expect(resolveLiquid('#123456')).toBe('#123456')
  })
})

describe('isScene', () => {
  const ok = scene([{ trigger: 'mix', show: [{ kind: 'none' }] }])

  it('валидная сцена проходит', () => {
    expect(isScene(ok)).toBe(true)
  })

  it('шаг heat разрешён после первого', () => {
    expect(
      isScene(
        scene([
          { trigger: 'mix', show: [{ kind: 'none' }] },
          { trigger: 'heat', show: [{ kind: 'gas', odor: 'pungent' }] },
        ]),
      ),
    ).toBe(true)
  })

  it('первый шаг — только mix', () => {
    expect(isScene(scene([{ trigger: 'heat', show: [{ kind: 'none' }] }]))).toBe(false)
  })

  it('битые данные отклоняются', () => {
    expect(isScene(null)).toBe(false)
    expect(isScene({ ...ok, v: 2 })).toBe(false)
    expect(isScene({ ...ok, steps: [] })).toBe(false)
    expect(
      isScene(scene([{ trigger: 'mix', show: [{ kind: 'precipitate', color: 'pink' } as never] }])),
    ).toBe(false)
    expect(
      isScene(scene([{ trigger: 'mix', show: [{ kind: 'solution_color', to: 'red' } as never] }])),
    ).toBe(false)
    expect(isScene({ ...ok, start: { form: 'gas', label: 'X' } })).toBe(false)
  })
})
