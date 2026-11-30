import { randomInt } from 'node:crypto'
import {
  ROULETTE_REEL_LENGTH,
  ROULETTE_TIERS,
  ROULETTE_TIER_WEIGHTS,
  ROULETTE_WEIGHT_TOTAL,
  ROULETTE_WIN_INDEX,
  type RouletteReelCard,
  type RouletteTier,
} from '@ximi4ka-shop/shared/types/roulette'

/** Целое из [0, maxExclusive). В тестах подставляется детерминированный. */
export type Rng = (maxExclusive: number) => number

export const cryptoRng: Rng = (maxExclusive) => randomInt(maxExclusive)

export interface RoulettePoolProduct {
  id: string
  slug: string
  name: string
  sku: string | null
  priceRub: number
  imageUrl: string | null
  collage?: string[]
}

export type RoulettePools = Record<RouletteTier, RoulettePoolProduct[]>

/** Выбор редкости по весам в промилле. */
export function rollTier(rng: Rng): RouletteTier {
  const r = rng(ROULETTE_WEIGHT_TOTAL)
  let acc = 0
  for (const tier of ROULETTE_TIERS) {
    acc += ROULETTE_TIER_WEIGHTS[tier]
    if (r < acc) return tier
  }
  return ROULETTE_TIERS[ROULETTE_TIERS.length - 1]
}

/** Пустой пул → ближайшая нижняя непустая, затем ближайшая верхняя; пусто всё → null. */
export function resolveTier(rolled: RouletteTier, pools: RoulettePools): RouletteTier | null {
  const idx = ROULETTE_TIERS.indexOf(rolled)
  for (let i = idx; i >= 0; i--) {
    if (pools[ROULETTE_TIERS[i]].length > 0) return ROULETTE_TIERS[i]
  }
  for (let i = idx + 1; i < ROULETTE_TIERS.length; i++) {
    if (pools[ROULETTE_TIERS[i]].length > 0) return ROULETTE_TIERS[i]
  }
  return null
}

export function toReelCard(p: RoulettePoolProduct, tier: RouletteTier): RouletteReelCard {
  const card: RouletteReelCard = { slug: p.slug, name: p.name, imageUrl: p.imageUrl, tier }
  if (p.collage && p.collage.length > 0) card.collage = p.collage
  return card
}

function pickFromPool(pools: RoulettePools, tier: RouletteTier, rng: Rng): RoulettePoolProduct {
  const pool = pools[tier]
  return pool[rng(pool.length)]
}

export function pickPrize(
  pools: RoulettePools,
  rng: Rng = cryptoRng,
): {
  tier: RouletteTier
  product: RoulettePoolProduct
  reel: RouletteReelCard[]
  winIndex: number
} | null {
  const tier = resolveTier(rollTier(rng), pools)
  if (!tier) return null
  const product = pickFromPool(pools, tier, rng)
  const reel: RouletteReelCard[] = []
  for (let i = 0; i < ROULETTE_REEL_LENGTH; i++) {
    if (i === ROULETTE_WIN_INDEX) {
      reel.push(toReelCard(product, tier))
      continue
    }
    // pools не пусты хотя бы в одной редкости, resolveTier вернёт непустую
    const fillerTier = resolveTier(rollTier(rng), pools)!
    reel.push(toReelCard(pickFromPool(pools, fillerTier, rng), fillerTier))
  }
  return { tier, product, reel, winIndex: ROULETTE_WIN_INDEX }
}
