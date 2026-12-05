/**
 * Новогодний декор витрины: снегопад и иней на карточках товаров.
 *
 * Включается сам по календарю — с 1 декабря по 14 января включительно, по
 * московскому времени (страницы витрины динамические, дата проверяется на
 * каждом запросе). Переменная окружения NEW_YEAR_DECOR перекрывает календарь:
 * `on` — включить вне сезона (проверить вид), `off` — выключить в сезоне.
 */
const MSK_OFFSET_MS = 3 * 60 * 60 * 1000
const LAST_JANUARY_DAY = 14

export function isNewYearSeason(now: Date): boolean {
  const msk = new Date(now.getTime() + MSK_OFFSET_MS)
  const month = msk.getUTCMonth() // 0 — январь, 11 — декабрь
  return month === 11 || (month === 0 && msk.getUTCDate() <= LAST_JANUARY_DAY)
}

export function isNewYearDecorOn(
  now: Date = new Date(),
  override: string | undefined = process.env.NEW_YEAR_DECOR,
): boolean {
  if (override === 'on') return true
  if (override === 'off') return false
  return isNewYearSeason(now)
}
