import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import {
  ROULETTE_TIER_LABELS,
  type RouletteReelCard,
  type RouletteTier,
} from '@ximi4ka-shop/shared/types/roulette'
import { ROULETTE_SPIN_DURATION_S, reelTargetX } from '@/lib/roulette'
import { RouletteReel, WinCard } from './RouletteReel'

const TIERS: RouletteTier[] = ['common', 'uncommon', 'rare', 'epic', 'legendary']

function card(i: number, overrides: Partial<RouletteReelCard> = {}): RouletteReelCard {
  return {
    slug: `reagent-${i}`,
    name: `Реактив ${i}`,
    imageUrl: `/uploads/r${i}.webp`,
    tier: TIERS[i % TIERS.length],
    ...overrides,
  }
}

const reel: RouletteReelCard[] = Array.from({ length: 50 }, (_, i) => card(i))
reel[44] = card(44, { slug: 'himichka-30', name: 'Химичка 3.0', tier: 'legendary' })

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

/** Разметка в новой системе: без lj-классов, hex-цветов, числовых скруглений и слоёв. */
const LEGACY_MARKUP = /lj-|#[0-9a-f]{3,8}\b|rounded-\[\d|z-\[\d/i

describe('<RouletteReel>', () => {
  it('лента — декоративная (aria-hidden), без выигрыша — подарки по редкостям и без картинок', () => {
    render(<RouletteReel won={null} animating={false} onDone={vi.fn()} />)

    const el = screen.getByTestId('roulette-reel')
    expect(el).toHaveAttribute('aria-hidden', 'true')
    const gifts = [...el.querySelectorAll<SVGElement>('svg.x-gift')].map((g) => g.dataset.gift)
    expect(gifts).toEqual(['common', 'uncommon', 'rare', 'mystery', 'epic', 'legendary', 'common'])
    // заглушки до прокрутки качаются
    el.querySelectorAll('svg.x-gift').forEach((g) => expect(g).toHaveClass('x-gift-animated'))
    expect(el.querySelectorAll('img')).toHaveLength(0)
  })

  it('без выигрыша под указателем — нейтральная заглушка, не золотая и без редкости', () => {
    render(<RouletteReel won={null} animating={false} onDone={vi.fn()} />)

    const cards = [
      ...screen.getByTestId('roulette-reel').querySelectorAll<HTMLElement>('[data-placeholder]'),
    ]
    const centre = cards.filter((c) => c.dataset.centre === 'true')
    expect(centre).toHaveLength(1)
    expect(centre[0].dataset.placeholder).toBe('neutral')
    expect(centre[0].className).not.toMatch(/x-tier-/)
    for (const label of Object.values(ROULETTE_TIER_LABELS)) {
      expect(centre[0]).not.toHaveTextContent(label)
    }
  })

  it('с выигрышем рисует 50 карточек, карточка 44 — выигрышная', () => {
    render(<RouletteReel won={{ reel, winIndex: 44 }} animating={false} onDone={vi.fn()} />)

    const el = screen.getByTestId('roulette-reel')
    expect(el.querySelectorAll('[data-placeholder]')).toHaveLength(0)
    expect(el).toHaveTextContent('Химичка 3.0')
    expect(el.querySelectorAll('img')).toHaveLength(50)
  })

  it('animating: onDone вызывается один раз после прокрутки (запасной таймер)', () => {
    vi.useFakeTimers()
    const onDone = vi.fn()
    render(<RouletteReel won={{ reel, winIndex: 44 }} animating onDone={onDone} />)

    act(() => {
      vi.advanceTimersByTime(ROULETTE_SPIN_DURATION_S * 1000 + 200)
    })
    expect(onDone).not.toHaveBeenCalled()

    act(() => {
      vi.advanceTimersByTime(100)
    })
    expect(onDone).toHaveBeenCalledTimes(1)

    act(() => {
      vi.advanceTimersByTime(10_000)
    })
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it('без animating — onDone не вызывается, лента сразу на карточке 44', () => {
    vi.useFakeTimers()
    const onDone = vi.fn()
    render(<RouletteReel won={{ reel, winIndex: 44 }} animating={false} onDone={onDone} />)

    act(() => {
      vi.advanceTimersByTime(ROULETTE_SPIN_DURATION_S * 1000 + 1_000)
    })
    expect(onDone).not.toHaveBeenCalled()
    // jsdom: ширина ленты 0 → запасные 324 px, 3 карточки в кадре; сдвиг ведёт к карточке 44
    const track = screen.getByTestId('roulette-reel').querySelector<HTMLElement>('div.flex.w-max')
    expect(track?.style.transform).toMatch(/translateX\(-/)
  })

  it('без animating сдвиг равен reelTargetX(winIndex) для замеренной ширины ленты', async () => {
    // 600 px ≥ 560 → 5 карточек в кадре: (600 − 4 × 8) / 5 = 113,6 px
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(600)
    render(<RouletteReel won={{ reel, winIndex: 44 }} animating={false} onDone={vi.fn()} />)

    const track = screen.getByTestId('roulette-reel').querySelector<HTMLElement>('div.flex.w-max')
    const x = reelTargetX(44, 113.6, 8, 600)
    expect(x).toBeCloseTo(-5107.2)
    // замер ширины приходит после первого кадра (там запасные 324 px), framer
    // доводит x до новой цели на следующем кадре
    await waitFor(() => expect(track?.style.transform).toBe(`translateX(${x}px)`))
  })

  it('в разметке ленты нет lj-классов, hex и числовых скруглений', () => {
    const { container, rerender } = render(
      <RouletteReel won={null} animating={false} onDone={vi.fn()} />,
    )
    expect(container.innerHTML).not.toMatch(LEGACY_MARKUP)

    rerender(<RouletteReel won={{ reel, winIndex: 44 }} animating={false} onDone={vi.fn()} />)
    expect(container.querySelectorAll('img')).toHaveLength(50)
    expect(container.innerHTML).not.toMatch(LEGACY_MARKUP)
  })

  it('карточки ленты — тёмная роль card без стекла, нижняя грань и подсветка цветом редкости', () => {
    render(<RouletteReel won={{ reel, winIndex: 44 }} animating={false} onDone={vi.fn()} />)

    const el = screen.getByTestId('roulette-reel')
    const cards = [...el.querySelectorAll<HTMLElement>('[data-tier]')]
    expect(cards).toHaveLength(50)
    for (const c of cards) {
      expect(c.className).toContain('rounded-[var(--x-radius-card)]')
      expect(c.className).toContain('bg-[var(--x-night-2)]')
      expect(c.className).toContain('border-b-[6px]')
      // отсвет снизу вверх цветом редкости
      expect(c.className).toContain('linear-gradient(to_top,color-mix(in_oklch,var(--tier)')
      expect(c.className).toContain(`border-[var(--x-tier-${c.dataset.tier})]`)
      expect(c.className).toContain(`shadow-[0_0_`)
      expect(c.className).not.toMatch(/x-glass|backdrop/)
      // подпись — светлым по тёмной карточке
      expect(c.querySelector('p')?.className).toContain('text-[var(--x-on-night)]')
    }
    expect(el.innerHTML).toContain('var(--x-lime)')
    // края ленты гаснут маской — без полос цвета фона по краям
    expect(el.className).toContain('mask-image')
  })
})

describe('<WinCard>', () => {
  it('имя, метка редкости и дочерний текст состояния', () => {
    render(
      <WinCard prize={reel[44]}>
        <p>Положим в посылку</p>
      </WinCard>,
    )

    const win = screen.getByTestId('roulette-win')
    expect(win).toHaveTextContent('Химичка 3.0')
    expect(win).toHaveTextContent('легендарный')
    expect(win).toHaveTextContent('Положим в посылку')
  })

  it('роль panel на ночном стекле, редкость — точкой цвета редкости, текст светлый', () => {
    const { container } = render(<WinCard prize={reel[44]} />)

    const win = screen.getByTestId('roulette-win')
    expect(win.className).toMatch(/\bx-glass\b/)
    expect(win.className).toContain('x-glass-night')
    expect(win.className).toContain('rounded-[var(--x-radius-panel)]')
    const dot = win.querySelector<HTMLElement>('[data-tier-dot]')
    expect(dot?.className).toContain('bg-[var(--tier)]')
    // цвет редкости — только рамки и точка, текст метки — --x-on-night
    const label = screen.getByText(/Выпало · легендарный/)
    expect(label.className).toContain('text-[var(--x-on-night)]')
    expect(label.className).not.toContain('var(--tier)')
    expect(container.innerHTML).not.toMatch(LEGACY_MARKUP)
  })

  it('комплект без картинки — коллаж из картинок состава', () => {
    const collage = ['a', 'b', 'c', 'd'].map((x) => `/uploads/${x}.webp`)
    render(
      <WinCard prize={card(1, { imageUrl: null, collage, tier: 'rare', name: 'Мини-набор' })} />,
    )

    const win = screen.getByTestId('roulette-win')
    // next/image ведёт через оптимизатор: исходный адрес — в параметре url
    const srcs = Array.from(win.querySelectorAll('img')).map((i) => i.getAttribute('src') ?? '')
    expect(srcs).toHaveLength(4)
    collage.forEach((url, i) => expect(srcs[i]).toContain(encodeURIComponent(url)))
    expect(win).toHaveTextContent('редкий')
  })

  it('без картинки и коллажа — подарок цвета редкости, скрытый от скринридеров и качается', () => {
    render(<WinCard prize={card(2, { imageUrl: null, tier: 'rare', name: 'Три кислоты' })} />)

    const win = screen.getByTestId('roulette-win')
    expect(win.querySelectorAll('img')).toHaveLength(0)
    const gift = win.querySelector('svg.x-gift')
    expect(gift).not.toBeNull()
    expect(gift).toHaveAttribute('data-gift', 'rare')
    expect(gift).toHaveAttribute('aria-hidden', 'true')
    expect(gift).toHaveClass('x-gift-animated')
  })

  it('в ленте прокрутки подарок без картинки стоит — 50 анимаций на ходу не крутятся', () => {
    const plain = Array.from({ length: 50 }, (_, i) => card(i, { imageUrl: null, collage: [] }))
    render(<RouletteReel won={{ reel: plain, winIndex: 44 }} animating={false} onDone={vi.fn()} />)

    const gifts = screen.getByTestId('roulette-reel').querySelectorAll('svg.x-gift')
    expect(gifts).toHaveLength(50)
    gifts.forEach((g) => expect(g).not.toHaveClass('x-gift-animated'))
  })
})
