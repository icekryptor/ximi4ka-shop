import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { CartDrawer } from './CartDrawer'
import { OPEN_CART_EVENT, loadCart, saveCart, type CartItem } from '@/lib/cart'
import { setMetrikaCounterId } from '@/lib/metrika'

import { resetPublicYandexPayCacheForTests } from '@/lib/yandexPay'
import { resetGiftAddonsCacheForTests, saveGiftAddons } from '@/lib/giftAddons'

vi.mock('next/script', () => ({ default: () => null }))

const settingsMock = vi.hoisted(() => ({ yandexPay: null as unknown }))
const addonsMock = vi.hoisted(() => ({
  list: [] as Array<{ id: string; slug: string; name: string; priceRub: number }>,
}))

const GIFT_PRODUCTS: Record<string, string> = {
  'azotnaya-kislota-10': 'Азотная кислота',
  'gidroksid-natriya': 'Гидроксид натрия',
  'iodat-kaliya': 'Йодат калия',
  'sernaya-kislota': 'Серная кислота',
}

// Реактивы-подарки отдаём, остальное — как при недоступном api.
vi.mock('@/lib/api', async (importActual) => ({
  ...(await importActual<typeof import('@/lib/api')>()),
  getPublicSettings: async () => ({ yandexPay: settingsMock.yandexPay }),
  getGiftAddons: async () => addonsMock.list,
  getPublishedProduct: async (slug: string) => {
    const name = GIFT_PRODUCTS[slug]
    if (!name) throw new Error('not found')
    return { id: `id-${slug}`, slug, name, isPublished: true, stockStatus: 'in_stock' }
  },
}))

const mockPrefetch = vi.fn()

vi.mock('next/navigation', () => ({
  useRouter: () => ({ prefetch: mockPrefetch }),
  usePathname: () => '/',
}))

const rouletteMock = vi.hoisted(() => ({
  me: null as import('@ximi4ka-shop/shared/types/roulette').RouletteMe | null,
}))
vi.mock('@/lib/useRouletteMe', () => ({
  useRouletteMe: () => ({ me: rouletteMock.me, setSpin: vi.fn(), refresh: vi.fn() }),
}))

const PRIZE_SPIN = {
  reel: [],
  winIndex: 44,
  prize: { slug: 'tri-kisloti', name: 'Три кислоты', imageUrl: null, tier: 'rare' as const },
  expiresAt: new Date(Date.now() + 5 * 24 * 3600 * 1000).toISOString(),
  claimed: false,
  attachedToAccount: true,
  available: true,
}

beforeEach(() => {
  window.localStorage.clear()
  resetPublicYandexPayCacheForTests()
  resetGiftAddonsCacheForTests()
  addonsMock.list = []
  settingsMock.yandexPay = null
  mockPrefetch.mockClear()
  rouletteMock.me = null
})

afterEach(() => {
  cleanup()
})

const seed: CartItem[] = [
  { productId: 'a', slug: 'kit-a', name: 'Набор A', priceRub: 1000, quantity: 2 },
  { productId: 'b', slug: 'kit-b', name: 'Набор B', priceRub: 2500, quantity: 1 },
]

function openDrawer() {
  window.dispatchEvent(new CustomEvent(OPEN_CART_EVENT))
}

describe('CartDrawer', () => {
  it('does not render a trigger button (extracted to CartButton)', () => {
    render(<CartDrawer />)
    expect(screen.queryByRole('button', { name: 'Открыть корзину' })).not.toBeInTheDocument()
  })

  it('is closed by default', () => {
    render(<CartDrawer />)
    expect(screen.queryByRole('dialog', { name: 'Корзина' })).not.toBeInTheDocument()
  })

  it('prefetches /cart and /checkout on mount so CTA navigation is instant', () => {
    render(<CartDrawer />)
    expect(mockPrefetch).toHaveBeenCalledWith('/cart')
    expect(mockPrefetch).toHaveBeenCalledWith('/checkout')
  })

  it('opens drawer on open-cart custom event', () => {
    act(() => {
      saveCart(seed)
    })
    render(<CartDrawer />)
    act(() => {
      openDrawer()
    })
    const dialog = screen.getByRole('dialog', { name: 'Корзина' })
    expect(within(dialog).getByText('Набор A')).toBeInTheDocument()
    expect(within(dialog).getByText('Набор B')).toBeInTheDocument()
  })

  it('в корзине от 3000 ₽ предлагает подарок на выбор', async () => {
    act(() => {
      saveCart(seed)
    })
    render(<CartDrawer />)
    act(() => {
      openDrawer()
    })
    const dialog = screen.getByRole('dialog', { name: 'Корзина' })
    expect(within(dialog).getByText('Вам подарок!')).toBeInTheDocument()
    expect(await within(dialog).findByRole('radio', { name: /Йодат калия/ })).toBeInTheDocument()
  })

  // Жалоба 28.11.2026: на телефоне подгрузившиеся карточки подарка выталкивали
  // «Оформить заказ» за нижний край — низ корзины не прокручивался. Итого и кнопка
  // теперь закреплены внизу, всё остальное прокручивается над ними.
  it('кнопка и Итого закреплены внизу, подарок и сводка — в прокручиваемой части', async () => {
    act(() => {
      saveCart(seed)
    })
    render(<CartDrawer />)
    act(() => {
      openDrawer()
    })
    const dialog = screen.getByRole('dialog', { name: 'Корзина' })
    await within(dialog).findByRole('radio', { name: /Йодат калия/ })

    const scroll = within(dialog).getByTestId('drawer-scroll')
    expect(scroll.className).toContain('overflow-y-auto')
    expect(scroll.className).toContain('min-h-0')
    expect(within(scroll).getByText('Вам подарок!')).toBeInTheDocument()
    expect(within(scroll).getByTestId('free-shipping-progress')).toBeInTheDocument()
    expect(within(scroll).getByTestId('cart-item-a')).toBeInTheDocument()
    expect(within(scroll).getByTestId('delivery-eta')).toBeInTheDocument()

    const bar = within(dialog).getByTestId('drawer-checkout-bar')
    expect(bar.className).toContain('shrink-0')
    expect(scroll.contains(bar)).toBe(false)
    expect(within(bar).getByRole('link', { name: /оформить заказ/i })).toBeInTheDocument()
    expect(within(bar).getByTestId('drawer-total')).toBeInTheDocument()
  })

  it('shows empty message when drawer opens with no items', () => {
    render(<CartDrawer />)
    act(() => {
      openDrawer()
    })
    expect(screen.getByText('Корзина пуста')).toBeInTheDocument()
    expect(screen.queryByTestId('drawer-checkout-bar')).not.toBeInTheDocument()
  })

  it('remove button removes the item', () => {
    act(() => {
      saveCart(seed)
    })
    render(<CartDrawer />)
    act(() => {
      openDrawer()
    })
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: 'Удалить Набор A' }))
    })
    expect(loadCart().map((i) => i.productId)).toEqual(['b'])
  })

  it('plus button increments quantity', () => {
    act(() => {
      saveCart(seed)
    })
    render(<CartDrawer />)
    act(() => {
      openDrawer()
    })
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: 'Увеличить количество Набор A' }))
    })
    expect(loadCart().find((i) => i.productId === 'a')?.quantity).toBe(3)
  })

  it('minus button decrements quantity', () => {
    act(() => {
      saveCart(seed)
    })
    render(<CartDrawer />)
    act(() => {
      openDrawer()
    })
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: 'Уменьшить количество Набор A' }))
    })
    expect(loadCart().find((i) => i.productId === 'a')?.quantity).toBe(1)
  })

  it('minus button removes item when quantity reaches 0', () => {
    act(() => {
      saveCart([{ productId: 'a', slug: 'kit-a', name: 'Набор A', priceRub: 1000, quantity: 1 }])
    })
    render(<CartDrawer />)
    act(() => {
      openDrawer()
    })
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: 'Уменьшить количество Набор A' }))
    })
    expect(loadCart()).toEqual([])
  })

  it('checkout CTA points to /checkout and the cart link to /cart', () => {
    act(() => {
      saveCart(seed)
    })
    render(<CartDrawer />)
    act(() => {
      openDrawer()
    })
    expect(screen.getByRole('link', { name: /оформить заказ/i })).toHaveAttribute(
      'href',
      '/checkout',
    )
    expect(screen.getByRole('link', { name: /открыть страницу корзины/i })).toHaveAttribute(
      'href',
      '/cart',
    )
  })

  it('shows subtotal', () => {
    act(() => {
      saveCart(seed)
    })
    render(<CartDrawer />)
    act(() => {
      openDrawer()
    })
    const dialog = screen.getByRole('dialog', { name: 'Корзина' })
    // 2*1000 + 1*2500 = 4500
    expect(within(dialog).getByTestId('drawer-total')).toHaveTextContent(/4[\s ]?500 ₽/)
    expect(within(dialog).queryByTestId('summary-discount')).toBeNull()
  })

  it('shows the wholesale discount and the discounted total', () => {
    act(() => {
      saveCart([
        { productId: 'k1', slug: 'himichka-30', name: 'Химичка 3.0', priceRub: 3099, quantity: 5 },
      ])
    })
    render(<CartDrawer />)
    act(() => {
      openDrawer()
    })
    const dialog = screen.getByRole('dialog', { name: 'Корзина' })
    // 5 × 3099 = 15 495, оптовая −299 × 5 = −1 495
    expect(within(dialog).getByTestId('summary-discount')).toHaveTextContent(/−1[\s ]?495 ₽/)
    expect(within(dialog).getByTestId('drawer-total')).toHaveTextContent(/14[\s ]?000 ₽/)
  })

  it('Escape closes the drawer', () => {
    act(() => {
      saveCart(seed)
    })
    render(<CartDrawer />)
    act(() => {
      openDrawer()
    })
    expect(screen.queryByRole('dialog', { name: 'Корзина' })).toBeInTheDocument()
    act(() => {
      fireEvent.keyDown(window, { key: 'Escape' })
    })
    expect(screen.queryByRole('dialog', { name: 'Корзина' })).not.toBeInTheDocument()
  })

  it('renders a thumbnail img when the item has an image', () => {
    act(() => {
      saveCart([{ ...seed[0]!, image: '/uploads/kit-a-01.webp' }])
    })
    render(<CartDrawer />)
    act(() => {
      openDrawer()
    })
    const item = screen.getByTestId('cart-item-a')
    const img = within(item).getByRole('presentation')
    expect(img).toHaveAttribute('src', '/uploads/kit-a-01.webp')
  })

  it('renders a flask placeholder when the item has no image (legacy format)', () => {
    act(() => {
      saveCart(seed)
    })
    render(<CartDrawer />)
    act(() => {
      openDrawer()
    })
    const item = screen.getByTestId('cart-item-a')
    expect(within(item).getByTestId('cart-thumb-placeholder')).toBeInTheDocument()
    expect(within(item).queryByRole('presentation')).not.toBeInTheDocument()
  })

  it('shows remaining amount to free shipping below the 3000 ₽ threshold', () => {
    act(() => {
      saveCart([{ productId: 'a', slug: 'kit-a', name: 'Набор A', priceRub: 1000, quantity: 1 }])
    })
    render(<CartDrawer />)
    act(() => {
      openDrawer()
    })
    const progress = screen.getByTestId('free-shipping-progress')
    expect(progress).toHaveTextContent(/до бесплатной доставки осталось/i)
    expect(progress.textContent).toMatch(/2[\s ]?000\s?₽/)
    expect(screen.getByTestId('free-shipping-bar').style.width).toBe('33%')
  })

  it('shows free-shipping reached state at/above the threshold', () => {
    act(() => {
      saveCart(seed) // 2×1000 + 2500 = 4500 ≥ 3000
    })
    render(<CartDrawer />)
    act(() => {
      openDrawer()
    })
    const progress = screen.getByTestId('free-shipping-progress')
    expect(progress).toHaveTextContent(/бесплатная доставка/i)
    expect(progress).not.toHaveTextContent(/осталось/i)
    expect(screen.getByTestId('free-shipping-bar').style.width).toBe('100%')
  })

  it('does not render the free-shipping progress when the cart is empty', () => {
    render(<CartDrawer />)
    act(() => {
      openDrawer()
    })
    expect(screen.queryByTestId('free-shipping-progress')).not.toBeInTheDocument()
  })

  it('checkout CTA is a bright gradient pill', () => {
    act(() => {
      saveCart(seed)
    })
    render(<CartDrawer />)
    act(() => {
      openDrawer()
    })
    const cta = screen.getByRole('link', { name: /оформить заказ/i })
    expect(cta.className).toContain('lj-cta-bright')
  })

  it('clicking backdrop closes the drawer', () => {
    act(() => {
      saveCart(seed)
    })
    render(<CartDrawer />)
    act(() => {
      openDrawer()
    })
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: 'Закрыть корзину' }))
    })
    expect(screen.queryByRole('dialog', { name: 'Корзина' })).not.toBeInTheDocument()
  })
  it('чип «4 платежа в Сплит» — в открытой корзине, на сумму «Итого»', async () => {
    settingsMock.yandexPay = { split: true, merchantId: 'merchant-public-id' }
    act(() => {
      saveCart(seed)
    })
    render(<CartDrawer />)
    act(() => {
      openDrawer()
    })
    const dialog = screen.getByRole('dialog', { name: 'Корзина' })
    const chip = await within(dialog).findByTestId('split-installments')
    // Рядом с «Итого» в закреплённой панели, а не в прокручиваемой части.
    expect(within(dialog).getByTestId('drawer-checkout-bar').contains(chip)).toBe(true)
    expect(chip).toHaveTextContent(/1\s125\s₽\s*× 4 платежа в Сплит/)
    expect(dialog.querySelector('yandex-pay-badge')).toBeNull()
  })
})

describe('CartDrawer: «Сделать подарком»', () => {
  const WRAP = {
    id: 'w1',
    slug: 'podarochnaya-upakovka',
    name: 'Подарочная упаковка',
    priceRub: 200,
  }
  const CARD = { id: 'c1', slug: 'otkrytka', name: 'Открытка', priceRub: 50 }
  const one: CartItem[] = [
    { productId: 'a', slug: 'kit-a', name: 'Набор A', priceRub: 1000, quantity: 1 },
  ]

  function openWith(items: CartItem[]) {
    act(() => {
      saveCart(items)
    })
    render(<CartDrawer />)
    act(() => {
      openDrawer()
    })
    return screen.getByRole('dialog', { name: 'Корзина' })
  }

  it('«Итого» с упаковкой: товар 1000 + 200', async () => {
    addonsMock.list = [CARD, WRAP]
    act(() => saveGiftAddons({ card: false, wrap: true, message: '' }))
    const dialog = openWith(one)
    await within(dialog).findByRole('checkbox', { name: /Подарочная упаковка/ })
    expect(within(dialog).getByTestId('drawer-total')).toHaveTextContent(/1[\s ]?200 ₽/)
  })

  it('отметка в блоке сразу меняет «Итого»', async () => {
    addonsMock.list = [CARD, WRAP]
    const dialog = openWith(one)
    expect(within(dialog).getByTestId('drawer-total')).toHaveTextContent(/1[\s ]?000 ₽/)
    fireEvent.click(await within(dialog).findByRole('checkbox', { name: /Открытка/ }))
    expect(within(dialog).getByTestId('drawer-total')).toHaveTextContent(/1[\s ]?050 ₽/)
  })

  it('блок лежит в прокручиваемой части, кнопка оформления — в нижней панели', async () => {
    addonsMock.list = [CARD, WRAP]
    const dialog = openWith(one)
    const block = await within(dialog).findByTestId('gift-addons')
    expect(within(dialog).getByTestId('drawer-scroll').contains(block)).toBe(true)
    const bar = within(dialog).getByTestId('drawer-checkout-bar')
    expect(bar.contains(block)).toBe(false)
    expect(within(bar).getByRole('link', { name: /Оформить заказ/ })).toBeInTheDocument()
  })

  it('полоса бесплатной доставки не учитывает упаковку', async () => {
    addonsMock.list = [CARD, WRAP]
    act(() => saveGiftAddons({ card: true, wrap: true, message: '' }))
    const dialog = openWith(one)
    await within(dialog).findByRole('checkbox', { name: /Подарочная упаковка/ })
    const progress = within(dialog).getByTestId('free-shipping-progress')
    expect(progress).toHaveTextContent(/2[\s ]?000 ₽/)
    expect(within(dialog).getByTestId('free-shipping-bar').style.width).toBe('33%')
  })

  it('чип Сплита считается от «Итого» с добавками', async () => {
    settingsMock.yandexPay = { split: true, merchantId: 'merchant-public-id' }
    addonsMock.list = [CARD, WRAP]
    act(() => saveGiftAddons({ card: false, wrap: true, message: '' }))
    const dialog = openWith(one)
    await within(dialog).findByRole('checkbox', { name: /Подарочная упаковка/ })
    const chip = await within(dialog).findByTestId('split-installments')
    // (1000 + 200) / 4 = 300; без добавок было бы 250.
    expect(chip).toHaveTextContent(/300\s₽\s*× 4 платежа в Сплит/)
  })

  it('нет добавок в api — блока нет, «Итого» по товарам', async () => {
    const dialog = openWith(one)
    await act(async () => {})
    expect(within(dialog).queryByTestId('gift-addons')).not.toBeInTheDocument()
    expect(within(dialog).getByTestId('drawer-total')).toHaveTextContent(/1[\s ]?000 ₽/)
  })
})

describe('CartDrawer: Метрика', () => {
  type W = Window & { ym?: unknown }
  const w = window as W

  afterEach(() => {
    setMetrikaCounterId(null)
    delete w.ym
    vi.useRealTimers()
  })

  it('цель open_cart при открытии drawer — после отрисовки, не в обработчике', () => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame'],
    })
    const ym = vi.fn()
    w.ym = ym
    setMetrikaCounterId('777')
    render(<CartDrawer />)
    act(() => openDrawer())
    expect(screen.getByRole('dialog', { name: 'Корзина' })).toBeInTheDocument()
    expect(ym).not.toHaveBeenCalled()
    act(() => vi.runAllTimers())
    expect(ym).toHaveBeenCalledTimes(1)
    expect(ym).toHaveBeenCalledWith('777', 'reachGoal', 'open_cart')
  })

  it('без счётчика drawer открывается, ym не трогается', () => {
    const ym = vi.fn()
    w.ym = ym
    render(<CartDrawer />)
    act(() => openDrawer())
    expect(screen.getByRole('dialog', { name: 'Корзина' })).toBeInTheDocument()
    expect(ym).not.toHaveBeenCalled()
  })
})

describe('CartDrawer: строка приза рулетки', () => {
  const one: CartItem[] = [
    { productId: 'a', slug: 'kit-a', name: 'Набор A', priceRub: 1000, quantity: 1 },
  ]

  function openWith(items: CartItem[]) {
    act(() => {
      saveCart(items)
    })
    render(<CartDrawer />)
    act(() => {
      openDrawer()
    })
    return screen.getByRole('dialog', { name: 'Корзина' })
  }

  it('есть спин — строка в прокручиваемой части, кнопка оформления остаётся в нижней панели', async () => {
    rouletteMock.me = { rouletteEnabled: true, spin: PRIZE_SPIN }
    const dialog = openWith(one)
    const row = within(dialog).getByTestId('roulette-prize-row')
    expect(row).toHaveTextContent(/Ваш приз: Три кислоты — добавьте ещё 2[\s\u00a0]?000\s*₽/)
    expect(within(dialog).getByTestId('drawer-scroll').contains(row)).toBe(true)
    const bar = within(dialog).getByTestId('drawer-checkout-bar')
    expect(bar.contains(row)).toBe(false)
    expect(within(bar).getByRole('link', { name: /Оформить заказ/ })).toBeInTheDocument()
    await act(async () => {})
  })

  it('нет спина — строки нет', async () => {
    const dialog = openWith(one)
    await act(async () => {})
    expect(within(dialog).queryByTestId('roulette-prize-row')).not.toBeInTheDocument()
  })
})
