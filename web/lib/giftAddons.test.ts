import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { GiftAddon } from '@ximi4ka-shop/shared/types/giftAddons'
import {
  EMPTY_GIFT_ADDONS,
  resetGiftAddonsCacheForTests,
  saveGiftAddons,
  selectedGiftAddons,
  useGiftAddons,
  useSelectedGiftAddons,
} from './giftAddons'

const apiMock = vi.hoisted(() => ({ getGiftAddons: vi.fn() }))
vi.mock('@/lib/api', () => ({ getGiftAddons: apiMock.getGiftAddons }))

const CARD: GiftAddon = { id: 'c1', slug: 'otkrytka', name: 'Открытка', priceRub: 50 }
const WRAP: GiftAddon = {
  id: 'w1',
  slug: 'podarochnaya-upakovka',
  name: 'Подарочная упаковка',
  priceRub: 200,
}

beforeEach(() => {
  window.localStorage.clear()
  resetGiftAddonsCacheForTests()
  apiMock.getGiftAddons.mockReset()
})

afterEach(() => {
  window.localStorage.clear()
})

describe('useGiftAddons: хранилище', () => {
  it('битый JSON в хранилище → EMPTY_GIFT_ADDONS', () => {
    window.localStorage.setItem('ximi4ka-shop-gift-addons', '{не json')
    const { result } = renderHook(() => useGiftAddons())
    expect(result.current[0]).toEqual(EMPTY_GIFT_ADDONS)
  })

  it('поля неверного типа приводятся к пустым значениям', () => {
    window.localStorage.setItem(
      'ximi4ka-shop-gift-addons',
      JSON.stringify({ card: 'да', wrap: true, message: 5 }),
    )
    const { result } = renderHook(() => useGiftAddons())
    expect(result.current[0]).toEqual({ card: false, wrap: true, message: '' })
  })

  it('сохранение обновляет состояние, null очищает', () => {
    const { result } = renderHook(() => useGiftAddons())
    act(() => saveGiftAddons({ card: true, wrap: false, message: 'С праздником!' }))
    expect(result.current[0]).toEqual({ card: true, wrap: false, message: 'С праздником!' })
    act(() => saveGiftAddons(null))
    expect(result.current[0]).toEqual(EMPTY_GIFT_ADDONS)
    expect(window.localStorage.getItem('ximi4ka-shop-gift-addons')).toBeNull()
  })
})

describe('selectedGiftAddons', () => {
  it('пропускает недоступные', () => {
    expect(selectedGiftAddons({ card: true, wrap: true, message: '' }, [WRAP])).toEqual([WRAP])
  })

  it('пока api не ответил — ничего не выбрано', () => {
    expect(selectedGiftAddons({ card: true, wrap: true, message: '' }, null)).toEqual([])
  })

  it('порядок — как в ответе api, неотмеченные не попадают', () => {
    expect(selectedGiftAddons({ card: true, wrap: false, message: '' }, [CARD, WRAP])).toEqual([
      CARD,
    ])
  })
})

describe('useSelectedGiftAddons', () => {
  it('сумма добавок и текст открытки', async () => {
    apiMock.getGiftAddons.mockResolvedValue([CARD, WRAP])
    window.localStorage.setItem(
      'ximi4ka-shop-gift-addons',
      JSON.stringify({ card: true, wrap: true, message: '  С Новым годом!  ' }),
    )
    const { result } = renderHook(() => useSelectedGiftAddons())
    await waitFor(() => expect(result.current.addonsRub).toBe(250))
    expect(result.current.selected).toEqual([CARD, WRAP])
    expect(result.current.giftMessage).toBe('С Новым годом!')
  })

  it('текст без отмеченной открытки не уходит', async () => {
    apiMock.getGiftAddons.mockResolvedValue([CARD, WRAP])
    window.localStorage.setItem(
      'ximi4ka-shop-gift-addons',
      JSON.stringify({ card: false, wrap: true, message: 'забытый текст' }),
    )
    const { result } = renderHook(() => useSelectedGiftAddons())
    await waitFor(() => expect(result.current.addonsRub).toBe(200))
    expect(result.current.giftMessage).toBeUndefined()
  })

  it('открытка снята с продажи — текст не уходит, суммы нет', async () => {
    apiMock.getGiftAddons.mockResolvedValue([WRAP])
    window.localStorage.setItem(
      'ximi4ka-shop-gift-addons',
      JSON.stringify({ card: true, wrap: false, message: 'текст' }),
    )
    const { result } = renderHook(() => useSelectedGiftAddons())
    await waitFor(() => expect(apiMock.getGiftAddons).toHaveBeenCalled())
    await act(async () => {})
    expect(result.current.selected).toEqual([])
    expect(result.current.addonsRub).toBe(0)
    expect(result.current.giftMessage).toBeUndefined()
  })

  it('пустой или из одних пробелов текст — undefined', async () => {
    apiMock.getGiftAddons.mockResolvedValue([CARD])
    window.localStorage.setItem(
      'ximi4ka-shop-gift-addons',
      JSON.stringify({ card: true, wrap: false, message: '   \n ' }),
    )
    const { result } = renderHook(() => useSelectedGiftAddons())
    await waitFor(() => expect(result.current.addonsRub).toBe(50))
    expect(result.current.giftMessage).toBeUndefined()
  })

  it('ошибка api → добавок нет, хранилище не стирается', async () => {
    apiMock.getGiftAddons.mockRejectedValue(new Error('500'))
    window.localStorage.setItem(
      'ximi4ka-shop-gift-addons',
      JSON.stringify({ card: true, wrap: true, message: '' }),
    )
    const { result } = renderHook(() => useSelectedGiftAddons())
    await waitFor(() => expect(apiMock.getGiftAddons).toHaveBeenCalled())
    await act(async () => {})
    expect(result.current.addonsRub).toBe(0)
    expect(window.localStorage.getItem('ximi4ka-shop-gift-addons')).not.toBeNull()
  })

  it('один запрос на несколько потребителей; enabled=false не запрашивает', async () => {
    apiMock.getGiftAddons.mockResolvedValue([CARD])
    renderHook(() => useSelectedGiftAddons(false))
    await act(async () => {})
    expect(apiMock.getGiftAddons).not.toHaveBeenCalled()
    const a = renderHook(() => useSelectedGiftAddons())
    const b = renderHook(() => useSelectedGiftAddons())
    await act(async () => {})
    expect(apiMock.getGiftAddons).toHaveBeenCalledTimes(1)
    a.unmount()
    b.unmount()
  })
})
