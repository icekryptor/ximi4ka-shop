import { describe, expect, it } from 'vitest'
import type { ReactionScene } from './scene'
import { HEAT_CAPTION, STAND_CAPTION, lastFrame, tubeView, type TubeFrame } from './tubeView'

const IDLE: TubeFrame = { phase: 'idle', step: 0, acting: false }
const REACT: TubeFrame = { phase: 'react', step: 0, acting: false }

const cuso4Naoh: ReactionScene = {
  v: 1,
  start: { form: 'solution', color: 'blue', label: 'CuSO₄' },
  add: { form: 'solution', label: 'NaOH' },
  steps: [
    { trigger: 'mix', show: [{ kind: 'precipitate', color: 'blue', texture: 'gelatinous' }] },
  ],
}

describe('tubeView', () => {
  it('idle: осадка нет', () => {
    const v = tubeView(cuso4Naoh, IDLE)
    expect(v.precipitate).toBeNull()
    expect(v.liquid.visible).toBe(true)
  })

  it('react: осадок с цветом и текстурой', () => {
    const v = tubeView(cuso4Naoh, REACT)
    expect(v.precipitate?.texture).toBe('gelatinous')
    expect(v.precipitate?.color).toMatch(/^#/)
  })

  it('уровень жидкости и струя по фазам', () => {
    expect(tubeView(cuso4Naoh, IDLE).liquid.top).toBe(120)
    expect(tubeView(cuso4Naoh, { phase: 'pour', step: 0, acting: false }).stream?.visible).toBe(
      true,
    )
    expect(tubeView(cuso4Naoh, REACT).liquid.top).toBe(88)
  })

  it('окрашенный раствор меняет цвет целиком: Fe в CuSO₄', () => {
    const s: ReactionScene = {
      v: 1,
      start: { form: 'solution', color: 'blue', label: 'CuSO₄' },
      add: { form: 'metal', label: 'Fe' },
      steps: [
        {
          trigger: 'mix',
          show: [
            { kind: 'deposit', color: 'copper' },
            { kind: 'solution_color', to: 'pale_green' },
          ],
        },
      ],
    }
    const v = tubeView(s, REACT)
    expect(v.metal?.deposit).toMatch(/^#/)
    expect(v.tint).toBeNull()
    expect(v.liquid.color).not.toBe(tubeView(s, IDLE).liquid.color)
  })

  it('бесцветный раствор окрашивается подложкой (щёлочь + фенолфталеин)', () => {
    const s: ReactionScene = {
      v: 1,
      start: { form: 'solution', label: 'NaOH' },
      add: { form: 'solution', label: 'фенолфталеин' },
      steps: [{ trigger: 'mix', show: [{ kind: 'solution_color', to: '#d6336c' }] }],
    }
    expect(tubeView(s, REACT).tint).toBe('#d6336c')
  })

  it('газ с пробой и резким запахом', () => {
    const s: ReactionScene = {
      v: 1,
      start: { form: 'solution', label: '(NH₄)₂CO₃' },
      add: { form: 'solution', label: 'NaOH' },
      steps: [
        { trigger: 'mix', show: [{ kind: 'none' }] },
        { trigger: 'heat', show: [{ kind: 'gas', odor: 'pungent', probe: 'litmus_blue' }] },
      ],
    }
    const v = tubeView(s, { phase: 'react', step: 1, acting: false })
    expect(v.gas?.pungent).toBe(true)
    expect(v.probe).toBe('litmus_blue')
  })

  describe('шаг нагревания', () => {
    const s: ReactionScene = {
      v: 1,
      start: { form: 'solution', label: '(NH₄)₂CO₃' },
      add: { form: 'solution', label: 'NaOH' },
      steps: [
        { trigger: 'mix', show: [{ kind: 'none' }] },
        { trigger: 'heat', show: [{ kind: 'gas', odor: 'pungent' }] },
      ],
    }

    it('до шага нет пламени и газа', () => {
      const v = tubeView(s, REACT)
      expect(v.heating).toBe(false)
      expect(v.gas).toBeNull()
    })

    it('перед шагом: подпись «При нагревании», пламя, газа ещё нет', () => {
      const v = tubeView(s, { phase: 'react', step: 1, acting: true })
      expect(v.caption).toBe(HEAT_CAPTION)
      expect(HEAT_CAPTION).toBe('При нагревании')
      expect(v.heating).toBe(true)
      expect(v.gas).toBeNull()
    })

    it('на шаге: пламя и газ', () => {
      const v = tubeView(s, { phase: 'react', step: 1, acting: false })
      expect(v.heating).toBe(true)
      expect(v.gas).not.toBeNull()
      expect(v.caption).toBeNull()
    })
  })

  it('шаг на воздухе: подпись, потом осадок бурый', () => {
    const s: ReactionScene = {
      v: 1,
      start: { form: 'solution', label: 'FeSO₄' },
      add: { form: 'solution', label: 'NaOH' },
      steps: [
        {
          trigger: 'mix',
          show: [{ kind: 'precipitate', color: 'gray_green', texture: 'gelatinous' }],
        },
        { trigger: 'stand', show: [{ kind: 'precipitate_color', to: 'brown' }] },
      ],
    }
    const acting = tubeView(s, { phase: 'react', step: 1, acting: true })
    expect(acting.caption).toBe(STAND_CAPTION)
    const after = tubeView(s, { phase: 'react', step: 1, acting: false })
    expect(after.precipitate?.color).not.toBe(acting.precipitate?.color)
  })

  it('lastFrame — последний шаг; кадр за концом рисует последний шаг', () => {
    const two: ReactionScene = {
      ...cuso4Naoh,
      steps: [...cuso4Naoh.steps, { trigger: 'excess', show: [{ kind: 'none' }] }],
    }
    expect(lastFrame(two)).toEqual({ phase: 'react', step: 1, acting: false })
    expect(tubeView(two, { phase: 'react', step: 9, acting: false }).precipitate).not.toBeNull()
  })
})
