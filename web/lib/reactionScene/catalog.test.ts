import { describe, expect, it } from 'vitest'
import { REACTION_SCENES } from './catalog'
import { isScene } from './scene'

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
})
