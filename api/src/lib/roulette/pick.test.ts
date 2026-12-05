import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ROULETTE_REEL_LENGTH,
  ROULETTE_TIERS,
  ROULETTE_TIER_WEIGHTS,
  ROULETTE_WEIGHT_TOTAL,
  ROULETTE_WIN_INDEX,
  type RouletteTier,
} from '@ximi4ka-shop/shared/types/roulette'

const { randomIntSpy } = vi.hoisted(() => ({ randomIntSpy: vi.fn() }))
vi.mock('node:crypto', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:crypto')>()
  return { ...actual, randomInt: randomIntSpy }
})

import {
  pickPrize,
  resolveTier,
  rollTier,
  toReelCard,
  type Rng,
  type RoulettePoolProduct,
  type RoulettePools,
} from './pick.js'

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
function seeded(seed: number): Rng {
  const next = mulberry32(seed)
  return (n) => Math.floor(next() * n)
}

function product(tier: RouletteTier, i: number): RoulettePoolProduct {
  return {
    id: `${tier}-${i}`,
    slug: `${tier}-${i}`,
    name: `Товар ${tier} ${i}`,
    sku: null,
    priceRub: 100,
    imageUrl: `/img/${tier}-${i}.jpg`,
  }
}
function pools(counts: Partial<Record<RouletteTier, number>>): RoulettePools {
  const out = {} as RoulettePools
  for (const t of ROULETTE_TIERS) {
    out[t] = Array.from({ length: counts[t] ?? 0 }, (_, i) => product(t, i))
  }
  return out
}
const fixed =
  (v: number): Rng =>
  () =>
    v

beforeEach(() => randomIntSpy.mockReset())

describe('rollTier', () => {
  it('распределение на 100 000 прогонов — в пределах 4σ', () => {
    const rng = seeded(20261130)
    const n = 100_000
    const counts: Record<string, number> = Object.fromEntries(ROULETTE_TIERS.map((t) => [t, 0]))
    for (let i = 0; i < n; i++) counts[rollTier(rng)]++
    for (const t of ROULETTE_TIERS) {
      const p = ROULETTE_TIER_WEIGHTS[t] / ROULETTE_WEIGHT_TOTAL
      expect(Math.abs(counts[t] / n - p)).toBeLessThanOrEqual(4 * Math.sqrt((p * (1 - p)) / n))
    }
  })

  it('границы: 0 и 599 — common, 600 — uncommon, 994 — epic, 995 — legendary', () => {
    expect(rollTier(fixed(0))).toBe('common')
    expect(rollTier(fixed(599))).toBe('common')
    expect(rollTier(fixed(600))).toBe('uncommon')
    expect(rollTier(fixed(849))).toBe('uncommon')
    expect(rollTier(fixed(850))).toBe('rare')
    expect(rollTier(fixed(949))).toBe('rare')
    expect(rollTier(fixed(950))).toBe('epic')
    expect(rollTier(fixed(994))).toBe('epic')
    expect(rollTier(fixed(995))).toBe('legendary')
    expect(rollTier(fixed(999))).toBe('legendary')
  })

  it('запрашивает случайное число из диапазона ROULETTE_WEIGHT_TOTAL', () => {
    const rng = vi.fn<Rng>(() => 0)
    rollTier(rng)
    expect(rng).toHaveBeenCalledWith(ROULETTE_WEIGHT_TOTAL)
  })
})

describe('resolveTier', () => {
  it('непустой пул — та же редкость', () => {
    expect(resolveTier('rare', pools({ rare: 1, common: 1 }))).toBe('rare')
  })
  it('пустой пул → ближайшая нижняя', () => {
    expect(resolveTier('epic', pools({ common: 1, rare: 1 }))).toBe('rare')
  })
  it('нижних нет → ближайшая верхняя', () => {
    expect(resolveTier('common', pools({ epic: 1, legendary: 1 }))).toBe('epic')
  })
  it('нижняя предпочтительнее верхней', () => {
    expect(resolveTier('rare', pools({ common: 1, legendary: 1 }))).toBe('common')
  })
  it('пусто всё → null', () => {
    expect(resolveTier('rare', pools({}))).toBeNull()
  })
})

describe('toReelCard', () => {
  it('переносит поля карточки и редкость', () => {
    const p = { ...product('rare', 0), collage: ['/a.jpg', '/b.jpg'] }
    expect(toReelCard(p, 'rare')).toEqual({
      slug: 'rare-0',
      name: 'Товар rare 0',
      imageUrl: '/img/rare-0.jpg',
      collage: ['/a.jpg', '/b.jpg'],
      tier: 'rare',
    })
  })
  it('без коллажа поле collage отсутствует', () => {
    expect('collage' in toReelCard(product('common', 0), 'common')).toBe(false)
  })
})

describe('pickPrize', () => {
  it('пусто всё → null', () => {
    expect(pickPrize(pools({}), seeded(1))).toBeNull()
  })

  it('лента: длина ROULETTE_REEL_LENGTH, reel[winIndex] — приз, winIndex === ROULETTE_WIN_INDEX', () => {
    const p = pools({ common: 3, uncommon: 2, rare: 2, epic: 1, legendary: 1 })
    for (let s = 1; s <= 50; s++) {
      const r = pickPrize(p, seeded(s))!
      expect(r.reel).toHaveLength(ROULETTE_REEL_LENGTH)
      expect(r.winIndex).toBe(ROULETTE_WIN_INDEX)
      expect(r.reel[r.winIndex]).toEqual(toReelCard(r.product, r.tier))
      expect(p[r.tier]).toContain(r.product)
    }
  })

  it('наполнители ленты — только из непустых пулов', () => {
    const r = pickPrize(pools({ common: 2 }), seeded(7))!
    expect(r.tier).toBe('common')
    expect(r.reel.every((c) => c.tier === 'common')).toBe(true)
  })

  it('выпавшая редкость с пустым пулом заменяется ближайшей нижней', () => {
    // редкость всегда выпадает legendary (999 из 1000), индекс товара — 0
    const r = pickPrize(pools({ common: 1, rare: 1 }), (n) =>
      n === ROULETTE_WEIGHT_TOTAL ? 999 : 0,
    )!
    expect(r.tier).toBe('rare')
  })

  it('внутри пула — равновероятно (3 товара, 30 000 прогонов, 4σ)', () => {
    const p = pools({ common: 3 })
    const rng = seeded(424242)
    const n = 30_000
    const counts: Record<string, number> = {}
    for (let i = 0; i < n; i++) {
      const r = pickPrize(p, rng)!
      counts[r.product.id] = (counts[r.product.id] ?? 0) + 1
    }
    const pr = 1 / 3
    for (const id of ['common-0', 'common-1', 'common-2']) {
      expect(Math.abs(counts[id] / n - pr)).toBeLessThanOrEqual(4 * Math.sqrt((pr * (1 - pr)) / n))
    }
  })

  it('по умолчанию — crypto.randomInt', () => {
    randomIntSpy.mockImplementation(() => 0)
    const r = pickPrize(pools({ common: 2 }))!
    expect(randomIntSpy).toHaveBeenCalled()
    expect(r.tier).toBe('common')
    expect(r.product.id).toBe('common-0')
  })
})
