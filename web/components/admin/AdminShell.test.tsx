import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { AdminShell } from './AdminShell'
import { notifyReviewBonusChanged } from '@/lib/reviewBonusEvents'

const countMock = vi.fn<() => Promise<{ pending: number }>>()
vi.mock('@/lib/adminApi', () => ({ adminReviewBonusCount: () => countMock() }))

const mockPathname = vi.fn<() => string>(() => '/admin')
const mockReplace = vi.fn<(path: string) => void>()
const mockRefresh = vi.fn<() => void>()

vi.mock('next/navigation', () => ({
  usePathname: () => mockPathname(),
  useRouter: () => ({ replace: mockReplace, refresh: mockRefresh }),
}))

beforeEach(() => {
  countMock.mockReset()
  countMock.mockResolvedValue({ pending: 0 })
  mockPathname.mockReturnValue('/admin')
  mockReplace.mockReset()
  mockRefresh.mockReset()
  document.cookie = 'ximi4ka_shop_csrf=test-csrf; path=/'
  globalThis.fetch = vi.fn(async () => new Response('{}', { status: 200 })) as typeof fetch
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const admin = { id: 'u-1', email: 'admin@example.com', role: 'admin' }

describe('AdminShell', () => {
  it('сайдбар закреплён на высоту экрана и не уезжает при прокрутке', () => {
    render(
      <AdminShell admin={admin}>
        <div>content</div>
      </AdminShell>,
    )
    const aside = screen.getByTestId('admin-sidebar')
    for (const cls of ['sticky', 'top-0', 'h-screen', 'self-start', 'overflow-y-auto']) {
      expect(aside.className.split(' ')).toContain(cls)
    }
  })

  it('renders all 13 sidebar nav items with correct hrefs', () => {
    render(
      <AdminShell admin={admin}>
        <div>content</div>
      </AdminShell>,
    )
    const nav = screen.getByRole('navigation', { name: 'Админ навигация' })
    const labels: Array<[string, string]> = [
      ['Главная', '/admin'],
      ['Трафик и рост', '/admin/traffic'],
      ['Товары', '/admin/products'],
      ['Категории', '/admin/categories'],
      ['Страницы', '/admin/pages'],
      ['Блог', '/admin/blog'],
      ['Заказы', '/admin/orders'],
      ['Покупатели', '/admin/customers'],
      ['Партнёры', '/admin/partners'],
      ['Отзывы за химикоины', '/admin/review-bonus'],
      ['Редиректы', '/admin/redirects'],
      ['Медиа', '/admin/media'],
      ['Дизайн-система', '/admin/design-system'],
      ['Настройки', '/admin/settings'],
    ]
    for (const [label, href] of labels) {
      expect(within(nav).getByRole('link', { name: label })).toHaveAttribute('href', href)
    }
  })

  it('редактору в меню нет «Заказов», «Настроек» и «Трафика и роста», контентные разделы на месте', () => {
    render(
      <AdminShell admin={{ ...admin, role: 'editor' }}>
        <div>content</div>
      </AdminShell>,
    )
    const nav = screen.getByRole('navigation', { name: 'Админ навигация' })
    expect(within(nav).queryByRole('link', { name: 'Заказы' })).not.toBeInTheDocument()
    expect(within(nav).queryByRole('link', { name: 'Покупатели' })).not.toBeInTheDocument()
    expect(within(nav).queryByRole('link', { name: 'Настройки' })).not.toBeInTheDocument()
    expect(within(nav).queryByRole('link', { name: 'Трафик и рост' })).not.toBeInTheDocument()
    for (const label of [
      'Главная',
      'Товары',
      'Категории',
      'Страницы',
      'Блог',
      'Редиректы',
      'Медиа',
      'Дизайн-система',
    ]) {
      expect(within(nav).getByRole('link', { name: label })).toBeInTheDocument()
    }
  })

  it('неизвестная роль приравнена к редактору: админские разделы скрыты', () => {
    render(
      <AdminShell admin={{ ...admin, role: 'superuser' }}>
        <div>content</div>
      </AdminShell>,
    )
    const nav = screen.getByRole('navigation', { name: 'Админ навигация' })
    expect(within(nav).queryByRole('link', { name: 'Заказы' })).not.toBeInTheDocument()
    expect(within(nav).queryByRole('link', { name: 'Покупатели' })).not.toBeInTheDocument()
    expect(within(nav).queryByRole('link', { name: 'Настройки' })).not.toBeInTheDocument()
    expect(within(nav).queryByRole('link', { name: 'Трафик и рост' })).not.toBeInTheDocument()
  })

  it('в шапке есть ссылка на смену пароля', () => {
    render(
      <AdminShell admin={admin}>
        <div>content</div>
      </AdminShell>,
    )

    expect(screen.getByRole('link', { name: /сменить пароль/i })).toHaveAttribute(
      'href',
      '/admin/account',
    )
  })

  it('пароль по умолчанию: заметный баннер со ссылкой на смену', () => {
    render(
      <AdminShell admin={{ ...admin, mustChangePassword: true }}>
        <div>content</div>
      </AdminShell>,
    )

    const banner = screen.getByRole('status')
    expect(banner).toHaveTextContent(/пароль по умолчанию/i)
    expect(within(banner).getByRole('link', { name: /сменить пароль/i })).toHaveAttribute(
      'href',
      '/admin/account',
    )
  })

  it('обычный пароль: баннера нет', () => {
    render(
      <AdminShell admin={{ ...admin, mustChangePassword: false }}>
        <div>content</div>
      </AdminShell>,
    )

    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('renders admin email and role in the topbar', () => {
    render(
      <AdminShell admin={admin}>
        <div>content</div>
      </AdminShell>,
    )
    expect(screen.getByText('admin@example.com')).toBeInTheDocument()
    expect(screen.getByText('admin')).toBeInTheDocument()
  })

  it('marks the exact /admin link active on dashboard', () => {
    mockPathname.mockReturnValue('/admin')
    render(
      <AdminShell admin={admin}>
        <div>content</div>
      </AdminShell>,
    )
    const nav = screen.getByRole('navigation', { name: 'Админ навигация' })
    expect(within(nav).getByRole('link', { name: 'Главная' })).toHaveAttribute(
      'aria-current',
      'page',
    )
    expect(within(nav).getByRole('link', { name: 'Товары' })).not.toHaveAttribute('aria-current')
  })

  it('does not mark /admin active on /admin/products (exact match)', () => {
    mockPathname.mockReturnValue('/admin/products')
    render(
      <AdminShell admin={admin}>
        <div>content</div>
      </AdminShell>,
    )
    const nav = screen.getByRole('navigation', { name: 'Админ навигация' })
    expect(within(nav).getByRole('link', { name: 'Главная' })).not.toHaveAttribute('aria-current')
    expect(within(nav).getByRole('link', { name: 'Товары' })).toHaveAttribute(
      'aria-current',
      'page',
    )
  })

  it('treats nested product route as active "Товары"', () => {
    mockPathname.mockReturnValue('/admin/products/some-product')
    render(
      <AdminShell admin={admin}>
        <div>content</div>
      </AdminShell>,
    )
    const nav = screen.getByRole('navigation', { name: 'Админ навигация' })
    expect(within(nav).getByRole('link', { name: 'Товары' })).toHaveAttribute(
      'aria-current',
      'page',
    )
  })

  it('renders children in the main area', () => {
    render(
      <AdminShell admin={admin}>
        <div data-testid="child">hello child</div>
      </AdminShell>,
    )
    expect(screen.getByTestId('child')).toHaveTextContent('hello child')
  })

  it('clicking "Выйти" calls logout endpoint with CSRF header and redirects', async () => {
    const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }))
    globalThis.fetch = fetchMock as unknown as typeof fetch

    render(
      <AdminShell admin={admin}>
        <div>content</div>
      </AdminShell>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Выйти' }))

    // Let the async handler resolve.
    await vi.waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1)
    })
    const call = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    const [url, init] = call
    expect(url).toMatch(/\/api\/auth\/logout$/)
    expect(init.method).toBe('POST')
    expect(init.credentials).toBe('include')
    expect((init.headers as Record<string, string>)['X-CSRF-Token']).toBe('test-csrf')

    await vi.waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith('/admin/login')
    })
    expect(mockRefresh).toHaveBeenCalled()
  })

  it('админ видит «Отзывы за химикоины» с числом ожидающих', async () => {
    countMock.mockResolvedValue({ pending: 3 })
    render(
      <AdminShell admin={admin}>
        <div>content</div>
      </AdminShell>,
    )
    const link = screen.getByRole('link', { name: /Отзывы за химикоины/ })
    expect(link).toHaveAttribute('href', '/admin/review-bonus')
    await waitFor(() => expect(link).toHaveTextContent('3'))
  })

  it('нет ожидающих или ошибка запроса — числа нет', async () => {
    countMock.mockRejectedValue(new Error('network'))
    render(
      <AdminShell admin={admin}>
        <div>content</div>
      </AdminShell>,
    )
    await waitFor(() => expect(countMock).toHaveBeenCalled())
    const link = screen.getByRole('link', { name: /Отзывы за химикоины/ })
    expect(link).toHaveTextContent(/^Отзывы за химикоины$/)
  })

  it('после события «заявки изменились» счётчик перечитывается', async () => {
    countMock.mockResolvedValue({ pending: 3 })
    render(
      <AdminShell admin={admin}>
        <div>content</div>
      </AdminShell>,
    )
    const link = screen.getByRole('link', { name: /Отзывы за химикоины/ })
    await waitFor(() => expect(link).toHaveTextContent('3'))
    countMock.mockResolvedValue({ pending: 2 })
    notifyReviewBonusChanged()
    await waitFor(() => expect(link).toHaveTextContent('2'))
    expect(countMock).toHaveBeenCalledTimes(2)
  })

  it('редактор: событие не вызывает запрос счётчика', () => {
    render(
      <AdminShell admin={{ ...admin, role: 'editor' }}>
        <div>content</div>
      </AdminShell>,
    )
    notifyReviewBonusChanged()
    expect(countMock).not.toHaveBeenCalled()
  })

  it('редактор не видит пункт, запрос счётчика не уходит', () => {
    render(
      <AdminShell admin={{ ...admin, role: 'editor' }}>
        <div>content</div>
      </AdminShell>,
    )
    expect(screen.queryByRole('link', { name: /Отзывы за химикоины/ })).not.toBeInTheDocument()
    expect(countMock).not.toHaveBeenCalled()
  })
})
