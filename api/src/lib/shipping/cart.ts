import { In, IsNull } from 'typeorm'
import { restockDelayDays, withPreorderPrice } from '@ximi4ka-shop/shared/types/restock'
import { AppDataSource } from '../../config/dataSource.js'
import { GIFT_ADDON_SLUGS } from '@ximi4ka-shop/shared/types/giftAddons'
import { Product } from '../../entities/Product.js'
import { ApiError } from '../../routes/errors.js'
import { wholesaleLineTotals } from '../pricing/wholesale.js'
import type { PackLine } from './pack.js'

export interface CartLine {
  product: Product
  quantity: number
  /** Сумма строки с оптовой скидкой, ₽ — то, что платит покупатель за позицию. */
  lineTotalRub: number
  /** Цена за штуку для читателей, которым нужна целая цена: сумма строки / количество, округлённая. */
  unitPriceRub: number
}

export interface LoadedCart {
  /** Только товары; добавки — в addonLines. */
  lines: CartLine[]
  /** Добавки (открытка, упаковка): количество 1, без оптовой скидки. */
  addonLines: CartLine[]
  /** Сумма товаров по обычным ценам (без добавок). */
  subtotalRub: number
  /** Оптовая скидка (наборы, проценты, партии); к оплате за товары — subtotalRub − discountRub. */
  discountRub: number
  /** Сумма добавок, ₽. */
  addonsRub: number
  /** Места для расчёта доставки — только товары. */
  packLines: PackLine[]
  /** Места добавок: едут в посылке, но цену доставки не меняют. */
  addonPackLines: PackLine[]
  /** Дней к сроку доставки: в корзине товар, который ещё не поступил (shared/types/restock). */
  restockDelayDays: number
}

// Корзина, пересчитанная по базе: клиент присылает только id и количества.
// Один и тот же расчёт используют чекаут и расчёт доставки в корзине, чтобы
// цена доставки на экране и в заказе не могли разойтись.
export async function loadCart(
  items: { productId: string; quantity: number }[],
): Promise<LoadedCart> {
  // Повторяющиеся id складываем.
  const qtyByProduct = new Map<string, number>()
  for (const item of items) {
    qtyByProduct.set(item.productId, (qtyByProduct.get(item.productId) ?? 0) + item.quantity)
  }
  const productIds = [...qtyByProduct.keys()]

  const rows = await AppDataSource.getRepository(Product).find({
    where: { id: In(productIds), deletedAt: IsNull() },
    relations: { categories: true },
  })
  // Предзаказ: дальше везде действует цена со скидкой, опт и промокод — поверх неё.
  const products = rows.map((p) => withPreorderPrice(p))
  const productById = new Map(products.map((p) => [p.id, p]))

  // Неизвестные, удалённые и неопубликованные товары заказать нельзя.
  const unavailable = productIds.filter((id) => {
    const p = productById.get(id)
    return !p || !p.isPublished
  })
  if (unavailable.length > 0) {
    throw new ApiError(409, 'products_unavailable', 'Некоторые товары недоступны для заказа', {
      productIds: unavailable,
    })
  }

  const outOfStock = products.filter((p) => p.stockStatus === 'out_of_stock')
  if (outOfStock.length > 0) {
    throw new ApiError(409, 'out_of_stock', 'Некоторые товары закончились', {
      items: outOfStock.map((p) => ({ productId: p.id, name: p.name })),
    })
  }

  // Добавки отделяем до оптового расчёта: опт, порог подарка и доставка их не видят.
  const addonIds = productIds.filter((id) => productById.get(id)!.isAddon)
  const goodsIds = productIds.filter((id) => !productById.get(id)!.isAddon)
  const invalidAddons = addonIds.filter(
    (id) => !GIFT_ADDON_SLUGS.includes(productById.get(id)!.slug) || qtyByProduct.get(id) !== 1,
  )
  if (invalidAddons.length > 0) {
    throw new ApiError(400, 'addon_invalid', 'Открытка и подарочная упаковка — по одной штуке', {
      productIds: invalidAddons,
    })
  }
  if (goodsIds.length === 0) {
    throw new ApiError(400, 'addons_only', 'Добавьте в корзину хотя бы один товар')
  }

  const lineTotals = wholesaleLineTotals(
    goodsIds.map((id) => {
      const p = productById.get(id)!
      return {
        slug: p.slug,
        quantity: qtyByProduct.get(id)!,
        priceRub: p.priceRub,
        categories: (p.categories ?? []).map((c) => c.slug),
      }
    }),
  )
  const lines = goodsIds.map((id) => {
    const product = productById.get(id)!
    const quantity = qtyByProduct.get(id)!
    const lineTotalRub = lineTotals.get(product.slug)!
    return { product, quantity, lineTotalRub, unitPriceRub: Math.round(lineTotalRub / quantity) }
  })
  const addonLines: CartLine[] = addonIds.map((id) => {
    const product = productById.get(id)!
    return { product, quantity: 1, lineTotalRub: product.priceRub, unitPriceRub: product.priceRub }
  })
  const subtotalRub = lines.reduce((sum, l) => sum + l.product.priceRub * l.quantity, 0)
  const discountRub = lines.reduce(
    (sum, l) => sum + (l.product.priceRub * l.quantity - l.lineTotalRub),
    0,
  )
  const addonsRub = addonLines.reduce((sum, l) => sum + l.lineTotalRub, 0)
  const toPackLine = ({ product, quantity }: CartLine): PackLine => ({
    productId: product.id,
    quantity,
    weightG: product.weightG,
    shipBoxes: product.shipBoxes ?? [],
    looseUnits: product.looseUnits ?? 1,
    minBox: product.minBox,
  })
  return {
    lines,
    addonLines,
    subtotalRub,
    discountRub,
    addonsRub,
    packLines: lines.map(toPackLine),
    addonPackLines: addonLines.map(toPackLine),
    restockDelayDays: restockDelayDays(lines.map((l) => l.product.slug)),
  }
}
