import { afterEach, describe, it, expect } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { Footer } from './Footer'

afterEach(() => {
  cleanup()
})

describe('<Footer> v3 colophon', () => {
  it('renders three colophon rows: ОТ, СВЯЗЬ, СТРАНИЦЫ', () => {
    render(<Footer />)
    expect(screen.getByText('ОТ')).toBeInTheDocument()
    expect(screen.getByText('СВЯЗЬ')).toBeInTheDocument()
    expect(screen.getByText('СТРАНИЦЫ')).toBeInTheDocument()
  })

  it('renders the HeaderLogo wordmark large', () => {
    const { container } = render(<Footer />)
    expect(container.querySelector('svg[role="img"][aria-label*="ХИМИЧКА"]')).not.toBeNull()
  })

  it('does not render the journal edition tag ("Ред. 2026.04 · v3")', () => {
    render(<Footer />)
    expect(screen.queryByText(/ред\.\s*2026\.\d/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/лабораторный журнал/i)).not.toBeInTheDocument()
  })

  it('renders copyright', () => {
    render(<Footer />)
    expect(screen.getByText(/©\s*2023.*2026/)).toBeInTheDocument()
  })

  it('links «отследить заказ» to /orders/track in the СТРАНИЦЫ row', () => {
    render(<Footer />)
    expect(screen.getByRole('link', { name: /отследить заказ/i })).toHaveAttribute(
      'href',
      '/orders/track',
    )
  })

  it('links the legal pages in the СТРАНИЦЫ row: оферта, политика, сертификаты', () => {
    render(<Footer />)
    expect(screen.getByRole('link', { name: 'оферта' })).toHaveAttribute('href', '/oferta')
    expect(screen.getByRole('link', { name: 'политика конфиденциальности' })).toHaveAttribute(
      'href',
      '/policy',
    )
    expect(screen.getByRole('link', { name: 'сертификаты' })).toHaveAttribute('href', '/cert')
  })

  it('links доставка, оплата, возврат to their CMS pages in the СТРАНИЦЫ row', () => {
    render(<Footer />)
    expect(screen.getByRole('link', { name: 'доставка' })).toHaveAttribute('href', '/delivery')
    expect(screen.getByRole('link', { name: 'оплата' })).toHaveAttribute('href', '/payment')
    expect(screen.getByRole('link', { name: 'возврат' })).toHaveAttribute('href', '/return')
  })

  it('links оптом to the wholesale page in the СТРАНИЦЫ row', () => {
    render(<Footer />)
    expect(screen.getByRole('link', { name: 'оптом' })).toHaveAttribute('href', '/opt')
  })

  it('links «как проходит заказ» to the order process page in the СТРАНИЦЫ row', () => {
    render(<Footer />)
    expect(screen.getByRole('link', { name: 'как проходит заказ' })).toHaveAttribute(
      'href',
      '/order-process',
    )
  })

  it('links «оплата в сплит» to the Split guide in the СТРАНИЦЫ row', () => {
    render(<Footer />)
    expect(screen.getByRole('link', { name: 'оплата в сплит' })).toHaveAttribute('href', '/split')
  })

  it('renders the methane molecule accent (preserved from Stage 5)', () => {
    const { container } = render(<Footer />)
    const svgs = container.querySelectorAll('svg')
    const methane = Array.from(svgs).find((s) => s.querySelectorAll('line').length === 4)
    expect(methane).toBeDefined()
  })

  it('строка СВЯЗЬ — живые контакты: Telegram поддержки, телефон, почта', () => {
    render(<Footer />)
    const tg = screen.getByRole('link', { name: /@ximi4ka_support/ })
    expect(tg).toHaveAttribute('href', 'https://t.me/ximi4ka_support')
    expect(tg).toHaveAttribute('target', '_blank')
    expect(screen.getByRole('link', { name: '+7 985 993-83-11' })).toHaveAttribute(
      'href',
      'tel:+79859938311',
    )
    expect(screen.getByRole('link', { name: 'info@ximi4ka.ru' })).toHaveAttribute(
      'href',
      'mailto:info@ximi4ka.ru',
    )
    // Слова-заглушки без ссылок больше не выводим.
    expect(screen.queryByText('whatsapp')).toBeNull()
    expect(screen.queryByText('phone')).toBeNull()
    expect(screen.queryByText('email')).toBeNull()
  })
})
