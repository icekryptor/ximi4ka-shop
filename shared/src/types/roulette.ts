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
 * Шансы в промилле: 75 / 22 / 2,5 / 0,4 / 0,1 %. 10.12.2026 редкий срезан с 10 до 5 %,
 * 11.12.2026 — ещё раз по решению владельца (акция шла в убыток): средний приз по рознице
 * упал примерно с 250 до 140 ₽ на заказ. Освободившееся ушло в обычный и необычный.
 */
export const ROULETTE_TIER_WEIGHTS: Readonly<Record<RouletteTier, number>> = {
  common: 750,
  uncommon: 220,
  rare: 25,
  epic: 4,
  legendary: 1,
}

export const ROULETTE_WEIGHT_TOTAL = 1000

/** Реактив до этой цены включительно — серый пул, дороже — зелёный. */
export const ROULETTE_GREY_MAX_PRICE_RUB = 119

/** Приз «Месяц полного доступа к обучающей платформе» (learn.ximi4ka.ru), редкий пул. */
export const ROULETTE_LEARN_PRIZE_SLUG = 'learn-platform-month'

/** Приз «Три месяца полного доступа к обучающей платформе», эпический пул (с 11.12.2026). */
export const ROULETTE_LEARN_3M_PRIZE_SLUG = 'learn-platform-3-months'

/**
 * Нефизические призы: товар-заглушка не опубликован (в каталог, поиск, sitemap и фиды не
 * попадает), но пулы, чекаут и показ спина его принимают — проверки наличия и «не добавка»
 * остаются. В посылку не кладётся: чекаут не считает его в местах, СДЭК его не видит.
 * Доступ выдаёт менеджер вручную после оплаты заказа.
 */
export const ROULETTE_DIGITAL_PRIZE_SLUGS: readonly string[] = [
  ROULETTE_LEARN_PRIZE_SLUG,
  ROULETTE_LEARN_3M_PRIZE_SLUG,
]

export function isRouletteDigitalPrize(slug: string): boolean {
  return ROULETTE_DIGITAL_PRIZE_SLUGS.includes(slug)
}

/**
 * 11.12.2026 из редкого убраны «ОВР-набор» (666 ₽) и «Цветные реактивы» (777 ₽), эпик
 * «Мини-Химичка» (1649 ₽) заменён цифровым призом. Уже выпавшие спины с ними остаются
 * в силе: claim проверяет товар, а не состав пула.
 */
export const ROULETTE_RARE_SLUGS: readonly string[] = [
  'tri-kisloti',
  'mini-nabor',
  ROULETTE_LEARN_PRIZE_SLUG,
]
export const ROULETTE_EPIC_SLUGS: readonly string[] = [ROULETTE_LEARN_3M_PRIZE_SLUG]
/**
 * Не призы ни в одной редкости, даже если товар окажется в категории reagents: бывший
 * эпик «Мини-Химичка» (1649 ₽) не должен выпасть зелёным реактивом.
 */
export const ROULETTE_NEVER_PRIZE_SLUGS: readonly string[] = ['mini-himichka']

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
  rare: 'Мини-комплект «Три кислоты» или «Мини-набор» — либо месяц полного доступа к обучающей платформе learn.ximi4ka.ru.',
  epic: 'Три месяца полного доступа к обучающей платформе learn.ximi4ka.ru.',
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
