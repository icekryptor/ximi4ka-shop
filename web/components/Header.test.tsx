import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { Header } from './Header'
import { CartDrawer } from './CartDrawer'
import { saveCart, type CartItem } from '@/lib/cart'

const mockPathname = vi.fn<() => string>(() => '/')
const mockPrefetch = vi.fn()

vi.mock('next/navigation', () => ({
  usePathname: () => mockPathname(),
  useRouter: () => ({ prefetch: mockPrefetch }),
}))

beforeEach(() => {
  window.localStorage.clear()
  mockPathname.mockReturnValue('/')
})

afterEach(() => {
  cleanup()
})

const seed: CartItem[] = [
  { productId: 'a', slug: 'kit-a', name: 'Набор A', priceRub: 1000, quantity: 2 },
  { productId: 'b', slug: 'kit-b', name: 'Набор B', priceRub: 2500, quantity: 1 },
]

describe('Header v3', () => {
  it('renders the ХИМИЧКА wordmark linking to home', () => {
    render(<Header />)
    const logo = screen.getByRole('link', { name: /химичка/i })
    expect(logo).toHaveAttribute('href', '/')
  })

  it('renders the wordmark as an inline SVG with the brand aria-label', () => {
    const { container } = render(<Header />)
    const svg = container.querySelector('svg[role="img"][aria-label*="ХИМИЧКА"]')
    expect(svg).not.toBeNull()
  })

  it('renders the bar as a floating pill 10px below the top edge', () => {
    const { container } = render(<Header />)
    const header = container.querySelector('header') as HTMLElement
    // Сама шапка — прозрачная липкая полоса с отступом 10px (pt-2.5),
    // клики сквозь отступ проходят к странице.
    expect(header.className).toMatch(/(^|\s)sticky(\s|$)/)
    expect(header.className).toMatch(/(^|\s)top-0(\s|$)/)
    expect(header.className).toMatch(/(^|\s)pt-2\.5(\s|$)/)
    expect(header.className).toContain('pointer-events-none')
    expect(header.className).not.toContain('border-b')
    const pill = screen.getByTestId('header-pill')
    expect(pill.className).toMatch(/(^|\s)rounded-full(\s|$)/)
    expect(pill.className).toContain('pointer-events-auto')
    expect(within(pill).getByRole('link', { name: /химичка/i })).toBeInTheDocument()
    expect(within(pill).getByTestId('header-cart-button')).toBeInTheDocument()
  })

  it('рисует пилюлю тонким стеклом дизайн-системы, а не сплошным фоном', () => {
    render(<Header />)
    const pill = screen.getByTestId('header-pill')
    expect(pill).toHaveClass('x-glass', 'x-glass-thin')
    expect(pill.className).not.toMatch(/(^|\s)bg-\[var\(--color-lj-cream\)\](\s|$)/)
  })

  it('keeps the desktop pill as wide as its content instead of stretching it', () => {
    render(<Header />)
    const pill = screen.getByTestId('header-pill')
    expect(pill.className).toContain('lg:w-fit')
    expect(pill.className).toContain('lg:justify-start')
    expect(pill.className).not.toContain('max-w-[var(--max-lj-content)]')
  })

  it('puts the search right after the wordmark and before the nav (Figma order)', () => {
    render(<Header />)
    const pill = screen.getByTestId('header-pill')
    const search = within(pill).getByRole('combobox')
    const nav = within(pill).getByRole('navigation', { name: 'Основная навигация' })
    expect(search.compareDocumentPosition(nav) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('opens the mobile search as a separate panel under the pill', () => {
    render(<Header />)
    fireEvent.click(screen.getByRole('button', { name: 'Открыть поиск' }))
    const panel = screen.getByTestId('header-mobile-search')
    expect(screen.getByTestId('header-pill')).not.toContainElement(panel)
    expect(panel.className).toContain('pointer-events-auto')
    expect(panel.className).toContain('xl:hidden')
  })

  it('lets the wordmark shrink below md so the mobile row fits 360–390px', () => {
    // Логотип 1.75rem → ~199px шириной. Вместе с лупой, корзиной и «МЕНЮ»
    // ряд не помещался в 390 − 2×24px и давал горизонтальный скролл.
    // Сжиматься может только логотип и только ниже md: десктоп не трогаем.
    render(<Header />)
    const logoLink = screen.getByRole('link', { name: /химичка/i })
    const svg = logoLink.querySelector('svg[role="img"]') as SVGElement
    expect(logoLink.className).toContain('max-md:min-w-0')
    expect(svg.getAttribute('class')).toContain('max-md:max-w-full')
    expect(logoLink.className).not.toMatch(/(^|\s)min-w-0(\s|$)/)
    expect(svg.getAttribute('class')).not.toMatch(/(^|\s)max-w-full(\s|$)/)
  })

  it('renders all 6 primary nav links with correct hrefs', () => {
    render(<Header />)
    const mainNav = screen.getByRole('navigation', { name: 'Основная навигация' })
    expect(within(mainNav).getByRole('link', { name: 'Каталог' })).toHaveAttribute(
      'href',
      '/catalog',
    )
    expect(within(mainNav).getByRole('link', { name: 'Блог' })).toHaveAttribute('href', '/blog')
    expect(within(mainNav).getByRole('link', { name: 'О нас' })).toHaveAttribute('href', '/o-nas')
    expect(within(mainNav).getByRole('link', { name: 'Доставка' })).toHaveAttribute(
      'href',
      '/dostavka',
    )
    expect(within(mainNav).getByRole('link', { name: 'Контакты' })).toHaveAttribute(
      'href',
      '/kontakty',
    )
    expect(within(mainNav).getByRole('link', { name: 'Оптом' })).toHaveAttribute('href', '/opt')
  })

  it('marks Оптом active on /opt', () => {
    mockPathname.mockReturnValue('/opt')
    render(<Header />)
    const mainNav = screen.getByRole('navigation', { name: 'Основная навигация' })
    expect(within(mainNav).getByRole('link', { name: 'Оптом' })).toHaveAttribute(
      'aria-current',
      'page',
    )
  })

  it('marks Блог active on nested article routes', () => {
    mockPathname.mockReturnValue('/blog/pochemu-plamya-sinee')
    render(<Header />)
    const mainNav = screen.getByRole('navigation', { name: 'Основная навигация' })
    expect(within(mainNav).getByRole('link', { name: 'Блог' })).toHaveAttribute(
      'aria-current',
      'page',
    )
  })

  it('renders the cart control as a BUTTON (no navigation), not a /cart link', () => {
    render(<Header />)
    const cartButton = screen.getByRole('button', { name: /корзина.*0/i })
    expect(cartButton).toHaveAttribute('type', 'button')
    // Ссылки на /cart в шапке больше нет — она живёт внутри drawer.
    expect(screen.queryByRole('link', { name: /корзина/i })).not.toBeInTheDocument()
  })

  it('clicking the cart button instantly opens the CartDrawer dialog', () => {
    act(() => {
      saveCart(seed)
    })
    render(
      <>
        <Header />
        <CartDrawer />
      </>,
    )
    expect(screen.queryByRole('dialog', { name: 'Корзина' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByTestId('header-cart-button'))
    const dialog = screen.getByRole('dialog', { name: 'Корзина' })
    expect(within(dialog).getByText('Набор A')).toBeInTheDocument()
  })

  it('badge counts total quantity of items (2 + 1 = 3)', () => {
    act(() => {
      saveCart(seed)
    })
    render(<Header />)
    expect(screen.getByTestId('header-cart-count')).toHaveTextContent('3')
    expect(screen.getByRole('button', { name: /корзина.*3/i })).toBeInTheDocument()
  })

  it('shows the order total on the button once the cart is not empty', () => {
    render(<Header />)
    expect(screen.queryByTestId('header-cart-total')).toBeNull()
    act(() => {
      saveCart(seed)
    })
    const total = screen.getByTestId('header-cart-total')
    const sum = seed.reduce((s, i) => s + i.priceRub * i.quantity, 0)
    expect(total.textContent?.replace(/\s/g, '')).toBe(`${sum}₽`)
    expect(screen.getByRole('button', { name: new RegExp(`на сумму`, 'i') })).toBeInTheDocument()
  })

  it('badge updates reactively and pulses when an item is added', () => {
    render(<Header />)
    const before = screen.getByTestId('header-cart-count')
    expect(before).toHaveTextContent('0')
    expect(before.className).not.toContain('animate-lj-badge-pop')

    act(() => {
      saveCart(seed)
    })

    const after = screen.getByTestId('header-cart-count')
    expect(after).toHaveTextContent('3')
    expect(after.className).toContain('animate-lj-badge-pop')
  })

  it('cart button is visible on mobile (not hidden behind md: breakpoint)', () => {
    render(<Header />)
    const cartButton = screen.getByTestId('header-cart-button')
    expect(cartButton.className).not.toMatch(/(^|\s)hidden(\s|$)/)
    expect(cartButton.className).not.toContain('md:inline-flex')
  })

  it('cart button uses the brand gradient fill (prominent, white text)', () => {
    render(<Header />)
    const cartButton = screen.getByTestId('header-cart-button')
    expect(cartButton.className).toContain('bg-[image:var(--gradient-lj-bright)]')
    expect(cartButton.className).toContain('text-white')
  })

  it('highlights the active route with aria-current=page', () => {
    mockPathname.mockReturnValue('/categories')
    render(<Header />)
    const mainNav = screen.getByRole('navigation', { name: 'Основная навигация' })
    expect(within(mainNav).getByRole('link', { name: 'Каталог' })).toHaveAttribute(
      'aria-current',
      'page',
    )
    expect(within(mainNav).getByRole('link', { name: 'О нас' })).not.toHaveAttribute('aria-current')
  })

  it('treats nested category slug as active каталог', () => {
    mockPathname.mockReturnValue('/categories/slizi')
    render(<Header />)
    const mainNav = screen.getByRole('navigation', { name: 'Основная навигация' })
    expect(within(mainNav).getByRole('link', { name: 'Каталог' })).toHaveAttribute(
      'aria-current',
      'page',
    )
  })

  it('strips locale prefix when computing active route', () => {
    mockPathname.mockReturnValue('/ru/categories')
    render(<Header />)
    const mainNav = screen.getByRole('navigation', { name: 'Основная навигация' })
    expect(within(mainNav).getByRole('link', { name: 'Каталог' })).toHaveAttribute(
      'aria-current',
      'page',
    )
  })

  it('mobile МЕНЮ button opens MobileMenuOverlay dialog', () => {
    render(<Header />)
    const menuButton = screen.getByRole('button', { name: 'Открыть меню' })
    expect(screen.queryByRole('dialog', { name: 'Меню' })).not.toBeInTheDocument()

    fireEvent.click(menuButton)

    expect(screen.getByRole('dialog', { name: 'Меню' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Закрыть меню' })).toBeInTheDocument()
  })

  it('does not render promo bar when headerPromoText is empty', () => {
    render(<Header headerPromoText={null} />)
    expect(screen.queryByRole('region', { name: 'Промо' })).not.toBeInTheDocument()
  })

  it('renders promo bar as a ticker with provided text', () => {
    const { container } = render(<Header headerPromoText="Бесплатная доставка от 3000 ₽" />)
    const promo = screen.getByRole('region', { name: 'Промо' })
    expect(promo).toHaveTextContent('Бесплатная доставка от 3000 ₽')
    expect(container.querySelector('.animate-ticker-scroll')).not.toBeNull()
  })

  it('splits comma-separated promo text into multiple ticker items', () => {
    render(<Header headerPromoText="Доставка по России, методичка к каждому опыту" />)
    const promo = screen.getByRole('region', { name: 'Промо' })
    expect(promo).toHaveTextContent('Доставка по России')
    expect(promo).toHaveTextContent('методичка к каждому опыту')
  })

  it('uses brand-purple for active route (v3)', () => {
    mockPathname.mockReturnValue('/categories')
    const { container } = render(<Header />)
    expect(container.querySelector('.bg-\\[var\\(--color-lj-brand\\)\\]')).not.toBeNull()
  })

  it('иконка личного кабинета ведёт на /account', () => {
    render(<Header />)
    expect(screen.getByRole('link', { name: 'Личный кабинет' })).toHaveAttribute('href', '/account')
  })

  it('кнопка «Поддержка» ведёт в Telegram-чат @ximi4ka_support в новой вкладке', () => {
    render(<Header />)
    const pill = screen.getByTestId('header-pill')
    const support = within(pill).getByRole('link', { name: /поддержка/i })
    expect(support).toHaveAttribute('href', 'https://t.me/ximi4ka_support')
    expect(support).toHaveAttribute('target', '_blank')
    expect(support).toHaveAttribute('rel', expect.stringContaining('noopener'))
    // Видна и на мобильном: иконка всегда, подпись — когда хватает места.
    expect(support.className).not.toMatch(/(^|\s)hidden(\s|$)/)
  })
})
