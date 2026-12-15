import { afterEach, describe, it, expect, vi } from 'vitest'
import { cleanup, render, screen, fireEvent } from '@testing-library/react'
import { MobileMenuOverlay } from './MobileMenuOverlay'

afterEach(() => {
  cleanup()
})

const NAV = [
  { href: '/categories', label: 'Каталог', desc: 'найти набор' },
  { href: '/o-nas', label: 'О нас', desc: 'наша лаборатория' },
]

describe('<MobileMenuOverlay>', () => {
  it('renders nothing when closed', () => {
    const { container } = render(
      <MobileMenuOverlay
        open={false}
        onClose={() => {}}
        pathname="/"
        navItems={NAV}
        cartCount={0}
      />,
    )
    expect(container.firstChild).toBeNull()
  })

  it('renders all nav items with mono index, label, and description when open', () => {
    render(
      <MobileMenuOverlay
        open={true}
        onClose={() => {}}
        pathname="/"
        navItems={NAV}
        cartCount={0}
      />,
    )
    expect(screen.getByText('Каталог')).toBeInTheDocument()
    expect(screen.getByText('найти набор')).toBeInTheDocument()
    expect(screen.getByText(/01\s*\//)).toBeInTheDocument()
    expect(screen.getByText(/02\s*\//)).toBeInTheDocument()
  })

  it('calls onClose when × close button is clicked', () => {
    const onClose = vi.fn()
    render(
      <MobileMenuOverlay open={true} onClose={onClose} pathname="/" navItems={NAV} cartCount={0} />,
    )
    fireEvent.click(screen.getByRole('button', { name: /закрыть/i }))
    expect(onClose).toHaveBeenCalled()
  })

  it('shows cart count when > 0', () => {
    render(
      <MobileMenuOverlay
        open={true}
        onClose={() => {}}
        pathname="/"
        navItems={NAV}
        cartCount={3}
      />,
    )
    expect(screen.getByText(/корзина.*3/i)).toBeInTheDocument()
  })

  it('shows (0) when cart empty', () => {
    render(
      <MobileMenuOverlay
        open={true}
        onClose={() => {}}
        pathname="/"
        navItems={NAV}
        cartCount={0}
      />,
    )
    expect(screen.getByText(/корзина.*0/i)).toBeInTheDocument()
  })

  it('строка «Химикоины: N» есть только при переданном балансе', () => {
    const base = { open: true, onClose: () => {}, pathname: '/', navItems: NAV, cartCount: 0 }
    const { rerender } = render(<MobileMenuOverlay {...base} coinBalance={12345} />)
    const row = screen.getByText(/Химикоины: 12 345/)
    expect(row.closest('a')).toHaveAttribute('href', '/account')
    rerender(<MobileMenuOverlay {...base} coinBalance={null} />)
    expect(screen.queryByText(/Химикоины/)).toBeNull()
    rerender(<MobileMenuOverlay {...base} />)
    expect(screen.queryByText(/Химикоины/)).toBeNull()
  })

  it('контакты внизу меню — живые ссылки: поддержка в Telegram, телефон, почта', () => {
    render(<MobileMenuOverlay open onClose={() => {}} pathname="/" navItems={NAV} cartCount={0} />)
    expect(screen.getByRole('link', { name: /поддержка/i })).toHaveAttribute(
      'href',
      'https://t.me/ximi4ka_support',
    )
    expect(screen.getByRole('link', { name: '+7 985 993-83-11' })).toHaveAttribute(
      'href',
      'tel:+79859938311',
    )
    expect(screen.getByRole('link', { name: 'info@ximi4ka.ru' })).toHaveAttribute(
      'href',
      'mailto:info@ximi4ka.ru',
    )
    expect(screen.queryByText('whatsapp')).toBeNull()
  })
})
