import { describe, it, expect, vi } from 'vitest'

vi.mock('next/navigation', () => ({
  permanentRedirect: (to: string) => {
    throw new Error(`redirect:${to}`)
  },
}))

import SalePage from './page'

describe('/sale', () => {
  it('навсегда перенаправляет в наборы', () => {
    expect(() => SalePage()).toThrow('redirect:/categories/kits')
  })
})
