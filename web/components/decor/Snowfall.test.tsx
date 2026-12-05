import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { Snowfall } from './Snowfall'

function mockReducedMotion(reduce: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: reduce && query.includes('reduce'),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  )
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('Snowfall', () => {
  it('рисует декоративный canvas, скрытый от скринридеров', () => {
    mockReducedMotion(false)
    render(<Snowfall />)
    const canvas = screen.getByTestId('snowfall')
    expect(canvas.tagName).toBe('CANVAS')
    expect(canvas).toHaveAttribute('aria-hidden', 'true')
    expect(canvas).toHaveClass('x-snowfall')
  })

  it('при «уменьшить движение» снег не запускается', () => {
    mockReducedMotion(true)
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext')
    render(<Snowfall />)
    expect(getContext).not.toHaveBeenCalled()
    expect(screen.getByTestId('snowfall')).not.toHaveAttribute('data-ready')
  })
})
