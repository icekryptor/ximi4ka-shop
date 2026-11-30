import { IsNull, type EntityManager } from 'typeorm'
import { AppDataSource } from '../config/dataSource.js'
import { Product } from '../entities/Product.js'

// Подарок к заказу: один реактив на выбор из списка, если за товары (после
// оптовых скидок) платят не меньше порога. Зеркало — web/lib/gift.ts: правки
// вносим в оба файла.
export const GIFT_THRESHOLD_RUB = 2900

export const GIFT_SLUGS: readonly string[] = [
  'iodat-kaliya',
  'gidroksid-natriya',
  'azotnaya-kislota-10',
]

// Подарок, как его выбрал покупатель, проверяем на сервере: id приходит от
// клиента, а строка заказа получается бесплатной. Не прошёл проверку — подарка
// нет, а заказ принимается: закончившийся реактив не должен срывать покупку.
export async function loadGift(
  giftProductId: string | undefined,
  payableRub: number,
): Promise<Product | null> {
  if (!giftProductId || payableRub < GIFT_THRESHOLD_RUB) return null
  const product = await AppDataSource.getRepository(Product).findOne({
    where: { id: giftProductId, deletedAt: IsNull() },
  })
  if (!product || !product.isPublished || product.stockStatus !== 'in_stock') return null
  if (!GIFT_SLUGS.includes(product.slug)) return null
  return product
}

// База порога у оформленного заказа: сумма строк после оптовых скидок
// (lineTotalRub, а у старых строк — цена × количество), без подарочных строк и
// без добавок (открытка, упаковка). orders.subtotal_rub с PR 1 включает добавки,
// поэтому считаем по строкам — то же правило, что loadGift(…, subtotalRub −
// discountRub) при оформлении. Промокод не вычитается.
export async function giftThresholdBaseRub(em: EntityManager, orderId: string): Promise<number> {
  const [row] = (await em.query(
    `SELECT COALESCE(SUM(COALESCE(oi.line_total_rub, oi.unit_price_rub * oi.quantity)), 0)::int AS base
     FROM order_items oi
     JOIN products p ON p.id = oi.product_id
     WHERE oi.order_id = $1::uuid AND NOT oi.is_gift AND NOT p.is_addon`,
    [orderId],
  )) as { base: number }[]
  return row?.base ?? 0
}
