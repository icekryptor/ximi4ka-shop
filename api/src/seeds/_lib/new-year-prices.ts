// Новогодняя распродажа (решение владельца от 07.12.2026): цены наборов, комбо и
// комплектов «Запас всех реактивов». Зачёркнутые цены не трогаются — после отката
// «Чёрной пятницы» их нет, сравнение идёт с Wildberries (web/lib/wbPrices.ts).
//
// Одна транзакция; нет товара — ошибка до любой записи. Отчёт хранит прежние цены —
// по нему делается откат (тот же скрипт с прежними значениями или правка в админке).
import { In, IsNull, type DataSource } from 'typeorm'
import { Product } from '../../entities/Product.js'

/** Цены новогодней распродажи, ₽ (владелец, 07.12.2026). */
export const NEW_YEAR_PRICES: Readonly<Record<string, number>> = {
  'himichka-30': 2990,
  elektrohimichka: 2900,
  'bolshoi-nabor-dlya-oge': 3440,
  'mini-himichka': 1649,
  'all-4-kits': 8880,
  'himichka-elektro-oge': 7770,
  'himichka-i-elektrohimichka': 5599,
  'vse-tri-nabora': 6660,
  // «Запас всех реактивов по 1 шт» и «Запас всех реактивов» (по 2 шт)
  'zapas-reaktivov-1': 3990,
  'zapas-vseh-reaktivov': 7700,
}

export interface NewYearPricesReport {
  dryRun: boolean
  /** from — цена до записи, для отката; unchanged — цена уже такая */
  prices: Array<{ slug: string; name: string; from: number; to: number; unchanged: boolean }>
}

export async function applyNewYearPrices(
  dataSource: DataSource,
  options: { dryRun?: boolean } = {},
): Promise<NewYearPricesReport> {
  const dryRun = options.dryRun === true
  return dataSource.transaction(async (em) => {
    const slugs = Object.keys(NEW_YEAR_PRICES)
    const products = await em.find(Product, { where: { slug: In(slugs), deletedAt: IsNull() } })
    const bySlug = new Map(products.map((p) => [p.slug, p]))
    const missing = slugs.filter((s) => !bySlug.has(s))
    if (missing.length > 0) throw new Error(`Товары не найдены в БД: ${missing.join(', ')}`)

    const report: NewYearPricesReport = { dryRun, prices: [] }
    for (const [slug, to] of Object.entries(NEW_YEAR_PRICES)) {
      const p = bySlug.get(slug)!
      const unchanged = p.priceRub === to
      report.prices.push({ slug, name: p.name, from: p.priceRub, to, unchanged })
      if (!dryRun && !unchanged) await em.update(Product, p.id, { priceRub: to })
    }
    return report
  })
}
