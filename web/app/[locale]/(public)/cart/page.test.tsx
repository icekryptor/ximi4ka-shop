import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import CartPage from './page'
import { loadCart, saveCart, type CartItem } from '@/lib/cart'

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

// Реактивы-подарки отдаём, остальное — как при недоступном api (дозагрузка
// категорий корзины молча пропускается).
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

beforeEach(() => {
  rouletteMock.me = null
  window.localStorage.clear()
  resetPublicYandexPayCacheForTests()
  resetGiftAddonsCacheForTests()
  addonsMock.list = []
  settingsMock.yandexPay = null
})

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

afterEach(() => {
  cleanup()
})

const seed: CartItem[] = [
  { productId: 'a', slug: 'kit-a', name: 'Набор A', priceRub: 1000, quantity: 2 },
  { productId: 'b', slug: 'kit-b', name: 'Набор B', priceRub: 2500, quantity: 1 },
]

describe('/cart page v3 calm', () => {
  it('renders display heading "Корзина" on empty state', () => {
    render(<CartPage />)
    expect(screen.getByRole('heading', { name: 'Корзина' })).toBeInTheDocument()
  })

  it('shows "Корзина пуста" copy + catalog CTA on empty state', () => {
    render(<CartPage />)
    expect(screen.getByText(/корзина пуста/i)).toBeInTheDocument()
    const cta = screen.getByRole('link', { name: /открыть каталог/i })
    expect(cta).toHaveAttribute('href', '/categories')
  })

  it('renders mono page label with item count and pluralization', () => {
    act(() => {
      saveCart(seed)
    })
    render(<CartPage />)
    expect(screen.getByText(/корзина · 2 набора/i)).toBeInTheDocument()
  })

  it('renders display heading "Корзина" when items present', () => {
    act(() => {
      saveCart(seed)
    })
    render(<CartPage />)
    expect(screen.getByRole('heading', { name: 'Корзина' })).toBeInTheDocument()
  })

  it('renders item names', () => {
    act(() => {
      saveCart(seed)
    })
    render(<CartPage />)
    expect(screen.getByText('Набор A')).toBeInTheDocument()
    expect(screen.getByText('Набор B')).toBeInTheDocument()
  })

  it('renders subtotal, shipping, and total rows', () => {
    act(() => {
      saveCart(seed)
    })
    render(<CartPage />)
    // Товары = 2*1000 + 1*2500 = 4500; доставку считает чекаут — в итог не входит.
    expect(screen.getByTestId('summary-goods')).toHaveTextContent(/4[\s ]?500 ₽/)
    expect(screen.getByText(/доставка/i)).toBeInTheDocument()
    expect(screen.getByText(/при оформлении/i)).toBeInTheDocument()
    expect(screen.getByTestId('cart-total')).toHaveTextContent(/4[\s ]?500 ₽/)
  })

  it('checkout CTA points to /checkout', () => {
    act(() => {
      saveCart(seed)
    })
    render(<CartPage />)
    const cta = screen.getByRole('link', { name: /оформить заказ/i })
    expect(cta).toHaveAttribute('href', '/checkout')
  })

  it('removes an item via × button', () => {
    act(() => {
      saveCart(seed)
    })
    render(<CartPage />)
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: 'Удалить Набор A' }))
    })
    expect(loadCart().map((i) => i.productId)).toEqual(['b'])
  })

  it('updates quantity via the stepper', () => {
    act(() => {
      saveCart(seed)
    })
    render(<CartPage />)
    const incButtons = screen.getAllByRole('button', { name: 'increase quantity' })
    act(() => {
      fireEvent.click(incButtons[0]!)
    })
    expect(loadCart().find((i) => i.productId === 'a')?.quantity).toBe(3)
  })

  it('показывает плашку подарка с тремя реактивами, когда на товары от 3000 ₽', async () => {
    act(() => {
      saveCart(seed)
    })
    render(<CartPage />)
    expect(screen.getByText('Вам подарок!')).toBeInTheDocument()
    expect(await screen.findByRole('radio', { name: /Азотная кислота/ })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: /Гидроксид натрия/ })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: /Йодат калия/ })).toBeInTheDocument()
  })

  it('ниже 3000 ₽ подсказывает, сколько добавить до подарка', () => {
    act(() => {
      saveCart([seed[0]!])
    })
    render(<CartPage />)
    expect(screen.queryByText('Вам подарок!')).not.toBeInTheDocument()
    expect(screen.getByTestId('gift-banner')).toHaveTextContent(/1\s000\s*₽/)
  })
  it('под «Итого» — чип «4 платежа в Сплит» на сумму корзины, без скрипта Яндекса', async () => {
    settingsMock.yandexPay = { split: true, merchantId: 'merchant-public-id' }
    act(() => {
      saveCart(seed)
    })
    const { container } = render(<CartPage />)
    const chip = await screen.findByTestId('split-installments')
    expect(chip).toHaveTextContent(/1\s125\s₽\s*× 4 платежа в Сплит/)
    expect(container.querySelector('yandex-pay-badge')).toBeNull()
  })

  it('Яндекс недоступен — плашки нет', async () => {
    act(() => {
      saveCart(seed)
    })
    render(<CartPage />)
    await act(async () => {})
    expect(screen.queryByTestId('split-badge')).toBeNull()
  })
})

describe('/cart: «Сделать подарком»', () => {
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

  it('«Итого» включает отмеченные добавки', async () => {
    addonsMock.list = [CARD, WRAP]
    act(() => {
      saveCart(one)
      saveGiftAddons({ card: true, wrap: true, message: '' })
    })
    render(<CartPage />)
    expect(await screen.findByRole('checkbox', { name: /Подарочная упаковка/ })).toBeChecked()
    expect(screen.getByTestId('cart-total')).toHaveTextContent(/1[\s ]?250 ₽/)
  })

  it('отметка меняет «Итого»', async () => {
    addonsMock.list = [CARD, WRAP]
    act(() => {
      saveCart(one)
    })
    render(<CartPage />)
    expect(screen.getByTestId('cart-total')).toHaveTextContent(/1[\s ]?000 ₽/)
    fireEvent.click(await screen.findByRole('checkbox', { name: /Подарочная упаковка/ }))
    expect(screen.getByTestId('cart-total')).toHaveTextContent(/1[\s ]?200 ₽/)
  })

  it('подсказка подарка считает по товарам: 2800 + упаковка 200 — подарка нет', async () => {
    addonsMock.list = [CARD, WRAP]
    act(() => {
      saveCart([{ productId: 'a', slug: 'kit-a', name: 'Набор A', priceRub: 2800, quantity: 1 }])
      saveGiftAddons({ card: false, wrap: true, message: '' })
    })
    render(<CartPage />)
    await screen.findByRole('checkbox', { name: /Подарочная упаковка/ })
    expect(screen.getByTestId('gift-banner')).toHaveTextContent(/ещё\s*200\s₽/)
    expect(screen.getByTestId('cart-total')).toHaveTextContent(/3[\s ]?000 ₽/)
  })

  it('чип Сплита — от «Итого» с добавками', async () => {
    settingsMock.yandexPay = { split: true, merchantId: 'merchant-public-id' }
    addonsMock.list = [CARD, WRAP]
    act(() => {
      saveCart(one)
      saveGiftAddons({ card: false, wrap: true, message: '' })
    })
    render(<CartPage />)
    expect(await screen.findByTestId('split-installments')).toHaveTextContent(/300\s₽\s*× 4/)
  })

  it('нет добавок в api — блока нет', async () => {
    act(() => {
      saveCart(one)
    })
    render(<CartPage />)
    await act(async () => {})
    expect(screen.queryByTestId('gift-addons')).not.toBeInTheDocument()
  })
})

describe('/cart: строка приза рулетки', () => {
  it('есть спин, база 4500 ₽ — «будет в заказе»', () => {
    act(() => saveCart(seed))
    rouletteMock.me = { rouletteEnabled: true, spin: PRIZE_SPIN }
    render(<CartPage />)
    expect(screen.getByTestId('roulette-prize-row')).toHaveTextContent(
      'Приз Три кислоты будет в заказе',
    )
  })

  it('нет спина — строки нет', () => {
    act(() => saveCart(seed))
    render(<CartPage />)
    expect(screen.queryByTestId('roulette-prize-row')).not.toBeInTheDocument()
  })
})
