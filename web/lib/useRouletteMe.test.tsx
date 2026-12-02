import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { RouletteMe, RouletteSpinView } from '@ximi4ka-shop/shared/types/roulette'

const api = vi.hoisted(() => ({ getRouletteMe: vi.fn() }))
const account = vi.hoisted(() => ({ attachRoulette: vi.fn() }))
vi.mock('@/lib/api', () => api)
vi.mock('@/lib/accountApi', () => account)

import { OPEN_CART_EVENT } from './cart'
import { resetRouletteMeCache, useRouletteMe } from './useRouletteMe'

function spin(over: Partial<RouletteSpinView> = {}): RouletteSpinView {
  return {
    reel: [],
    winIndex: 44,
    prize: { slug: 'tri-kisloti', name: 'Три кислоты', imageUrl: null, tier: 'rare' },
    expiresAt: '2026-12-09T12:00:00.000Z',
    claimed: false,
    attachedToAccount: false,
    available: true,
    ...over,
  }
}

const me = (s: RouletteSpinView | null): RouletteMe => ({ rouletteEnabled: true, spin: s })

function signIn() {
  document.cookie = 'ximi4ka_customer_csrf=abc; path=/'
}

beforeEach(() => {
  resetRouletteMeCache()
  api.getRouletteMe.mockReset()
  account.attachRoulette.mockReset()
  document.cookie = 'ximi4ka_customer_csrf=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/'
})

describe('useRouletteMe', () => {
  it('до ответа me = null, затем приходит ответ api', async () => {
    api.getRouletteMe.mockResolvedValue(me(null))
    const { result } = renderHook(() => useRouletteMe())
    expect(result.current.me).toBeNull()
    await waitFor(() => expect(result.current.me).toEqual(me(null)))
  })

  it('два потребителя — один запрос', async () => {
    api.getRouletteMe.mockResolvedValue(me(spin()))
    const a = renderHook(() => useRouletteMe())
    const b = renderHook(() => useRouletteMe())
    await waitFor(() => expect(a.result.current.me?.spin?.prize.slug).toBe('tri-kisloti'))
    await waitFor(() => expect(b.result.current.me?.spin?.prize.slug).toBe('tri-kisloti'))
    expect(api.getRouletteMe).toHaveBeenCalledTimes(1)
  })

  it('потребитель, смонтированный позже, берёт кеш без нового запроса', async () => {
    api.getRouletteMe.mockResolvedValue(me(null))
    const a = renderHook(() => useRouletteMe())
    await waitFor(() => expect(a.result.current.me).not.toBeNull())
    const b = renderHook(() => useRouletteMe())
    expect(b.result.current.me).toEqual(me(null))
    expect(api.getRouletteMe).toHaveBeenCalledTimes(1)
  })

  it('OPEN_CART_EVENT перечитывает /me (один запрос на всех)', async () => {
    api.getRouletteMe.mockResolvedValueOnce(me(null))
    const a = renderHook(() => useRouletteMe())
    const b = renderHook(() => useRouletteMe())
    await waitFor(() => expect(a.result.current.me).not.toBeNull())
    api.getRouletteMe.mockResolvedValueOnce(me(spin()))
    act(() => {
      window.dispatchEvent(new CustomEvent(OPEN_CART_EVENT))
    })
    await waitFor(() => expect(a.result.current.me?.spin).not.toBeNull())
    expect(b.result.current.me?.spin).not.toBeNull()
    expect(api.getRouletteMe).toHaveBeenCalledTimes(2)
  })

  it('refreshOnMount перечитывает /me при заполненном кеше (вход после сборки корзины)', async () => {
    api.getRouletteMe.mockResolvedValueOnce(me(null))
    const first = renderHook(() => useRouletteMe())
    await waitFor(() => expect(first.result.current.me).not.toBeNull())
    api.getRouletteMe.mockResolvedValueOnce(me(spin({ attachedToAccount: true })))
    const cart = renderHook(() => useRouletteMe({ refreshOnMount: true }))
    await waitFor(() => expect(cart.result.current.me?.spin?.attachedToAccount).toBe(true))
    expect(api.getRouletteMe).toHaveBeenCalledTimes(2)
  })

  it('вошёл, спин не привязан — attach один раз, спин заменён ответом', async () => {
    signIn()
    api.getRouletteMe.mockResolvedValue(me(spin()))
    account.attachRoulette.mockResolvedValue(spin({ attachedToAccount: true }))
    const { result } = renderHook(() => useRouletteMe())
    await waitFor(() => expect(result.current.me?.spin?.attachedToAccount).toBe(true))
    expect(account.attachRoulette).toHaveBeenCalledTimes(1)

    // тот же спин пришёл снова непривязанным — повторно не привязываем
    account.attachRoulette.mockClear()
    await act(async () => {
      await result.current.refresh()
    })
    expect(account.attachRoulette).not.toHaveBeenCalled()
  })

  it('гость или уже привязанный спин — attach не зовётся', async () => {
    api.getRouletteMe.mockResolvedValue(me(spin()))
    const guest = renderHook(() => useRouletteMe())
    await waitFor(() => expect(guest.result.current.me).not.toBeNull())
    expect(account.attachRoulette).not.toHaveBeenCalled()

    resetRouletteMeCache()
    signIn()
    api.getRouletteMe.mockResolvedValue(me(spin({ attachedToAccount: true })))
    const attached = renderHook(() => useRouletteMe())
    await waitFor(() => expect(attached.result.current.me?.spin?.attachedToAccount).toBe(true))
    expect(account.attachRoulette).not.toHaveBeenCalled()
  })

  it('attach вернул null или упал — спин остаётся как был, без исключения', async () => {
    signIn()
    api.getRouletteMe.mockResolvedValue(me(spin()))
    account.attachRoulette.mockRejectedValue(new Error('down'))
    const { result } = renderHook(() => useRouletteMe())
    await waitFor(() => expect(account.attachRoulette).toHaveBeenCalledTimes(1))
    await act(async () => {})
    expect(result.current.me?.spin?.attachedToAccount).toBe(false)
  })

  it('setSpin кладёт спин в общий кеш для всех потребителей', async () => {
    api.getRouletteMe.mockResolvedValue(me(null))
    const a = renderHook(() => useRouletteMe())
    const b = renderHook(() => useRouletteMe())
    await waitFor(() => expect(a.result.current.me).not.toBeNull())
    act(() => a.result.current.setSpin(spin()))
    expect(b.result.current.me?.spin?.prize.slug).toBe('tri-kisloti')
    expect(b.result.current.me?.rouletteEnabled).toBe(true)
  })

  it('api недоступен — me null, без исключения; следующий потребитель пробует снова', async () => {
    api.getRouletteMe.mockRejectedValueOnce(new Error('down'))
    const a = renderHook(() => useRouletteMe())
    await act(async () => {})
    expect(a.result.current.me).toBeNull()
    api.getRouletteMe.mockResolvedValueOnce(me(null))
    const b = renderHook(() => useRouletteMe())
    await waitFor(() => expect(b.result.current.me).toEqual(me(null)))
  })

  it('неудачный повторный запрос оставляет прежний ответ в кеше', async () => {
    api.getRouletteMe.mockResolvedValueOnce(me(spin()))
    const { result } = renderHook(() => useRouletteMe())
    await waitFor(() => expect(result.current.me?.spin?.prize.slug).toBe('tri-kisloti'))

    api.getRouletteMe.mockRejectedValueOnce(new Error('down'))
    await act(async () => {
      await result.current.refresh()
    })

    expect(result.current.me).toEqual(me(spin()))
  })

  it('ответ /me, ушедший до setSpin, не затирает свежий спин', async () => {
    api.getRouletteMe.mockResolvedValueOnce(me(null))
    const { result } = renderHook(() => useRouletteMe())
    await waitFor(() => expect(result.current.me).toEqual(me(null)))

    let answer!: (value: RouletteMe) => void
    api.getRouletteMe.mockImplementationOnce(
      () =>
        new Promise<RouletteMe>((resolve) => {
          answer = resolve
        }),
    )
    let stale!: Promise<void>
    act(() => {
      stale = result.current.refresh()
    })
    act(() => result.current.setSpin(spin()))
    await act(async () => {
      answer(me(null))
      await stale
    })

    expect(result.current.me?.spin?.prize.slug).toBe('tri-kisloti')
  })
})
