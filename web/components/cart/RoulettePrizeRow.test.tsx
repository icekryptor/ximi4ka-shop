import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import type { RouletteMe, RouletteSpinView } from '@ximi4ka-shop/shared/types/roulette'
import { SUPPORT_URL } from '@/lib/contacts'
import { RoulettePrizeRow, prizeRowState } from './RoulettePrizeRow'

const meMock = vi.hoisted(() => ({ me: null as RouletteMe | null }))
vi.mock('@/lib/useRouletteMe', () => ({
  useRouletteMe: () => ({ me: meMock.me, setSpin: vi.fn(), refresh: vi.fn() }),
}))
vi.mock('next/navigation', () => ({ usePathname: () => '/cart' }))

const NOW = Date.parse('2026-12-02T12:00:00Z')
const FUTURE = '2026-12-09T12:00:00Z'
const PAST = '2026-12-01T12:00:00Z'

const spin: RouletteSpinView = {
  reel: [],
  winIndex: 44,
  prize: { slug: 'tri-kisloti', name: 'Три кислоты', imageUrl: null, tier: 'rare' },
  expiresAt: FUTURE,
  claimed: false,
  attachedToAccount: true,
  available: true,
}
const anon: RouletteSpinView = { ...spin, attachedToAccount: false }

function setMe(s: RouletteSpinView | null, rouletteEnabled = true) {
  meMock.me = { rouletteEnabled, spin: s }
}

function setSignedInCookie(on: boolean) {
  document.cookie = on
    ? 'ximi4ka_customer_csrf=x; path=/'
    : 'ximi4ka_customer_csrf=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT'
}

beforeEach(() => {
  meMock.me = null
  setSignedInCookie(false)
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  setSignedInCookie(false)
})

describe('prizeRowState', () => {
  it('нет спина или приз уже забран — ничего', () => {
    expect(prizeRowState(null, 5000, NOW)).toEqual({ kind: 'none' })
    expect(prizeRowState({ ...spin, claimed: true }, 5000, NOW)).toEqual({ kind: 'none' })
  })

  it('не вошёл, спин не на аккаунте — войти', () => {
    expect(prizeRowState(anon, 5000, NOW)).toEqual({ kind: 'login' })
  })

  it('спин на аккаунте решает, а не cookie: привязан — «войдите» не зовёт', () => {
    expect(prizeRowState(spin, 5000, NOW)).toEqual({ kind: 'ready' })
  })

  it('спин не на аккаунте — войти, даже если cookie входа есть', () => {
    expect(prizeRowState(anon, 5000, NOW)).toEqual({ kind: 'login' })
  })

  it('битая дата срока — истёк', () => {
    expect(prizeRowState({ ...spin, expiresAt: 'not-a-date' }, 5000, NOW)).toEqual({
      kind: 'expired',
    })
  })

  it('ниже порога — сколько добавить, от порога — готов', () => {
    expect(prizeRowState(spin, 2500, NOW)).toEqual({ kind: 'add', remainingRub: 500 })
    expect(prizeRowState(spin, 2999, NOW)).toEqual({ kind: 'add', remainingRub: 1 })
    expect(prizeRowState(spin, 3000, NOW)).toEqual({ kind: 'ready' })
  })

  it('истёк — истёк, раньше проверок суммы и входа', () => {
    expect(prizeRowState({ ...anon, expiresAt: PAST }, 100, NOW)).toEqual({
      kind: 'expired',
    })
    expect(prizeRowState({ ...spin, expiresAt: new Date(NOW).toISOString() }, 5000, NOW)).toEqual({
      kind: 'expired',
    })
  })

  it('товара приза нет в наличии', () => {
    expect(prizeRowState({ ...spin, available: false }, 5000, NOW)).toEqual({
      kind: 'out_of_stock',
    })
  })
})

describe('RoulettePrizeRow', () => {
  it('нет ответа /me или спина — строки нет', () => {
    const { container, rerender } = render(<RoulettePrizeRow totalRub={5000} />)
    expect(container).toBeEmptyDOMElement()
    setMe(null)
    rerender(<RoulettePrizeRow totalRub={5000} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('ниже порога: «🎰 Ваш приз: X — добавьте ещё 500 ₽» и точка редкости', () => {
    setMe(spin)
    render(<RoulettePrizeRow totalRub={2500} />)
    const row = screen.getByTestId('roulette-prize-row')
    expect(row).toHaveTextContent(/^🎰 Ваш приз: Три кислоты — добавьте ещё 500\s*₽$/)
    const dot = row.querySelector<HTMLElement>('[data-tier-dot]')
    expect(dot?.dataset.tierDot).toBe('rare')
    expect(dot?.className).toContain('bg-[var(--x-tier-rare)]')
  })

  it('от порога: «🎰 Приз X будет в заказе»', () => {
    setMe(spin)
    render(<RoulettePrizeRow totalRub={3000} />)
    expect(screen.getByTestId('roulette-prize-row')).toHaveTextContent(
      '🎰 Приз Три кислоты будет в заказе',
    )
  })

  it('не вошёл: «Войдите, чтобы забрать приз» ведёт на вход с возвратом в корзину', () => {
    setMe(anon)
    render(<RoulettePrizeRow totalRub={5000} />)
    const link = screen.getByRole('link', { name: 'Войдите, чтобы забрать приз' })
    expect(link).toHaveAttribute('href', '/account/login?next=%2Fcart')
  })

  it('строка входа называет приз: «🎰 Войдите, чтобы забрать приз: X»', () => {
    setMe(anon)
    render(<RoulettePrizeRow totalRub={5000} />)
    expect(screen.getByTestId('roulette-prize-row')).toHaveTextContent(
      '🎰 Войдите, чтобы забрать приз: Три кислоты',
    )
  })

  it('cookie входа есть, но спин не на аккаунте — ссылка «Войдите», «будет в заказе» не обещаем', () => {
    setSignedInCookie(true)
    setMe(anon)
    render(<RoulettePrizeRow totalRub={5000} />)
    expect(screen.getByRole('link', { name: 'Войдите, чтобы забрать приз' })).toHaveAttribute(
      'href',
      '/account/login?next=%2Fcart',
    )
    expect(screen.getByTestId('roulette-prize-row')).not.toHaveTextContent('будет в заказе')
  })

  it('cookie входа нет, но спин на аккаунте — «будет в заказе», не «войдите»', () => {
    setMe(spin)
    render(<RoulettePrizeRow totalRub={5000} />)
    const row = screen.getByTestId('roulette-prize-row')
    expect(row).toHaveTextContent('будет в заказе')
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })

  it('истёк: «Приз истёк»', () => {
    setMe({ ...spin, expiresAt: PAST })
    render(<RoulettePrizeRow totalRub={5000} />)
    expect(screen.getByTestId('roulette-prize-row')).toHaveTextContent('Приз истёк')
  })

  it('закончился на складе: текст и ссылка «напишите нам» на поддержку', () => {
    setMe({ ...spin, available: false })
    render(<RoulettePrizeRow totalRub={5000} />)
    expect(screen.getByTestId('roulette-prize-row')).toHaveTextContent(
      'Приз закончился на складе — напишите нам',
    )
    expect(screen.getByRole('link', { name: 'напишите нам' })).toHaveAttribute('href', SUPPORT_URL)
  })

  it('приз уже забран заказом — строки нет', () => {
    setMe({ ...spin, claimed: true })
    const { container } = render(<RoulettePrizeRow totalRub={5000} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('рулетка выключена, приз активен — строка есть', () => {
    setMe(spin, false)
    render(<RoulettePrizeRow totalRub={2500} />)
    expect(screen.getByTestId('roulette-prize-row')).toHaveTextContent('добавьте ещё')
  })

  it('оформлена в системе 2026: стекло, радиус card, без lj-цветов и hex', () => {
    setMe(spin)
    render(<RoulettePrizeRow totalRub={2500} />)
    const cls = screen.getByTestId('roulette-prize-row').className
    expect(cls).toContain('x-glass x-glass-frost')
    expect(cls).toContain('rounded-[var(--x-radius-card)]')
    expect(cls).toContain('border-[var(--x-line)]')
    expect(cls).not.toMatch(/color-lj|#[0-9a-f]{3,6}|rounded-\[\d/i)
  })
})
