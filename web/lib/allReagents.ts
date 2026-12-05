import type { Product } from '@ximi4ka-shop/shared'
import { isBlock } from '@ximi4ka-shop/shared/types/blocks'
import { REAGENT_COMBO_SLUGS } from '@ximi4ka-shop/shared/types/miniKits'
import { listProductsByCategory } from './api'
import { pluralizeRu } from './i18n'

// «Запас всех реактивов» — все реактивы каталога по 2 шт, «Все реактивы по
// 1 шт» — по одной. Своего состава у этих товаров нет: на Тильде в описании
// «Запаса» стояло «Полный состав:» без списка, так и импортировалось. Список
// собираем из категории «Реактивы» по тем же правилам, что и бот заказов
// (api/src/lib/notifications/format.ts, worker.ts): опубликованные товары
// категории без мини-комплектов (комбо из реактивов). Артикулы и количества — зеркало format.ts.
export const ALL_REAGENTS_SKU = 'RRR'
export const ALL_REAGENTS_ONE_SKU = 'RRR1'
const ALL_REAGENTS_PER_SET: Readonly<Record<string, number>> = {
  [ALL_REAGENTS_SKU]: 2,
  [ALL_REAGENTS_ONE_SKU]: 1,
}

/** Сколько штук каждого реактива в одном комплекте; null — товар не комплект реактивов. */
export function allReagentsPerSet(sku: string | null | undefined): number | null {
  return sku ? (ALL_REAGENTS_PER_SET[sku] ?? null) : null
}
const REAGENTS_CATEGORY_SLUG = 'reagents'

export type ReagentForContents = Pick<Product, 'slug' | 'name' | 'sortOrder'>

// Повисшая строка «Полный состав:» из импорта — её место занимает список.
const CONTENTS_STUB_RE = /^полный состав:?$/i

function isContentsStub(block: unknown): boolean {
  if (!isBlock(block) || block.type !== 'paragraph') return false
  const text = ((block as { html?: string }).html ?? '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return CONTENTS_STUB_RE.test(text)
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/**
 * Описание с составом: вместо «Полный состав:» — блок `<h3>Состав</h3>` со
 * списком реактивов, его рисует вкладка «Состав» (extractContentsHtml). Без
 * реактивов (api не ответил) описание возвращается как было.
 */
export function withAllReagentsContents(
  blocks: unknown[],
  reagents: readonly ReagentForContents[],
  perSet: number = ALL_REAGENTS_PER_SET[ALL_REAGENTS_SKU],
): unknown[] {
  const items = reagents
    .filter((r) => !REAGENT_COMBO_SLUGS.includes(r.slug))
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'ru'))
  if (items.length === 0) return blocks

  const count = items.length
  const lead = `${count} ${pluralizeRu(count, ['реактив', 'реактива', 'реактивов'])}, каждого по ${perSet} шт.:`
  const list = items.map((r) => `<li>${escapeHtml(r.name)}</li>`).join('')
  const contents = {
    type: 'paragraph',
    html: `<h3>Состав</h3><p>${lead}</p><ul>${list}</ul>`,
  }
  return [...blocks.filter((b) => !isContentsStub(b)), contents]
}

/** Реактивы каталога для состава; при ошибке api — пусто, карточка без вкладки. */
export async function fetchReagentsForContents(): Promise<ReagentForContents[]> {
  try {
    const res = await listProductsByCategory(REAGENTS_CATEGORY_SLUG, { limit: 500 })
    return res.data
  } catch {
    return []
  }
}
