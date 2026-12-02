import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import {
  ROULETTE_TIER_LABELS,
  type RouletteReelCard,
  type RouletteTier,
} from '@ximi4ka-shop/shared/types/roulette'
import { ROULETTE_SPIN_DURATION_S } from '@/lib/roulette'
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
})

describe('<RouletteReel>', () => {
  it('лента — декоративная (aria-hidden), без выигрыша — заглушки с колбой и без картинок', () => {
    render(<RouletteReel won={null} animating={false} onDone={vi.fn()} />)

    const el = screen.getByTestId('roulette-reel')
    expect(el).toHaveAttribute('aria-hidden', 'true')
    expect(el.querySelectorAll('svg.lucide-flask-conical').length).toBeGreaterThan(3)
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
    expect(centre[0].className).not.toMatch(/f5c542/)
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

  it('без картинки и коллажа — иконка колбы, скрытая от скринридеров', () => {
    render(<WinCard prize={card(2, { imageUrl: null, tier: 'rare', name: 'Три кислоты' })} />)

    const win = screen.getByTestId('roulette-win')
    expect(win.querySelectorAll('img')).toHaveLength(0)
    const flask = win.querySelector('svg.lucide-flask-conical')
    expect(flask).not.toBeNull()
    expect(flask).toHaveAttribute('aria-hidden', 'true')
  })
})
