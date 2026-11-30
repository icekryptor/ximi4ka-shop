// Новогодний каталог (PR 1): два новых реактива, три мини-комплекта, открытка и подарочная
// упаковка; «Трём кислотам» — цена 555 ₽. Слаги, артикулы и цены — из таблицы спеки
// 2026-11-30 (shared/types/miniKits, shared/types/giftAddons).
//
// Создаёт отсутствующие товары, у существующих трогает только цену (и isAddon у добавок);
// всё, что поправили в админке, остаётся. Новые товары — черновики, `publish` публикует их
// (текст, написанный сессией, выходит на витрину после вычитки владельцем). Одна транзакция.
import type { DataSource, EntityManager } from 'typeorm'
import { In } from 'typeorm'
import type { ShippingBox } from '@ximi4ka-shop/shared'
import { GIFT_CARD_SLUG, GIFT_WRAP_SLUG } from '@ximi4ka-shop/shared/types/giftAddons'
import { MINI_KITS } from '@ximi4ka-shop/shared/types/miniKits'
import { DEFAULT_ITEM_WEIGHT_G } from '../../lib/shipping/pack.js'
import { Product } from '../../entities/Product.js'
import { ProductCategory } from '../../entities/ProductCategory.js'
import { fourKitsContentsBlock } from './prices-and-combos.js'

const REAGENTS_CATEGORY_SLUG = 'reagents'
const KIT_SORT_ORDER_SOURCE = 'tri-kisloti'

interface ReagentSpec {
  slug: string
  sku: string
  name: string
  priceRub: number
  /** Вес и порядок — как у этого товара (решение сборщика, владелец сверит в PR). */
  analogSlug: string
}

interface AddonSpec {
  slug: string
  sku: string
  name: string
  priceRub: number
  weightG: number
  shortDescription: string
}

export const NEW_REAGENTS: readonly ReagentSpec[] = [
  {
    slug: 'mednaya-provoloka',
    sku: 'CUWIRE',
    name: 'Медная проволока',
    priceRub: 69,
    analogSlug: 'gidrosulfat-natriya',
  },
  {
    slug: 'rastvor-iodata-kaliya',
    sku: 'KIO3-SOL',
    name: 'Раствор иодата калия',
    priceRub: 209,
    analogSlug: 'gidroksid-natriya',
  },
]

export const NEW_ADDONS: readonly AddonSpec[] = [
  {
    slug: GIFT_CARD_SLUG,
    sku: 'CARD26',
    name: 'Открытка',
    priceRub: 50,
    weightG: 20,
    shortDescription: 'Напечатаем ваш текст на открытке и вложим в посылку',
  },
  {
    slug: GIFT_WRAP_SLUG,
    sku: 'WRAP26',
    name: 'Подарочная упаковка',
    priceRub: 200,
    weightG: 150,
    shortDescription: 'Упакуем заказ в подарочную упаковку',
  },
]

/** Комплекты, которые создаёт сид; «Три кислоты» уже есть — ей только цена. */
const NEW_KITS = MINI_KITS.filter((k) => k.components !== null)
const ADDON_SLUGS: readonly string[] = NEW_ADDONS.map((a) => a.slug)

export interface NewYearCatalogReport {
  dryRun: boolean
  created: { slug: string; isPublished: boolean; weightG: number | null; looseUnits: number }[]
  priceChanges: {
    slug: string
    from: number
    to: number
    compareAtFrom: number | null
    compareAtTo: number | null
  }[]
}

interface Planned {
  name: string
  weightG: number | null
  looseUnits: number
  minBox: ShippingBox | null
}

const BOX_ORDER: ShippingBox[] = ['small', 'medium', 'elektro', 'large']

function largestBox(boxes: (ShippingBox | null)[]): ShippingBox | null {
  let best: ShippingBox | null = null
  for (const b of boxes) {
    if (b && (best === null || BOX_ORDER.indexOf(b) > BOX_ORDER.indexOf(best))) best = b
  }
  return best
}

async function loadAll(em: EntityManager, slugs: string[]): Promise<Map<string, Product>> {
  const rows = await em.find(Product, { where: { slug: In(slugs) }, withDeleted: true })
  for (const r of rows) {
    if (r.deletedAt) {
      throw new Error(
        `Товар ${r.slug} удалён (deleted_at); восстановите его в админке — скрипт его не воскрешает`,
      )
    }
  }
  return new Map(rows.map((r) => [r.slug, r]))
}

function mustGet(map: Map<string, Product>, slug: string): Product {
  const p = map.get(slug)
  if (!p) throw new Error(`Товар ${slug} не найден в БД`)
  return p
}

export async function applyNewYearCatalog(
  dataSource: DataSource,
  options: { dryRun?: boolean; publish?: boolean } = {},
): Promise<NewYearCatalogReport> {
  const dryRun = options.dryRun === true
  const publish = options.publish === true
  return dataSource.transaction(async (em) => {
    const componentSlugs = NEW_KITS.flatMap((k) => k.components!.map((c) => c.slug))
    const allSlugs = [
      ...new Set([
        ...NEW_REAGENTS.map((r) => r.slug),
        ...NEW_KITS.map((k) => k.slug),
        ...NEW_ADDONS.map((a) => a.slug),
        ...componentSlugs,
        ...NEW_REAGENTS.map((r) => r.analogSlug),
        ...MINI_KITS.map((k) => k.slug),
        KIT_SORT_ORDER_SOURCE,
      ]),
    ]
    const existing = await loadAll(em, allSlugs)
    const reagentsCategory = await em.findOne(ProductCategory, {
      where: { slug: REAGENTS_CATEGORY_SLUG },
    })
    if (!reagentsCategory) throw new Error(`Категория ${REAGENTS_CATEGORY_SLUG} не найдена в БД`)

    const report: NewYearCatalogReport = { dryRun, created: [], priceChanges: [] }
    // Что известно о каждом товаре для весов комплектов: из БД или из плана (новые реагенты).
    const known = new Map<string, Planned>()
    for (const [slug, p] of existing) {
      known.set(slug, {
        name: p.name,
        weightG: p.weightG,
        looseUnits: p.looseUnits,
        minBox: p.minBox,
      })
    }

    type NewRow = Partial<Product> & { slug: string; categoryIds: boolean }
    const toCreate: NewRow[] = []

    // 1. Реактивы
    for (const r of NEW_REAGENTS) {
      if (existing.has(r.slug)) continue
      const analog = mustGet(existing, r.analogSlug)
      known.set(r.slug, { name: r.name, weightG: analog.weightG, looseUnits: 1, minBox: null })
      toCreate.push({
        slug: r.slug,
        sku: r.sku,
        name: r.name,
        priceRub: r.priceRub,
        shortDescription: null,
        longDescriptionBlocks: [],
        sortOrder: analog.sortOrder,
        weightG: analog.weightG,
        shipBoxes: [],
        looseUnits: 1,
        minBox: null,
        isAddon: false,
        categoryIds: true,
      })
    }

    // 2. Комплекты
    const kitSort = mustGet(existing, KIT_SORT_ORDER_SOURCE).sortOrder
    for (const k of NEW_KITS) {
      if (existing.has(k.slug)) continue
      const comps = k.components!.map((c) => {
        const info = known.get(c.slug)
        if (!info) throw new Error(`Компонент ${c.slug} комплекта ${k.slug} не найден в БД`)
        return info
      })
      const weightG = comps.reduce((n, c) => n + (c.weightG ?? DEFAULT_ITEM_WEIGHT_G), 0)
      const looseUnits = comps.reduce((n, c) => n + c.looseUnits, 0)
      const minBox = largestBox(comps.map((c) => c.minBox))
      known.set(k.slug, { name: k.name, weightG, looseUnits, minBox })
      toCreate.push({
        slug: k.slug,
        sku: k.sku,
        name: k.name,
        priceRub: k.priceRub,
        shortDescription: 'Комплект: ' + k.components!.map((c) => c.name).join(', '),
        longDescriptionBlocks: [fourKitsContentsBlock(comps.map((c) => c.name))],
        sortOrder: kitSort,
        weightG,
        shipBoxes: [],
        looseUnits,
        minBox,
        isAddon: false,
        categoryIds: true,
      })
    }

    // 3. Добавки
    for (const a of NEW_ADDONS) {
      if (existing.has(a.slug)) continue
      toCreate.push({
        slug: a.slug,
        sku: a.sku,
        name: a.name,
        priceRub: a.priceRub,
        shortDescription: a.shortDescription,
        longDescriptionBlocks: [],
        sortOrder: 0,
        weightG: a.weightG,
        shipBoxes: [],
        looseUnits: 1,
        minBox: null,
        isAddon: true,
        categoryIds: false,
      })
    }

    for (const row of toCreate) {
      const { categoryIds, ...fields } = row
      report.created.push({
        slug: row.slug,
        isPublished: publish,
        weightG: row.weightG ?? null,
        looseUnits: row.looseUnits ?? 1,
      })
      if (dryRun) continue
      const saved = await em.save(
        em.create(Product, {
          ...fields,
          stockStatus: 'in_stock',
          isPublished: publish,
          ycpEnabled: false,
        }),
      )
      if (categoryIds) {
        await em
          .createQueryBuilder()
          .relation(ProductCategory, 'products')
          .of(reagentsCategory)
          .add(saved.id)
      }
    }

    // 4. Цены существующих (и флаг добавки) — единственное, что сид меняет у готовых товаров.
    const wantedPrice = new Map<string, number>()
    for (const k of MINI_KITS) wantedPrice.set(k.slug, k.priceRub)
    for (const r of NEW_REAGENTS) wantedPrice.set(r.slug, r.priceRub)
    for (const a of NEW_ADDONS) wantedPrice.set(a.slug, a.priceRub)
    for (const [slug, to] of wantedPrice) {
      const p = existing.get(slug)
      if (!p) continue
      // Цена меняется — старая зачёркнутая теряет смысл (после «Чёрной пятницы» их нет);
      // не меняется — зачёркнутую оставляем, если она выше цены.
      const compareAtTo =
        p.priceRub !== to || (p.compareAtPriceRub !== null && p.compareAtPriceRub <= to)
          ? null
          : p.compareAtPriceRub
      const addonFix = ADDON_SLUGS.includes(slug) && !p.isAddon
      const priceChanged = p.priceRub !== to || compareAtTo !== p.compareAtPriceRub
      if (priceChanged) {
        report.priceChanges.push({
          slug,
          from: p.priceRub,
          to,
          compareAtFrom: p.compareAtPriceRub,
          compareAtTo,
        })
      }
      if (dryRun || (!priceChanged && !addonFix)) continue
      const patch: { priceRub?: number; compareAtPriceRub?: number | null; isAddon?: boolean } = {}
      if (priceChanged) {
        patch.priceRub = to
        patch.compareAtPriceRub = compareAtTo
      }
      if (addonFix) patch.isAddon = true
      await em.update(Product, { id: p.id }, patch)
    }
    return report
  })
}
