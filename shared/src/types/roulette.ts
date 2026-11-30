/**
 * Новогодняя рулетка: подарок к заказу от 2900 ₽. Контракт для api и web.
 * Только типы и константы; без runtime-импортов соседних модулей (Turbopack).
 */

export type RouletteTier = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary'

/** От низшей редкости к высшей. */
export const ROULETTE_TIERS: readonly RouletteTier[] = [
  'common',
  'uncommon',
  'rare',
  'epic',
  'legendary',
]

/** Шансы в промилле: 60 / 25 / 10 / 4,5 / 0,5 %. */
export const ROULETTE_TIER_WEIGHTS: Readonly<Record<RouletteTier, number>> = {
  common: 600,
  uncommon: 250,
  rare: 100,
  epic: 45,
  legendary: 5,
}

export const ROULETTE_WEIGHT_TOTAL = 1000

/** Реактив до этой цены включительно — серый пул, дороже — зелёный. */
export const ROULETTE_GREY_MAX_PRICE_RUB = 119

export const ROULETTE_RARE_SLUGS: readonly string[] = [
  'tri-kisloti',
  'mini-nabor',
  'ovr-nabor',
  'cvetnye-reaktivy',
]
export const ROULETTE_EPIC_SLUGS: readonly string[] = ['mini-himichka']
export const ROULETTE_LEGENDARY_SLUGS: readonly string[] = [
  'himichka-30',
  'elektrohimichka',
  'bolshoi-nabor-dlya-oge',
]

export const ROULETTE_TIER_LABELS: Record<RouletteTier, string> = {
  common: 'обычный',
  uncommon: 'необычный',
  rare: 'редкий',
  epic: 'эпический',
  legendary: 'легендарный',
}

/** Состав пулов словами, для страницы правил. Цен отдельных реактивов нет. */
export const ROULETTE_POOL_RULES: Record<RouletteTier, string> = {
  common: `Любой одиночный реактив из каталога ценой до ${ROULETTE_GREY_MAX_PRICE_RUB} ₽ включительно, который есть в наличии.`,
  uncommon: `Любой одиночный реактив из каталога ценой дороже ${ROULETTE_GREY_MAX_PRICE_RUB} ₽, который есть в наличии.`,
  rare: 'Один из мини-комплектов: «Три кислоты», «Мини-набор», «ОВР-набор» или «Цветные реактивы».',
  epic: 'Набор «Мини-химичка».',
  legendary:
    'Один из больших наборов: «Химичка 3.0», «Электрохимичка» или «Большой набор для ОГЭ».',
}

/** Длина ленты анимации и позиция выигрышной карточки в ней. */
export const ROULETTE_REEL_LENGTH = 50
export const ROULETTE_WIN_INDEX = 44

/** Если покупатель не крутит сам, спин выполняется автоматически через это время. */
export const ROULETTE_AUTOSPIN_AFTER_MS = 15 * 60_000

/**
 * Спин, который так и не удалось провести за это время после оплаты (сбой на сервере),
 * пропускается: заказ уходит без приза, чтобы СДЭК и карточка заказа не висели вечно.
 */
export const ROULETTE_STUCK_FALLBACK_MS = 60 * 60_000

export interface RouletteReelCard {
  slug: string
  name: string
  imageUrl: string | null
  /** Картинки состава комплекта для коллажа; у реактива и наборов без состава нет. */
  collage?: string[]
  tier: RouletteTier
}

export type SpinStatus = 'pending' | 'spun' | 'skipped'
export type SpunBy = 'customer' | 'auto'
/** Откуда строка-подарок: порог 2900 ₽ или рулетка. */
export type GiftSource = 'threshold' | 'roulette'

export interface PublicOrderSpin {
  status: SpinStatus
  reel?: RouletteReelCard[]
  winIndex?: number
  prize?: RouletteReelCard
  spunBy?: SpunBy
}
