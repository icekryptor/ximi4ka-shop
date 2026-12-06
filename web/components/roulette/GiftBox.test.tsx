import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ROULETTE_TIERS, type RouletteTier } from '@ximi4ka-shop/shared/types/roulette'
import { GiftBox } from './GiftBox'

function gift(tier: RouletteTier | null, animated?: boolean) {
  const { container } = render(<GiftBox tier={tier} animated={animated} />)
  return container.querySelector('svg.x-gift') as SVGSVGElement
}

/** Сколько «украшений» у подарка: узоры, ореол, лучи, искры, блик. */
function decorCount(svg: SVGSVGElement): number {
  return svg.querySelectorAll('pattern, .x-gift-halo, .x-gift-rays, .x-gift-spark, .x-gift-shine')
    .length
}

describe('<GiftBox>', () => {
  it('декоративный: aria-hidden, без фокуса, редкость — в data-gift', () => {
    const svg = gift('rare')
    expect(svg).toHaveAttribute('aria-hidden', 'true')
    expect(svg).toHaveAttribute('focusable', 'false')
    expect(svg).toHaveAttribute('data-gift', 'rare')
  })

  it('чем выше редкость, тем больше украшений', () => {
    const counts = ROULETTE_TIERS.map((t) => decorCount(gift(t)))
    for (let i = 1; i < counts.length; i++) {
      expect(counts[i]).toBeGreaterThanOrEqual(counts[i - 1])
    }
    expect(counts[counts.length - 1]).toBeGreaterThan(counts[0])
  })

  it('серый — без банта и узоров, легендарный — лучи, блик и прыгающая крышка', () => {
    const common = gift('common')
    expect(common.querySelector('pattern')).toBeNull()
    expect(common.querySelector('.x-gift-rays')).toBeNull()

    const legendary = gift('legendary')
    expect(legendary.querySelector('.x-gift-rays')).not.toBeNull()
    expect(legendary.querySelector('.x-gift-shine')).not.toBeNull()
    expect(legendary.querySelector('.x-gift-lid')).not.toBeNull()
  })

  it('null — загадочный подарок с «?», без цвета редкости', () => {
    const svg = gift(null)
    expect(svg).toHaveAttribute('data-gift', 'mystery')
    expect(svg).toHaveTextContent('?')
    expect(svg.innerHTML).not.toMatch(/x-tier-/)
  })

  it('id градиентов уникальны и годятся для url(#…)', () => {
    const { container } = render(
      <>
        <GiftBox tier="epic" />
        <GiftBox tier="epic" />
      </>,
    )
    const ids = [...container.querySelectorAll('[id]')].map((n) => n.id)
    expect(new Set(ids).size).toBe(ids.length)
    ids.forEach((id) => expect(id).toMatch(/^[a-zA-Z][a-zA-Z0-9_-]*$/))
  })

  it('animated=false — без класса движения', () => {
    expect(gift('epic')).toHaveClass('x-gift-animated')
    expect(gift('epic', false)).not.toHaveClass('x-gift-animated')
  })
})
