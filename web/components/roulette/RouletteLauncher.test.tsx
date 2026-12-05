import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import type { RouletteMe } from '@ximi4ka-shop/shared/types/roulette'
import { ROULETTE_AUTO_OPEN_DELAY_MS, ROULETTE_SHOWN_STORAGE_KEY } from '@/lib/roulette'
import { resetRouletteMeCache } from '@/lib/useRouletteMe'
import { RouletteLauncher } from './RouletteLauncher'
// Окно грузится лениво (next/dynamic): модуль прогреваем заранее, чтобы import() в тесте
// отвечал из кеша и не зависел от скорости трансформации.
import './RouletteModal'

const api = vi.hoisted(() => ({ getRouletteMe: vi.fn(), spinRoulette: vi.fn() }))
vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  getRouletteMe: api.getRouletteMe,
  spinRoulette: api.spinRoulette,
}))

const nav = vi.hoisted(() => ({ pathname: '/catalog' }))
vi.mock('next/navigation', () => ({
  usePathname: () => nav.pathname,
  useSearchParams: () => new URLSearchParams(),
}))

const ENABLED: RouletteMe = { rouletteEnabled: true, spin: null }
const CHIP = { name: 'Новогодняя рулетка' }

/** Даёт промисам (ответ /me, ленивый import окна) выполниться при поддельных таймерах. */
async function flush(ms = 0) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

beforeEach(() => {
  resetRouletteMeCache()
  api.getRouletteMe.mockReset().mockResolvedValue(ENABLED)
  api.spinRoulette.mockReset()
  nav.pathname = '/catalog'
  window.localStorage.clear()
  document.body.style.overflow = ''
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('<RouletteLauncher>', () => {
  it('enabled=false — ничего не рендерит и не ходит в api', async () => {
    vi.useFakeTimers()
    const { container } = render(<RouletteLauncher enabled={false} />)
    await flush(ROULETTE_AUTO_OPEN_DELAY_MS + 1000)

    expect(container).toBeEmptyDOMElement()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(api.getRouletteMe).not.toHaveBeenCalled()
    expect(window.localStorage.getItem(ROULETTE_SHOWN_STORAGE_KEY)).toBeNull()
  })

  it.each(['/checkout', '/ru/order/X', '/account', '/ruletka-pravila', '/success'])(
    'на %s — ничего',
    async (path) => {
      vi.useFakeTimers()
      nav.pathname = path
      const { container } = render(<RouletteLauncher enabled />)
      await flush(ROULETTE_AUTO_OPEN_DELAY_MS + 1000)

      expect(container).toBeEmptyDOMElement()
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      expect(api.getRouletteMe).not.toHaveBeenCalled()
      expect(window.localStorage.getItem(ROULETTE_SHOWN_STORAGE_KEY)).toBeNull()
    },
  )

  it.each(['/cart', '/ru/cart'])(
    'на %s значка нет (там строка приза), а окно в первый заход открывается',
    async (path) => {
      vi.useFakeTimers()
      nav.pathname = path
      render(<RouletteLauncher enabled />)
      await flush()

      expect(screen.queryByRole('button', CHIP)).not.toBeInTheDocument()
      await flush(ROULETTE_AUTO_OPEN_DELAY_MS)
      vi.useRealTimers()
      expect(await screen.findByRole('dialog', { name: 'Новогодняя рулетка' })).toBeInTheDocument()
      expect(screen.queryByRole('button', CHIP)).not.toBeInTheDocument()
    },
  )

  it('сервер сказал «выключена» (/me) — значка нет и окно не открывается', async () => {
    vi.useFakeTimers()
    api.getRouletteMe.mockResolvedValue({ rouletteEnabled: false, spin: null })
    render(<RouletteLauncher enabled />)
    await flush(ROULETTE_AUTO_OPEN_DELAY_MS + 1000)

    expect(screen.queryByRole('button', CHIP)).not.toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('первый заход: окно через 6 с, ключ показа записан; второй монтаж с ключом — только значок', async () => {
    vi.useFakeTimers()
    const first = render(<RouletteLauncher enabled />)
    await flush()

    expect(screen.getByRole('button', CHIP)).toBeInTheDocument()
    await flush(ROULETTE_AUTO_OPEN_DELAY_MS - 100)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(window.localStorage.getItem(ROULETTE_SHOWN_STORAGE_KEY)).toBeNull()

    await flush(100)
    vi.useRealTimers()
    expect(await screen.findByRole('dialog', { name: 'Новогодняя рулетка' })).toBeInTheDocument()
    expect(window.localStorage.getItem(ROULETTE_SHOWN_STORAGE_KEY)).not.toBeNull()
    first.unmount()

    vi.useFakeTimers()
    render(<RouletteLauncher enabled />)
    await flush(ROULETTE_AUTO_OPEN_DELAY_MS * 3)
    expect(screen.getByRole('button', CHIP)).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('localStorage бросает — окно всё равно открывается', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError')
    })
    vi.useFakeTimers()
    render(<RouletteLauncher enabled />)
    await flush()
    await flush(ROULETTE_AUTO_OPEN_DELAY_MS)
    vi.useRealTimers()

    expect(await screen.findByRole('dialog', { name: 'Новогодняя рулетка' })).toBeInTheDocument()
  })

  it('клик по значку открывает окно; Escape закрывает и возвращает фокус на значок', async () => {
    window.localStorage.setItem(ROULETTE_SHOWN_STORAGE_KEY, '1')
    render(<RouletteLauncher enabled />)
    const chip = await screen.findByRole('button', CHIP)

    fireEvent.click(chip)
    const dialog = await screen.findByRole('dialog', { name: 'Новогодняя рулетка' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(chip).toHaveAttribute('aria-expanded', 'true')

    fireEvent.keyDown(dialog, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(chip).toHaveFocus()
    expect(chip).toHaveAttribute('aria-expanded', 'false')
  })

  it('открыл значком до 6 с и закрыл — само окно уже не откроется', async () => {
    vi.useFakeTimers()
    render(<RouletteLauncher enabled />)
    await flush()
    fireEvent.click(screen.getByRole('button', CHIP))
    // таймер автопоказа живёт на поддельных часах всё время теста
    await flush(50)
    await flush(50)
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    await flush(ROULETTE_AUTO_OPEN_DELAY_MS * 2)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('через 6 с открыта корзина или другое окно — автопоказ ждёт, пока страница освободится', async () => {
    vi.useFakeTimers()
    render(<RouletteLauncher enabled />)
    await flush()
    document.body.style.overflow = 'hidden'

    await flush(ROULETTE_AUTO_OPEN_DELAY_MS + 3000)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(window.localStorage.getItem(ROULETTE_SHOWN_STORAGE_KEY)).toBeNull()

    document.body.style.overflow = ''
    await flush(1000)
    vi.useRealTimers()
    expect(await screen.findByRole('dialog', { name: 'Новогодняя рулетка' })).toBeInTheDocument()
  })

  it('покупатель печатает в поле — автопоказ ждёт, пока фокус не уйдёт', async () => {
    const input = document.createElement('input')
    document.body.appendChild(input)
    vi.useFakeTimers()
    render(<RouletteLauncher enabled />)
    await flush()
    input.focus()

    await flush(ROULETTE_AUTO_OPEN_DELAY_MS + 3000)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    input.blur()
    await flush(1000)
    vi.useRealTimers()
    expect(await screen.findByRole('dialog', { name: 'Новогодняя рулетка' })).toBeInTheDocument()
    input.remove()
  })

  it('значок — стеклянная капсула в углу на слое sticky', async () => {
    render(<RouletteLauncher enabled />)
    const chip = await screen.findByRole('button', CHIP)

    expect(chip).toHaveClass('fixed', 'right-4', 'bottom-4', 'x-glass', 'rounded-full')
    expect(chip.className).toContain('z-[var(--x-z-sticky)]')
    expect(chip).toHaveTextContent('Рулетка')
    expect(chip.className).not.toMatch(/max-md:bottom-24/)
  })

  it.each(['/product/himichka-30', '/ru/product/himichka-30'])(
    'на %s значок поднят над панелью покупки',
    async (path) => {
      nav.pathname = path
      render(<RouletteLauncher enabled />)

      expect((await screen.findByRole('button', CHIP)).className).toMatch(/max-md:bottom-24/)
    },
  )
})
