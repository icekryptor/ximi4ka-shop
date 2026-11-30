import type { RouletteTier } from '@ximi4ka-shop/shared/types/roulette'

/** Прокрутка ленты до остановки, секунды (спека: 5–7 с). */
export const ROULETTE_SPIN_DURATION_S = 6

/** Страница правил акции (черновик, noindex, вне меню и sitemap). */
export const RULES_PATH = '/ruletka-pravila'

/**
 * Рамка карточки по редкости: серый, зелёный, синий, фиолетовый, золотой.
 * Цвет кладётся и в переменную `--tier` — ею карточка красит полосу и свечение.
 * Классы целиком строками, чтобы Tailwind нашёл их при сборке.
 */
export const ROULETTE_TIER_FRAME: Readonly<Record<RouletteTier, string>> = {
  common: 'border-[#a1a1aa] [--tier:#a1a1aa]',
  uncommon: 'border-[#4ade80] [--tier:#4ade80]',
  rare: 'border-[#60a5fa] [--tier:#60a5fa]',
  epic: 'border-[#b98cff] [--tier:#b98cff]',
  legendary: 'border-[#f5c542] [--tier:#f5c542] shadow-[0_0_24px_-4px_#f5c542]',
}

/**
 * Сдвиг ленты по X, при котором центр карточки `winIndex` встаёт под указатель
 * в центре видимой области шириной `viewportPx`.
 */
export function reelTargetX(
  winIndex: number,
  cardPx: number,
  gapPx: number,
  viewportPx: number,
): number {
  return viewportPx / 2 - (winIndex * (cardPx + gapPx) + cardPx / 2)
}

/** Шанс в промилле → «4,5 %», «60 %». */
export function formatOddsPercent(perMille: number): string {
  const percent = Math.round(perMille) / 10
  return `${String(percent).replace('.', ',')} %`
}
