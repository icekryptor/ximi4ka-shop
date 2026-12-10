/**
 * Новогодняя рулетка: спин при посещении, приз — к заказу от 3000 ₽. Контракт для api и web.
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

/**
 * Шансы в промилле: 60 / 32,8 / 5 / 2 / 0,2 %. С 10.12.2026 редкий срезан с 10 до 5 %
 * (слишком много заказов шло с призом), эпик — до 2 %, легендарный — до 0,2 %;
 * освободившееся ушло в необычный.
 */
export const ROULETTE_TIER_WEIGHTS: Readonly<Record<RouletteTier, number>> = {
  common: 600,
  uncommon: 328,
  rare: 50,
  epic: 20,
  legendary: 2,
}

export const ROULETTE_WEIGHT_TOTAL = 1000

/** Реактив до этой цены включительно — серый пул, дороже — зелёный. */
export const ROULETTE_GREY_MAX_PRICE_RUB = 119

/** Приз «Месяц полного доступа к обучающей платформе» (learn.ximi4ka.ru), редкий пул. */
export const ROULETTE_LEARN_PRIZE_SLUG = 'learn-platform-month'

/**
 * Нефизические призы: товар-заглушка не опубликован (в каталог, поиск, sitemap и фиды не
 * попадает), но пулы, чекаут и показ спина его принимают — проверки наличия и «не добавка»
 * остаются. В посылку не кладётся: чекаут не считает его в местах, СДЭК его не видит.
 * Доступ выдаёт менеджер вручную после оплаты заказа.
 */
export const ROULETTE_DIGITAL_PRIZE_SLUGS: readonly string[] = [ROULETTE_LEARN_PRIZE_SLUG]

export function isRouletteDigitalPrize(slug: string): boolean {
  return ROULETTE_DIGITAL_PRIZE_SLUGS.includes(slug)
}

export const ROULETTE_RARE_SLUGS: readonly string[] = [
  'tri-kisloti',
  'mini-nabor',
  'ovr-nabor',
  'cvetnye-reaktivy',
  ROULETTE_LEARN_PRIZE_SLUG,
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
  rare: 'Один из мини-комплектов: «Три кислоты», «Мини-набор», «ОВР-набор» или «Цветные реактивы» — либо месяц полного доступа к обучающей платформе learn.ximi4ka.ru.',
  epic: 'Набор «Мини-химичка».',
  legendary:
    'Один из больших наборов: «Химичка 3.0», «Электрохимичка» или «Большой набор для ОГЭ».',
}

/** Длина ленты анимации и позиция выигрышной карточки в ней. */
export const ROULETTE_REEL_LENGTH = 50
export const ROULETTE_WIN_INDEX = 44

/** Приз живёт столько дней с момента спина (expires_at = created_at + 7 дней). */
export const ROULETTE_PRIZE_TTL_DAYS = 7

/** Не больше стольких новых спинов с одного IP (IPv6 — по /64) за скользящие сутки. */
export const ROULETTE_IP_DAILY_LIMIT = 3

export interface RouletteReelCard {
  slug: string
  name: string
  imageUrl: string | null
  /** Картинки состава комплекта для коллажа; у реактива и наборов без состава нет. */
  collage?: string[]
  tier: RouletteTier
}

/** Спин для витрины: без цен, SKU и id товаров. */
export interface RouletteSpinView {
  reel: RouletteReelCard[]
  winIndex: number
  /** = reel[winIndex] */
  prize: RouletteReelCard
  /** ISO */
  expiresAt: string
  /** Приз уже забрал заказ. */
  claimed: boolean
  /** Спин привязан к аккаунту того, кто спрашивает. */
  attachedToAccount: boolean
  /** Товар приза опубликован и в наличии. */
  available: boolean
}

/** Ответ GET /api/public/roulette/me. */
export interface RouletteMe {
  rouletteEnabled: boolean
  spin: RouletteSpinView | null
}

/**
 * Что чекаут сделал с призом вошедшего покупателя (поле `roulette` ответа). claimed —
 * приз в эту же минуту забрал другой заказ того же покупателя (две вкладки, двойной клик).
 */
export type RouletteCheckoutOutcome =
  | 'applied'
  | 'below_threshold'
  | 'out_of_stock'
  | 'phone_used'
  | 'expired'
  | 'claimed'

/** Откуда строка-подарок: порог суммы заказа или рулетка. */
export type GiftSource = 'threshold' | 'roulette'
