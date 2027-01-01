// Поступление на склад: товар продаётся как обычно, но отправить его можно только
// после даты поступления — срок доставки сдвигается. Каждый день до поступления
// добавляет день к сроку: за два дня до даты — +2, накануне — +1, в день
// поступления и позже — обычный срок (владелец, 21.12.2026). Файл самодостаточный —
// web берёт его подпутём `@ximi4ka-shop/shared/types/restock`.

/**
 * Дата поступления (ГГГГ-ММ-ДД, Москва) по слагу. Комбо едет вместе со всеми своими
 * наборами — у комбо с Электрохимичкой та же дата. `vse-chetyre-nabora` — слаг «Всех
 * четырёх наборов» в сидах, на проде — `all-4-kits`.
 */
export const RESTOCK_DATES: Readonly<Record<string, string>> = {
  elektrohimichka: '2026-12-24',
  'himichka-i-elektrohimichka': '2026-12-24',
  'himichka-elektro-oge': '2026-12-24',
  'vse-tri-nabora': '2026-12-24',
  'all-4-kits': '2026-12-24',
  'vse-chetyre-nabora': '2026-12-24',
}

const DAY_MS = 86_400_000

/** Сегодня по Москве (ГГГГ-ММ-ДД). */
// Дубль moscowDate из deliveryDates: импорт
// соседнего файла shared в рантайме Turbopack витрины не резолвит.
export function moscowToday(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Moscow',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now)
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS)
}

// Предзаказ на весь каталог (владелец, 01.01.2027): склад на каникулах, первая
// отправка — 14 января. До этой даты товары продаются со скидкой (10 %, с 7 января —
// 5 %), а срок доставки считается от даты отправки. В 00:00 по Москве 14-го всё
// выключается само.
// Живёт в этом файле, а не в соседнем: импорт соседа web не резолвит (см. ниже).
export interface Preorder {
  /** Скидка с текущей цены товара, %. */
  percent: number
  /** Дата первой отправки (ГГГГ-ММ-ДД, Москва); с неё предзаказ выключен. */
  shipOn: string
}

export const PREORDER = {
  shipOn: '2027-01-14',
  /** Ступени скидки по возрастанию даты: действует последняя наступившая (00:00, Москва). */
  discounts: [
    { from: '2026-12-31', percent: 10 },
    { from: '2027-01-07', percent: 5 },
  ],
} as const

// PREORDER=off выключает предзаказ только в тестах — чтобы они не зависели от
// календаря. На проде переключателя нет намеренно: браузер его не увидел бы и обещал
// скидку, которой сервер не даёт. Выключить досрочно — поправить PREORDER и выкатить.
function preorderSwitchedOff(): boolean {
  const { process } = globalThis as { process?: { env?: Record<string, string | undefined> } }
  return Boolean(process?.env?.VITEST) && process?.env?.PREORDER === 'off'
}

/** Действующий предзаказ или null. */
export function activePreorder(now: Date = new Date()): Preorder | null {
  const today = moscowToday(now)
  if (today >= PREORDER.shipOn || preorderSwitchedOff()) return null
  const step = PREORDER.discounts.filter((d) => d.from <= today).at(-1)
  return step ? { percent: step.percent, shipOn: PREORDER.shipOn } : null
}

/** Цена со скидкой предзаказа: целые рубли, не меньше 1 ₽ (бесплатное остаётся бесплатным). */
export function preorderPriceRub(priceRub: number, percent: number): number {
  if (priceRub <= 0) return priceRub
  return Math.max(1, Math.round((priceRub * (100 - percent)) / 100))
}

/**
 * Товар с ценой предзаказа: priceRub — со скидкой, compareAtPriceRub — обычная цена.
 * Без предзаказа и для добавок (открытка, упаковка) товар возвращается как есть.
 */
export function withPreorderPrice<
  T extends { priceRub: number; compareAtPriceRub: number | null; isAddon?: boolean },
>(product: T, now: Date = new Date()): T {
  const preorder = activePreorder(now)
  if (!preorder || product.isAddon) return product
  const priceRub = preorderPriceRub(product.priceRub, preorder.percent)
  if (priceRub >= product.priceRub) return product
  return { ...product, priceRub, compareAtPriceRub: product.priceRub }
}

const MONTHS_GENITIVE = [
  'января',
  'февраля',
  'марта',
  'апреля',
  'мая',
  'июня',
  'июля',
  'августа',
  'сентября',
  'октября',
  'ноября',
  'декабря',
]

/** «2027-01-14» → «14 января» — для текстов покупателю. */
export function formatDayMonth(isoDate: string): string {
  const [, m, d] = isoDate.split('-').map(Number)
  return `${d} ${MONTHS_GENITIVE[m - 1]}`
}

/**
 * Дата, раньше которой товары не отправить: самая поздняя из ещё не наступивших дат
 * поступления и даты отправки предзаказа; иначе null.
 */
export function restockDate(slugs: Iterable<string>, now: Date = new Date()): string | null {
  const today = moscowToday(now)
  const preorderDate = activePreorder(now)?.shipOn
  let latest: string | null = null
  for (const slug of slugs) {
    for (const date of [RESTOCK_DATES[slug], preorderDate]) {
      if (date && date > today && (!latest || date > latest)) latest = date
    }
  }
  return latest
}

/** Сколько дней добавить к сроку доставки: дней до поступления, 0 — если не ждём. */
export function restockDelayDays(slugs: Iterable<string>, now: Date = new Date()): number {
  const date = restockDate(slugs, now)
  return date ? daysBetween(moscowToday(now), date) : 0
}

/** Срок СДЭК в днях со сдвигом на поступление; null остаётся null. */
export function delayPeriod<T extends { periodMin: number | null; periodMax: number | null }>(
  period: T,
  days: number,
): T {
  if (days <= 0) return period
  return {
    ...period,
    periodMin: period.periodMin == null ? null : period.periodMin + days,
    periodMax: period.periodMax == null ? null : period.periodMax + days,
  }
}

function addDays(isoDate: string, days: number): string {
  return new Date(Date.parse(`${isoDate}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10)
}

/** Даты доставки (DeliveryDates) со сдвигом на поступление; today не меняется. */
export function delayDates<T extends { dateMin: string; dateMax: string }>(
  dates: T,
  days: number,
): T {
  if (days <= 0) return dates
  return { ...dates, dateMin: addDays(dates.dateMin, days), dateMax: addDays(dates.dateMax, days) }
}

/** «2026-12-24» → «24.12» — коротко, для карточки заказа менеджеру. */
export function formatDayMonthShort(isoDate: string): string {
  const [, m, d] = isoDate.split('-')
  return `${d}.${m}`
}
