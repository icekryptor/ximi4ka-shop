import { In, type EntityManager } from 'typeorm'
import type { ShippingPackage } from '@ximi4ka-shop/shared'
import { AppDataSource } from '../../config/dataSource.js'
import type { Order } from '../../entities/Order.js'
import type { OrderItem } from '../../entities/OrderItem.js'
import { Product } from '../../entities/Product.js'
import { DEFAULT_ITEM_WEIGHT_G, packCart, type PackLine } from '../shipping/pack.js'
import type { CdekOrderLine } from './orders.js'

// Места и позиции заказа для СДЭК. Места — сохранённые на чекауте; у заказов
// до этапа 4 их нет, тогда раскладываем заново по текущим карточкам товаров.
// Удалённый товар — вес по умолчанию и «мелочь», как в packCart. Нефизический
// приз рулетки (снимок digital, доступ к платформе) в посылку не идёт: ни в
// позициях, ни в местах его нет (чекаут его в места тоже не кладёт).
export async function loadShipmentInput(
  order: Order,
): Promise<{ packages: ShippingPackage[]; lines: CdekOrderLine[] }> {
  const shipped = order.items.filter((i) => !i.productSnapshot.digital)
  const ids = [...new Set(shipped.map((i) => i.productId))]
  const products =
    ids.length > 0 ? await AppDataSource.getRepository(Product).findBy({ id: In(ids) }) : []
  const byId = new Map(products.map((p) => [p.id, p]))

  // buildCdekOrder ищет позицию по productId, поэтому на товар — одна строка.
  // Подарок того же реактива, что куплен в заказе, сливается с платной строкой:
  // цена за штуку — оплаченная сумма на все штуки в посылке.
  const merged = new Map<string, { item: OrderItem; quantity: number; totalRub: number }>()
  for (const i of shipped) {
    const totalRub = i.lineTotalRub ?? i.unitPriceRub * i.quantity
    const seen = merged.get(i.productId)
    if (seen) {
      seen.quantity += i.quantity
      seen.totalRub += totalRub
    } else {
      merged.set(i.productId, { item: i, quantity: i.quantity, totalRub })
    }
  }
  const lines: CdekOrderLine[] = [...merged.values()].map(({ item: i, quantity, totalRub }) => ({
    productId: i.productId,
    name: i.productSnapshot.name,
    sku: i.productSnapshot.sku ?? null,
    unitPriceRub: quantity === i.quantity ? i.unitPriceRub : Math.round(totalRub / quantity),
    unitWeightG: byId.get(i.productId)?.weightG ?? DEFAULT_ITEM_WEIGHT_G,
  }))

  const saved = order.deliveryAddress.packages
  if (saved && saved.length > 0) return { packages: saved, lines }
  return { packages: await packOrderItems(AppDataSource.manager, shipped), lines }
}

// Места по строкам заказа и текущим карточкам товаров — тот же packCart, что
// в чекауте. Строки одного товара (купленный реактив, подарок, приз рулетки)
// суммируются в одну, как withGiftUnit в чекауте: productId в местах не
// двоится. Порядок — по первому появлению товара.
export async function packOrderItems(
  em: EntityManager,
  items: Pick<OrderItem, 'productId' | 'quantity'>[],
): Promise<ShippingPackage[]> {
  const qty = new Map<string, number>()
  for (const i of items) qty.set(i.productId, (qty.get(i.productId) ?? 0) + i.quantity)
  const ids = [...qty.keys()]
  const products = ids.length > 0 ? await em.getRepository(Product).findBy({ id: In(ids) }) : []
  const byId = new Map(products.map((p) => [p.id, p]))
  const packLines: PackLine[] = ids.map((productId) => {
    const p = byId.get(productId)
    return {
      productId,
      quantity: qty.get(productId)!,
      weightG: p?.weightG ?? null,
      shipBoxes: p?.shipBoxes ?? [],
      looseUnits: p?.looseUnits ?? 1,
      minBox: p?.minBox ?? null,
    }
  })
  return packCart(packLines)
}
