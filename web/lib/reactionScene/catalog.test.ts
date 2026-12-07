import { describe, expect, it } from 'vitest'
import { REACTION_SCENES } from './catalog'
import { isScene } from './scene'
import { lastFrame, PALE_LIQUID, tubeView } from './tubeView'

const IDLE = { phase: 'idle', step: 0, acting: false } as const

describe('REACTION_SCENES', () => {
  it.each(Object.entries(REACTION_SCENES))(
    '%s — валидная сцена с заголовком и подписью',
    (_, s) => {
      expect(isScene(s.scene)).toBe(true)
      expect(s.caption.trim().length).toBeGreaterThan(10)
      expect(s.caption.trim()).toMatch(/[.!]$/)
    },
  )

  it('id в нижнем регистре через дефис', () => {
    for (const id of Object.keys(REACTION_SCENES)) expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/)
  })

  // До того как что-то налили, бесцветный раствор в пробирке не может быть
  // цвета добавляемого реактива (HNO₃ не бывает фиолетовой до лакмуса).
  it.each(Object.entries(REACTION_SCENES))('%s — до опыта бесцветный раствор бледный', (_, s) => {
    const { start } = s.scene
    if (start.form !== 'solution' || start.color) return
    expect(tubeView(s.scene, IDLE).liquid.color).toBe(PALE_LIQUID)
  })

  // Сцена, итог которой — смена окраски раствора, должна показать эту смену:
  // видимый цвет жидкости в конце отличается от исходного.
  it.each(Object.entries(REACTION_SCENES))('%s — смена окраски видна в итоге', (_, s) => {
    const changes = s.scene.steps.some((st) => st.show.some((o) => o.kind === 'solution_color'))
    if (!changes) return
    const before = tubeView(s.scene, IDLE).liquid.color.toLowerCase()
    const end = tubeView(s.scene, lastFrame(s.scene))
    expect((end.tint ?? end.liquid.color).toLowerCase()).not.toBe(before)
  })
})
