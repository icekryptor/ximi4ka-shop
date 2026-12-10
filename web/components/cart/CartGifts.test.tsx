import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { RouletteMe, RouletteSpinView } from '@ximi4ka-shop/shared/types/roulette'
import { CartGifts } from './CartGifts'
import { saveGiftMode } from '@/lib/gift'

const meMock = vi.hoisted(() => ({ me: null as RouletteMe | null }))
vi.mock('@/lib/useRouletteMe', () => ({
  useRouletteMe: () => ({ me: meMock.me, setSpin: vi.fn(), refresh: vi.fn() }),
}))
vi.mock('next/navigation', () => ({ usePathname: () => '/cart' }))
// Плашка реактива проверена своими тестами; здесь важно только, показана ли она.
vi.mock('./GiftBanner', () => ({
  GiftBanner: () => <div data-testid="gift-banner" />,
}))

const NOW = Date.parse('2026-12-10T12:00:00Z')

const spin: RouletteSpinView = {
  reel: [],
  winIndex: 44,
  prize: { slug: 'tri-kisloti', name: 'Три кислоты', imageUrl: null, tier: 'rare' },
  expiresAt: '2026-12-15T12:00:00Z',
  claimed: false,
  attachedToAccount: true,
  available: true,
}

beforeEach(() => {
  meMock.me = null
  window.localStorage.clear()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('CartGifts', () => {
  it('приза нет — как раньше: плашка реактива, без выбора', () => {
    render(<CartGifts totalRub={3500} />)
    expect(screen.getByTestId('gift-banner')).toBeTruthy()
    expect(screen.queryByTestId('gift-or-prize')).toBeNull()
  })

  it('приз ещё не готов (мало в корзине) — плашка реактива и строка приза, без выбора', () => {
    meMock.me = { rouletteEnabled: true, spin }
    render(<CartGifts totalRub={2500} />)
    expect(screen.getByTestId('gift-banner')).toBeTruthy()
    expect(screen.getByTestId('roulette-prize-row').getAttribute('data-state')).toBe('add')
    expect(screen.queryByTestId('gift-or-prize')).toBeNull()
  })

  it('приз готов — выбор из двух, по умолчанию приз; реактивов и строки приза нет', () => {
    meMock.me = { rouletteEnabled: true, spin }
    render(<CartGifts totalRub={3500} />)
    const group = screen.getByTestId('gift-or-prize')
    expect(group.getAttribute('data-mode')).toBe('roulette')
    const radios = within(group).getAllByRole('radio') as HTMLInputElement[]
    expect(radios.map((r) => [r.value, r.checked])).toEqual([
      ['roulette', true],
      ['gift', false],
    ])
    expect(group.textContent).toContain('Три кислоты')
    expect(screen.queryByTestId('gift-banner')).toBeNull()
    expect(screen.queryByTestId('roulette-prize-row')).toBeNull()
    expect(screen.queryByTestId('prize-kept-hint')).toBeNull()
  })

  it('выбрал реактив — плашка реактивов и подсказка, что приз сохранится до срока', () => {
    meMock.me = { rouletteEnabled: true, spin }
    render(<CartGifts totalRub={3500} />)
    fireEvent.click(screen.getByRole('radio', { name: /Реактив/ }))

    expect(screen.getByTestId('gift-or-prize').getAttribute('data-mode')).toBe('gift')
    expect(screen.getByTestId('gift-banner')).toBeTruthy()
    expect(screen.getByTestId('prize-kept-hint').textContent).toContain('до 15 декабря')
    expect(window.localStorage.getItem('ximi4ka-shop-gift-mode')).toBe('gift')
  })

  it('вернул приз — плашка реактивов скрывается', () => {
    meMock.me = { rouletteEnabled: true, spin }
    act(() => saveGiftMode('gift'))
    render(<CartGifts totalRub={3500} />)
    expect(screen.getByTestId('gift-banner')).toBeTruthy()

    fireEvent.click(screen.getByRole('radio', { name: /Приз рулетки/ }))
    expect(screen.queryByTestId('gift-banner')).toBeNull()
    expect(screen.getByTestId('gift-or-prize').getAttribute('data-mode')).toBe('roulette')
  })

  it('спин не на аккаунте — выбора нет, строка зовёт войти', () => {
    meMock.me = { rouletteEnabled: true, spin: { ...spin, attachedToAccount: false } }
    render(<CartGifts totalRub={3500} />)
    expect(screen.queryByTestId('gift-or-prize')).toBeNull()
    expect(screen.getByTestId('roulette-prize-row').getAttribute('data-state')).toBe('login')
  })
})

describe('CartGifts: выбранный реактив и приз', () => {
  it('приз готов и выбран — сохранённый реактив сбрасывается, чекаут его не пошлёт', () => {
    meMock.me = { rouletteEnabled: true, spin }
    window.localStorage.setItem(
      'ximi4ka-shop-gift',
      JSON.stringify({ productId: 'p1', slug: 'iodat-kaliya', name: 'Йодат калия' }),
    )
    render(<CartGifts totalRub={3500} />)
    expect(window.localStorage.getItem('ximi4ka-shop-gift')).toBeNull()
  })

  it('выбран реактив — сохранённый реактив остаётся', () => {
    meMock.me = { rouletteEnabled: true, spin }
    window.localStorage.setItem('ximi4ka-shop-gift-mode', 'gift')
    window.localStorage.setItem(
      'ximi4ka-shop-gift',
      JSON.stringify({ productId: 'p1', slug: 'iodat-kaliya', name: 'Йодат калия' }),
    )
    render(<CartGifts totalRub={3500} />)
    expect(window.localStorage.getItem('ximi4ka-shop-gift')).not.toBeNull()
  })
})
