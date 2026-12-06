// Приз новогодней рулетки «Месяц полного доступа к обучающей платформе» (learn.ximi4ka.ru),
// редкий пул. Товар-заглушка: рулетка кладёт его в заказ строкой-подарком за 0 ₽, доступ
// менеджер открывает вручную после оплаты. Не опубликован — в каталоге, поиске, sitemap,
// фидах и на странице товара его нет; пулы, чекаут и показ спина пускают его по слагу
// (ROULETTE_DIGITAL_PRIZE_SLUGS). В посылку и СДЭК не идёт, поэтому вес 0 и коробок нет.
//
// Создаёт товар, если его нет; существующий не трогает (правки делаются в админке).
import type { DataSource } from 'typeorm'
import type { StockStatus } from '@ximi4ka-shop/shared'
import { ROULETTE_LEARN_PRIZE_SLUG } from '@ximi4ka-shop/shared/types/roulette'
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

export interface LearnPrizeReport {
  slug: string
  dryRun: boolean
  action: 'created' | 'exists'
  productId: string | null
  isPublished: boolean
  stockStatus: StockStatus
}

export async function applyRouletteLearnPrize(
  dataSource: DataSource,
  options: { dryRun?: boolean } = {},
): Promise<LearnPrizeReport> {
  const dryRun = options.dryRun === true
  return dataSource.transaction(async (em) => {
    const existing = await em.findOne(Product, {
      where: { slug: LEARN_PRIZE_SLUG },
      withDeleted: true,
    })
    if (existing?.deletedAt) {
      throw new Error(
        `Товар ${LEARN_PRIZE_SLUG} удалён (deleted_at); восстановите его в админке — скрипт его не воскрешает`,
      )
    }
    if (existing) {
      return {
        slug: LEARN_PRIZE_SLUG,
        dryRun,
        action: 'exists',
        productId: existing.id,
        isPublished: existing.isPublished,
        stockStatus: existing.stockStatus,
      }
    }

    const report: LearnPrizeReport = {
      slug: LEARN_PRIZE_SLUG,
      dryRun,
      action: 'created',
      productId: null,
      isPublished: false,
      stockStatus: 'in_stock',
    }
    if (dryRun) return report

    const created = await em.save(
      em.create(Product, {
        slug: LEARN_PRIZE_SLUG,
        sku: LEARN_PRIZE_SKU,
        name: LEARN_PRIZE_NAME,
        shortDescription: LEARN_PRIZE_SHORT_DESCRIPTION,
        longDescriptionBlocks: [],
        priceRub: LEARN_PRIZE_PRICE_RUB,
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
      url: LEARN_PRIZE_IMAGE_URL,
      alt: LEARN_PRIZE_NAME,
      sortOrder: 0,
    })
    report.productId = created.id
    return report
  })
}
