// Цифровые призы новогодней рулетки — доступ к обучающей платформе learn.ximi4ka.ru:
// «Месяц полного доступа» (редкий пул) и «Три месяца полного доступа» (эпический пул,
// с 11.12.2026; с 12.12 — рядом с «Мини-Химичкой»). Товар-заглушка: рулетка кладёт его в заказ строкой-подарком за 0 ₽, доступ
// менеджер открывает вручную после оплаты. Не опубликован — в каталоге, поиске, sitemap,
// фидах и на странице товара его нет; пулы, чекаут и показ спина пускают его по слагу
// (ROULETTE_DIGITAL_PRIZE_SLUGS). В посылку и СДЭК не идёт, поэтому вес 0 и коробок нет.
//
// Создаёт товар, если его нет; существующий не трогает (правки делаются в админке).
import type { DataSource } from 'typeorm'
import type { StockStatus } from '@ximi4ka-shop/shared'
import {
  ROULETTE_LEARN_3M_PRIZE_SLUG,
  ROULETTE_LEARN_PRIZE_SLUG,
} from '@ximi4ka-shop/shared/types/roulette'
import { Product } from '../../entities/Product.js'
import { ProductImage } from '../../entities/ProductImage.js'

export const LEARN_PRIZE_SLUG = ROULETTE_LEARN_PRIZE_SLUG
export const LEARN_PRIZE_SKU = 'LEARN1M'
export const LEARN_PRIZE_NAME = 'Месяц полного доступа к обучающей платформе'
// Номинал для админки и таблицы: строка приза в заказе всё равно 0 ₽ и в чек не входит.
export const LEARN_PRIZE_PRICE_RUB = 990
export const LEARN_PRIZE_SHORT_DESCRIPTION =
  'Приз новогодней рулетки: месяц полного доступа к learn.ximi4ka.ru. Доступ открывает ' +
  'менеджер после оплаты заказа.'
// Статичная картинка витрины (web/public): карточка в ленте рулетки и в админке.
export const LEARN_PRIZE_IMAGE_URL = '/img/promo/learn-tablet-2.webp'

export const LEARN_3M_PRIZE_SLUG = ROULETTE_LEARN_3M_PRIZE_SLUG
export const LEARN_3M_PRIZE_SKU = 'LEARN3M'
export const LEARN_3M_PRIZE_NAME = 'Три месяца полного доступа к обучающей платформе'
// Номинал — три месяца по 990 ₽; как и у месячного, в заказе строка за 0 ₽.
export const LEARN_3M_PRIZE_PRICE_RUB = 2970
export const LEARN_3M_PRIZE_SHORT_DESCRIPTION =
  'Приз новогодней рулетки: три месяца полного доступа к learn.ximi4ka.ru. Доступ ' +
  'открывает менеджер после оплаты заказа.'
// Другая картинка, чем у месячного приза, — чтобы в ленте их было легко различить.
export const LEARN_3M_PRIZE_IMAGE_URL = '/img/promo/learn-tablet-1.webp'

interface DigitalPrizeSpec {
  slug: string
  sku: string
  name: string
  priceRub: number
  shortDescription: string
  imageUrl: string
}

const LEARN_MONTH_SPEC: DigitalPrizeSpec = {
  slug: LEARN_PRIZE_SLUG,
  sku: LEARN_PRIZE_SKU,
  name: LEARN_PRIZE_NAME,
  priceRub: LEARN_PRIZE_PRICE_RUB,
  shortDescription: LEARN_PRIZE_SHORT_DESCRIPTION,
  imageUrl: LEARN_PRIZE_IMAGE_URL,
}

const LEARN_3M_SPEC: DigitalPrizeSpec = {
  slug: LEARN_3M_PRIZE_SLUG,
  sku: LEARN_3M_PRIZE_SKU,
  name: LEARN_3M_PRIZE_NAME,
  priceRub: LEARN_3M_PRIZE_PRICE_RUB,
  shortDescription: LEARN_3M_PRIZE_SHORT_DESCRIPTION,
  imageUrl: LEARN_3M_PRIZE_IMAGE_URL,
}

export interface LearnPrizeReport {
  slug: string
  dryRun: boolean
  action: 'created' | 'exists'
  productId: string | null
  isPublished: boolean
  stockStatus: StockStatus
}

/** Месяц платформы, редкий пул. */
export function applyRouletteLearnPrize(
  dataSource: DataSource,
  options: { dryRun?: boolean } = {},
): Promise<LearnPrizeReport> {
  return applyDigitalPrize(dataSource, LEARN_MONTH_SPEC, options)
}

/** Три месяца платформы, эпический пул. */
export function applyRouletteLearn3mPrize(
  dataSource: DataSource,
  options: { dryRun?: boolean } = {},
): Promise<LearnPrizeReport> {
  return applyDigitalPrize(dataSource, LEARN_3M_SPEC, options)
}

async function applyDigitalPrize(
  dataSource: DataSource,
  spec: DigitalPrizeSpec,
  options: { dryRun?: boolean },
): Promise<LearnPrizeReport> {
  const dryRun = options.dryRun === true
  return dataSource.transaction(async (em) => {
    const existing = await em.findOne(Product, {
      where: { slug: spec.slug },
      withDeleted: true,
    })
    if (existing?.deletedAt) {
      throw new Error(
        `Товар ${spec.slug} удалён (deleted_at); восстановите его в админке — скрипт его не воскрешает`,
      )
    }
    if (existing) {
      return {
        slug: spec.slug,
        dryRun,
        action: 'exists',
        productId: existing.id,
        isPublished: existing.isPublished,
        stockStatus: existing.stockStatus,
      }
    }

    const report: LearnPrizeReport = {
      slug: spec.slug,
      dryRun,
      action: 'created',
      productId: null,
      isPublished: false,
      stockStatus: 'in_stock',
    }
    if (dryRun) return report

    const created = await em.save(
      em.create(Product, {
        slug: spec.slug,
        sku: spec.sku,
        name: spec.name,
        shortDescription: spec.shortDescription,
        longDescriptionBlocks: [],
        priceRub: spec.priceRub,
        compareAtPriceRub: null,
        stockStatus: 'in_stock',
        isPublished: false,
        isAddon: false,
        weightG: 0,
        shipBoxes: [],
        looseUnits: 0,
      }),
    )
    await em.insert(ProductImage, {
      productId: created.id,
      url: spec.imageUrl,
      alt: spec.name,
      sortOrder: 0,
    })
    report.productId = created.id
    return report
  })
}
