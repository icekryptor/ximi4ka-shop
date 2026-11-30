import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import {
  ROULETTE_TIER_LABELS,
  type PublicOrderSpin,
  type RouletteReelCard,
  type RouletteTier,
} from '@ximi4ka-shop/shared/types/roulette'
import { spinOrder } from '@/lib/api'
import { RouletteBlock } from './RouletteBlock'

vi.mock('@/lib/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api')>()),
  spinOrder: vi.fn(),
}))

// R9: только useReducedMotion; LazyMotion остаётся настоящим для MotionRoot.
const motion = vi.hoisted(() => ({ reduce: false }))
vi.mock('framer-motion', async (importOriginal) => ({
  ...(await importOriginal<typeof import('framer-motion')>()),
  useReducedMotion: () => motion.reduce,
}))

const spinOrderMock = vi.mocked(spinOrder)

const TIERS: RouletteTier[] = ['common', 'uncommon', 'rare', 'epic', 'legendary']
const WIN_TEXT = /положим в посылку вместе с заказом/i

function card(i: number, overrides: Partial<RouletteReelCard> = {}): RouletteReelCard {
  return {
    slug: `reagent-${i}`,
    name: `Реактив ${i}`,
    imageUrl: `/uploads/r${i}.webp`,
    tier: TIERS[i % TIERS.length],
    ...overrides,
  }
}

function spunSpin(prize: Partial<RouletteReelCard> = {}): PublicOrderSpin {
  const reel = Array.from({ length: 50 }, (_, i) => card(i))
  reel[44] = card(44, {
    slug: 'himichka-30',
    name: 'Химичка 3.0',
    imageUrl: '/uploads/h30.webp',
    tier: 'legendary',
    ...prize,
  })
  return { status: 'spun', reel, winIndex: 44, prize: reel[44], spunBy: 'customer' }
}

const PENDING: PublicOrderSpin = { status: 'pending' }

async function flush() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0)
  })
}

beforeEach(() => {
  motion.reduce = false
  spinOrderMock.mockReset()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('<RouletteBlock>', () => {
  it('pending: заголовок, кнопка «Крутить» и ссылка на правила', () => {
    render(<RouletteBlock orderNumber="XM-1" token="tok" spin={PENDING} onSpun={vi.fn()} />)

    expect(
      screen.getByRole('heading', { name: 'Новогодняя рулетка: ещё один подарок к заказу' }),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /крутить/i })).toBeEnabled()
    expect(screen.getByRole('link', { name: 'Правила акции' })).toHaveAttribute(
      'href',
      '/ruletka-pravila',
    )
    expect(screen.queryByText(WIN_TEXT)).not.toBeInTheDocument()
  })

  it('лента — декоративная (aria-hidden), до нажатия — заглушки с колбой', () => {
    render(<RouletteBlock orderNumber="XM-1" token="tok" spin={PENDING} onSpun={vi.fn()} />)

    const reel = screen.getByTestId('roulette-reel')
    expect(reel).toHaveAttribute('aria-hidden', 'true')
    expect(reel.querySelectorAll('svg.lucide-flask-conical').length).toBeGreaterThan(3)
    expect(reel.querySelectorAll('img')).toHaveLength(0)
  })

  it('до нажатия под указателем — нейтральная заглушка, не золотая и без редкости', () => {
    render(<RouletteBlock orderNumber="XM-1" token="tok" spin={PENDING} onSpun={vi.fn()} />)

    const reel = screen.getByTestId('roulette-reel')
    const cards = [...reel.querySelectorAll<HTMLElement>('[data-placeholder]')]
    const centre = cards.filter((c) => c.dataset.centre === 'true')
    expect(centre).toHaveLength(1)
    expect(centre[0].dataset.placeholder).toBe('neutral')
    expect(centre[0].className).not.toMatch(/f5c542/)
    for (const label of Object.values(ROULETTE_TIER_LABELS)) {
      expect(centre[0]).not.toHaveTextContent(label)
    }
  })

  it('клик: один запрос спина, кнопка заблокирована, приз — только после остановки ленты', async () => {
    vi.useFakeTimers()
    spinOrderMock.mockResolvedValue(spunSpin())
    const onSpun = vi.fn()
    render(<RouletteBlock orderNumber="XM-1" token="tok" spin={PENDING} onSpun={onSpun} />)

    const button = screen.getByTestId('roulette-spin')
    fireEvent.click(button)
    fireEvent.click(button)
    await flush()

    expect(spinOrderMock).toHaveBeenCalledTimes(1)
    expect(spinOrderMock).toHaveBeenCalledWith('XM-1', 'tok')
    expect(screen.getByTestId('roulette-spin')).toBeDisabled()
    // лента уже из ответа: карточка 44 видна в ленте, но карточки выигрыша нет
    expect(within(screen.getByTestId('roulette-reel')).getByText('Химичка 3.0')).toBeInTheDocument()

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_900)
    })
    expect(screen.queryByText(WIN_TEXT)).not.toBeInTheDocument()
    expect(screen.queryByTestId('roulette-win')).not.toBeInTheDocument()
    expect(onSpun).not.toHaveBeenCalled()

    await act(async () => {
      await vi.advanceTimersByTimeAsync(600)
    })
    const win = screen.getByTestId('roulette-win')
    expect(win).toHaveTextContent('Химичка 3.0')
    expect(win).toHaveTextContent('легендарный')
    expect(win).toHaveTextContent('Положим в посылку вместе с заказом')
    expect(onSpun).toHaveBeenCalledTimes(1)
    expect(screen.queryByTestId('roulette-spin')).not.toBeInTheDocument()
  })

  it('результат объявляется в aria-live', async () => {
    motion.reduce = true
    spinOrderMock.mockResolvedValue(spunSpin())
    render(<RouletteBlock orderNumber="XM-1" token="tok" spin={PENDING} onSpun={vi.fn()} />)

    const live = screen.getByTestId('roulette-live')
    expect(live).toHaveAttribute('aria-live', 'polite')
    fireEvent.click(screen.getByTestId('roulette-spin'))

    expect(await within(live).findByText(WIN_TEXT)).toBeInTheDocument()
    expect(live).toHaveTextContent('Химичка 3.0')
  })

  it('prefers-reduced-motion: приз сразу после ответа, без таймера', async () => {
    vi.useFakeTimers()
    motion.reduce = true
    spinOrderMock.mockResolvedValue(spunSpin())
    const onSpun = vi.fn()
    render(<RouletteBlock orderNumber="XM-1" token="tok" spin={PENDING} onSpun={onSpun} />)

    fireEvent.click(screen.getByTestId('roulette-spin'))
    await flush()

    expect(screen.getByTestId('roulette-win')).toHaveTextContent('Химичка 3.0')
    expect(onSpun).toHaveBeenCalledTimes(1)
  })

  it('спин уже выполнен (перезагрузка, автоспин) — сразу карточка выигрыша, без кнопки и запроса', () => {
    const onSpun = vi.fn()
    render(
      <RouletteBlock
        orderNumber="XM-1"
        token="tok"
        spin={{ ...spunSpin(), spunBy: 'auto' }}
        onSpun={onSpun}
      />,
    )

    expect(screen.getByTestId('roulette-win')).toHaveTextContent('Химичка 3.0')
    expect(screen.getByText(WIN_TEXT)).toBeInTheDocument()
    expect(screen.queryByTestId('roulette-spin')).not.toBeInTheDocument()
    expect(spinOrderMock).not.toHaveBeenCalled()
    expect(onSpun).not.toHaveBeenCalled()
  })

  it('автоспин, пока страница открыта (pending → spun в пропсах) — сразу выигрыш', () => {
    const { rerender } = render(
      <RouletteBlock orderNumber="XM-1" token="tok" spin={PENDING} onSpun={vi.fn()} />,
    )
    rerender(
      <RouletteBlock
        orderNumber="XM-1"
        token="tok"
        spin={{ ...spunSpin(), spunBy: 'auto' }}
        onSpun={vi.fn()}
      />,
    )

    expect(screen.getByTestId('roulette-win')).toHaveTextContent('Химичка 3.0')
    expect(spinOrderMock).not.toHaveBeenCalled()
  })

  it('новые пропсы spin во время прокрутки не сбрасывают анимацию', async () => {
    vi.useFakeTimers()
    spinOrderMock.mockResolvedValue(spunSpin())
    const onSpun = vi.fn()
    const { rerender } = render(
      <RouletteBlock orderNumber="XM-1" token="tok" spin={PENDING} onSpun={onSpun} />,
    )
    fireEvent.click(screen.getByTestId('roulette-spin'))
    await flush()

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000)
    })
    rerender(<RouletteBlock orderNumber="XM-1" token="tok" spin={spunSpin()} onSpun={onSpun} />)
    expect(screen.queryByTestId('roulette-win')).not.toBeInTheDocument()

    await act(async () => {
      await vi.advanceTimersByTimeAsync(4_500)
    })
    expect(screen.getByTestId('roulette-win')).toBeInTheDocument()
    expect(onSpun).toHaveBeenCalledTimes(1)
  })

  it('skipped — «Рулетка сегодня отдыхает», без кнопки', () => {
    render(
      <RouletteBlock
        orderNumber="XM-1"
        token="tok"
        spin={{ status: 'skipped' }}
        onSpun={vi.fn()}
      />,
    )

    expect(screen.getByText(/рулетка сегодня отдыхает/i)).toBeInTheDocument()
    expect(screen.queryByTestId('roulette-spin')).not.toBeInTheDocument()
    expect(screen.queryByTestId('roulette-win')).not.toBeInTheDocument()
  })

  it('ответ спина skipped (заказ ушёл дальше) — «Рулетка сегодня отдыхает»', async () => {
    spinOrderMock.mockResolvedValue({ status: 'skipped', spunBy: 'customer' })
    const onSpun = vi.fn()
    render(<RouletteBlock orderNumber="XM-1" token="tok" spin={PENDING} onSpun={onSpun} />)

    fireEvent.click(screen.getByTestId('roulette-spin'))

    expect(await screen.findByText(/рулетка сегодня отдыхает/i)).toBeInTheDocument()
    expect(screen.queryByTestId('roulette-win')).not.toBeInTheDocument()
    expect(onSpun).toHaveBeenCalledTimes(1)
  })

  it('ошибка запроса — дружелюбное сообщение, кнопка снова активна, повтор работает', async () => {
    spinOrderMock.mockRejectedValueOnce(new Error('network')).mockResolvedValueOnce(spunSpin())
    motion.reduce = true
    render(<RouletteBlock orderNumber="XM-1" token="tok" spin={PENDING} onSpun={vi.fn()} />)

    fireEvent.click(screen.getByTestId('roulette-spin'))

    expect(await screen.findByText('Не получилось — попробуйте ещё раз')).toBeInTheDocument()
    const button = screen.getByTestId('roulette-spin')
    expect(button).toBeEnabled()
    expect(screen.getByRole('heading', { name: /новогодняя рулетка/i })).toBeInTheDocument()

    fireEvent.click(button)
    expect(await screen.findByTestId('roulette-win')).toHaveTextContent('Химичка 3.0')
    expect(spinOrderMock).toHaveBeenCalledTimes(2)
    expect(screen.queryByText('Не получилось — попробуйте ещё раз')).not.toBeInTheDocument()
  })

  it('приз-комплект без картинки — коллаж из картинок состава', () => {
    const collage = ['a', 'b', 'c', 'd'].map((x) => `/uploads/${x}.webp`)
    render(
      <RouletteBlock
        orderNumber="XM-1"
        token="tok"
        spin={spunSpin({ imageUrl: null, collage, tier: 'rare', name: 'Мини-набор' })}
        onSpun={vi.fn()}
      />,
    )

    const win = screen.getByTestId('roulette-win')
    // next/image ведёт через оптимизатор: исходный адрес — в параметре url
    const srcs = Array.from(win.querySelectorAll('img')).map((i) => i.getAttribute('src') ?? '')
    expect(srcs).toHaveLength(4)
    collage.forEach((url, i) => expect(srcs[i]).toContain(encodeURIComponent(url)))
    expect(win).toHaveTextContent('редкий')
  })

  it('приз без картинки и коллажа — иконка колбы, скрытая от скринридеров', () => {
    render(
      <RouletteBlock
        orderNumber="XM-1"
        token="tok"
        spin={spunSpin({ imageUrl: null, tier: 'rare', name: 'Три кислоты' })}
        onSpun={vi.fn()}
      />,
    )

    const win = screen.getByTestId('roulette-win')
    expect(win.querySelectorAll('img')).toHaveLength(0)
    const flask = win.querySelector('svg.lucide-flask-conical')
    expect(flask).not.toBeNull()
    expect(flask).toHaveAttribute('aria-hidden', 'true')
  })
})
