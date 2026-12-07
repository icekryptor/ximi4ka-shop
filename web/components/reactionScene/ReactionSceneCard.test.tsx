import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { renderToString } from 'react-dom/server'
import type { ReactionScene } from '@/lib/reactionScene/scene'
import { ReactionSceneCard } from './ReactionSceneCard'

const twoStep: ReactionScene = {
  v: 1,
  start: { form: 'solution', label: '(NH₄)₂CO₃' },
  add: { form: 'solution', label: 'NaOH' },
  steps: [
    { trigger: 'mix', show: [{ kind: 'none' }] },
    { trigger: 'heat', show: [{ kind: 'gas', odor: 'pungent', probe: 'litmus_blue' }] },
  ],
}
const oneStep: ReactionScene = {
  v: 1,
  start: { form: 'solution', color: 'blue', label: 'CuSO₄' },
  add: { form: 'solution', label: 'NaOH' },
  steps: [
    { trigger: 'mix', show: [{ kind: 'precipitate', color: 'blue', texture: 'gelatinous' }] },
  ],
}
const items = [
  { scene: oneStep, caption: 'Выпадает голубой осадок.' },
  { scene: twoStep, caption: 'При нагревании появляется резкий запах.' },
]

const tubes = (c: HTMLElement) => Array.from(c.querySelectorAll('svg[data-phase]'))

function stubMatchMedia(reduce: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((q: string) => ({ matches: reduce && q.includes('reduce'), media: q })),
  )
}

let ioCallback: IntersectionObserverCallback | null = null
class ControlledIO {
  constructor(cb: IntersectionObserverCallback) {
    ioCallback = cb
  }
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return []
  }
}
const viewport = (isIntersecting: boolean) => () =>
  act(() => {
    ioCallback?.([{ isIntersecting } as IntersectionObserverEntry], {} as IntersectionObserver)
  })
const enterViewport = viewport(true)
const leaveViewport = viewport(false)

beforeEach(() => {
  vi.useFakeTimers()
  ioCallback = null
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('ReactionSceneCard', () => {
  it('серверный HTML: рамка, заголовок, подписи и aria-label = подпись', () => {
    const html = renderToString(<ReactionSceneCard title="Как щёлочь осаждает" items={items} />)
    expect(html).toContain('<figure')
    expect(html).toContain('Как щёлочь осаждает')
    for (const it of items) {
      expect(html).toContain(it.caption)
      expect(html).toContain(`aria-label="${it.caption}"`)
    }
    expect(html).toContain('CuSO₄')
    expect(html).toContain('NaOH')
  })

  it('до попадания в зону видимости пробирки стоят, после — проигрываются', () => {
    stubMatchMedia(false)
    vi.stubGlobal('IntersectionObserver', ControlledIO)
    const { container } = render(<ReactionSceneCard title="T" items={items} />)
    act(() => vi.advanceTimersByTime(5000))
    expect(tubes(container).map((t) => t.getAttribute('data-phase'))).toEqual(['idle', 'idle'])
    enterViewport()
    act(() => vi.advanceTimersByTime(5000))
    expect(tubes(container).map((t) => t.getAttribute('data-phase'))).toEqual(['react', 'react'])
    expect(tubes(container)[1].getAttribute('data-step')).toBe('1')
  })

  it('prefers-reduced-motion: сразу итог, без таймеров', () => {
    stubMatchMedia(true)
    vi.stubGlobal('IntersectionObserver', undefined)
    const { container } = render(<ReactionSceneCard title="T" items={items} />)
    expect(vi.getTimerCount()).toBe(0)
    const t = tubes(container)
    expect(t[0].getAttribute('data-phase')).toBe('react')
    expect(t[1].getAttribute('data-step')).toBe('1')
  })

  it('без IntersectionObserver проигрывается сразу', () => {
    stubMatchMedia(false)
    vi.stubGlobal('IntersectionObserver', undefined)
    const { container } = render(<ReactionSceneCard title="T" items={items} />)
    act(() => vi.advanceTimersByTime(5000))
    expect(tubes(container)[0].getAttribute('data-phase')).toBe('react')
  })

  it('«Повторить» возвращает пробирки в начало и проигрывает снова', () => {
    stubMatchMedia(false)
    vi.stubGlobal('IntersectionObserver', undefined)
    const { container } = render(<ReactionSceneCard title="T" items={items} />)
    act(() => vi.advanceTimersByTime(5000))
    fireEvent.click(screen.getByRole('button', { name: 'Повторить' }))
    expect(tubes(container)[0].getAttribute('data-phase')).toBe('idle')
    act(() => vi.advanceTimersByTime(5000))
    expect(tubes(container)[0].getAttribute('data-phase')).toBe('react')
  })

  it('заголовок опыта — подпись фигуры (figcaption)', () => {
    const { container } = render(<ReactionSceneCard title="Как щёлочь осаждает" items={items} />)
    expect(container.querySelector('figure > figcaption')?.textContent).toContain(
      'Как щёлочь осаждает',
    )
  })

  it('видимая подпись итога не читается второй раз: её озвучивает aria-label пробирки', () => {
    stubMatchMedia(false)
    vi.stubGlobal('IntersectionObserver', ControlledIO)
    render(<ReactionSceneCard title="T" items={items} />)
    for (const it of items) {
      expect(screen.getByRole('img', { name: it.caption })).toBeTruthy()
      expect(screen.getByText(it.caption).closest('[aria-hidden="true"]')).not.toBeNull()
    }
  })

  it('при prefers-reduced-motion кнопки «Повторить» нет — повторять нечего', () => {
    stubMatchMedia(true)
    vi.stubGlobal('IntersectionObserver', undefined)
    render(<ReactionSceneCard title="T" items={items} />)
    expect(screen.queryByRole('button', { name: 'Повторить' })).toBeNull()
  })

  it('карточка ушла с экрана — анимации на паузе, вернулась — снова идут', () => {
    stubMatchMedia(false)
    vi.stubGlobal('IntersectionObserver', ControlledIO)
    const { container } = render(<ReactionSceneCard title="T" items={items} />)
    const fig = container.querySelector('figure')!
    enterViewport()
    expect(fig.hasAttribute('data-paused')).toBe(false)
    leaveViewport()
    expect(fig.getAttribute('data-paused')).toBe('true')
    enterViewport()
    expect(fig.hasAttribute('data-paused')).toBe(false)
  })
})
