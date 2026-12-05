import type { RouletteTier } from '@ximi4ka-shop/shared/types/roulette'

/** Прокрутка ленты до остановки, секунды (спека: 5–7 с). */
export const ROULETTE_SPIN_DURATION_S = 6

/** Страница правил акции (черновик, noindex, вне меню и sitemap). */
export const RULES_PATH = '/ruletka-pravila'

/**
 * Рамка карточки по редкости — токены `--x-tier-*` (серый, зелёный, синий,
 * фиолетовый, золотой). Цвет кладётся и в переменную `--tier` — ею карточка
 * красит полосу, подсветку и точку редкости; текст этим цветом не пишется.
 * Классы целиком строками, чтобы Tailwind нашёл их при сборке.
 */
export const ROULETTE_TIER_FRAME: Readonly<Record<RouletteTier, string>> = {
  common:
    'border-[var(--x-tier-common)] [--tier:var(--x-tier-common)] shadow-[0_0_16px_-4px_var(--x-tier-common)]',
  uncommon:
    'border-[var(--x-tier-uncommon)] [--tier:var(--x-tier-uncommon)] shadow-[0_0_16px_-4px_var(--x-tier-uncommon)]',
  rare: 'border-[var(--x-tier-rare)] [--tier:var(--x-tier-rare)] shadow-[0_0_16px_-4px_var(--x-tier-rare)]',
  epic: 'border-[var(--x-tier-epic)] [--tier:var(--x-tier-epic)] shadow-[0_0_20px_-4px_var(--x-tier-epic)]',
  legendary:
    'border-[var(--x-tier-legendary)] [--tier:var(--x-tier-legendary)] shadow-[0_0_28px_-2px_var(--x-tier-legendary)]',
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

/** Окно рулетки открывается само через столько после первого захода на страницу. */
export const ROULETTE_AUTO_OPEN_DELAY_MS = 6000

/** localStorage: окно уже показывалось этому браузеру. */
export const ROULETTE_SHOWN_STORAGE_KEY = 'ximi4ka_roulette_shown'

const HIDDEN_ROOTS = [
  'checkout',
  'order',
  'orders',
  'success',
  'fail',
  'account',
  'admin',
  'ruletka-pravila',
]

/** Корень пути без языкового префикса (/ru, /en): «/ru/cart/x» → «cart». */
function pathRoot(pathname: string): string {
  const path = pathname.replace(/^\/(?:ru|en)(?=\/|$)/, '')
  return path.split('/')[1] ?? ''
}

/**
 * Страницы, где окна и значка нет вовсе: чекаут, страницы заказа, кабинет, админка и
 * правила акции. Языковой префикс (/ru, /en) снимается; подпути тоже скрыты.
 */
export function isRouletteHiddenPath(pathname: string): boolean {
  return HIDDEN_ROOTS.includes(pathRoot(pathname))
}

/**
 * Значок 🎁 не рисуется ещё и в корзине: там уже есть строка приза, а на телефоне значок
 * наезжал на итоги. Окно в первый заход открывается и тут — по общему правилу.
 */
export function isRouletteChipHiddenPath(pathname: string): boolean {
  return isRouletteHiddenPath(pathname) || pathRoot(pathname) === 'cart'
}

/**
 * Срок приза словами: «9 декабря» — по московскому времени. Битая дата не роняет рендер:
 * «до конца срока» читается во всех текстах окна.
 */
export function formatPrizeDeadline(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return 'конца срока'
  return new Intl.DateTimeFormat('ru-RU', {
    day: 'numeric',
    month: 'long',
    timeZone: 'Europe/Moscow',
  }).format(date)
}
