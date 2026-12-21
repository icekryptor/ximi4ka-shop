import { kitCutout } from './kitCutouts'

/**
 * Какие карточки получают новогоднюю плашку: наборы и комбо. Категорий товара
 * публичное API в карточку не отдаёт, поэтому признаки — фото набора без фона
 * (4 набора и 4 комбо из наборов, lib/kitCutouts.ts) и артикулы комбо
 * «Запас всех реактивов» (по 2 и по 1 шт). Артикулы — зеркало ALL_REAGENTS_SKU
 * и ALL_REAGENTS_ONE_SKU из lib/allReagents.ts: тот модуль тянет API-клиент, а
 * карточка рендерится и на клиенте (стенд /design-lab). Сверку держит тест.
 */
export const REAGENT_STOCK_COMBO_SKUS: ReadonlySet<string> = new Set(['RRR', 'RRR1'])

/**
 * Слаги тех же комбо. Артикул в админке меняют: на проде у «Запаса по 1 шт»
 * он RR1, а не RRR1, и по одному артикулу комбо не узнавалось.
 */
export const REAGENT_STOCK_COMBO_SLUGS: ReadonlySet<string> = new Set([
  'zapas-vseh-reaktivov',
  'zapas-reaktivov-1',
])

/**
 * Набор или комбо. По этому признаку карточка ставит фото «как набор» — без
 * белой рамки, над карточкой (components/ProductCard.tsx), и вешает плашку.
 */
export function isKitOrCombo(product: { slug: string; sku?: string | null }): boolean {
  if (kitCutout(product.slug) || REAGENT_STOCK_COMBO_SLUGS.has(product.slug)) return true
  return product.sku ? REAGENT_STOCK_COMBO_SKUS.has(product.sku) : false
}

export function hasHolidayTag(product: { slug: string; sku?: string | null }): boolean {
  return isKitOrCombo(product)
}
