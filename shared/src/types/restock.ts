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

// Сегодня по Москве (ГГГГ-ММ-ДД). Дубль moscowDate из deliveryDates: импорт
// соседнего файла shared в рантайме Turbopack витрины не резолвит.
function moscowToday(now: Date): string {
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

/** Самая поздняя ещё не наступившая дата поступления среди слагов; иначе null. */
export function restockDate(slugs: Iterable<string>, now: Date = new Date()): string | null {
  const today = moscowToday(now)
  let latest: string | null = null
  for (const slug of slugs) {
    const date = RESTOCK_DATES[slug]
    if (date && date > today && (!latest || date > latest)) latest = date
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
