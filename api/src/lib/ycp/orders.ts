import { activePreorder } from '@ximi4ka-shop/shared/types/restock'
import type { EntityManager, FindOptionsWhere } from 'typeorm'
import type { OrderStatus } from '@ximi4ka-shop/shared'
import { isPaidOrderStatus } from '@ximi4ka-shop/shared/types/order'
import { AppDataSource } from '../../config/dataSource.js'
import { CdekShipment } from '../../entities/CdekShipment.js'
import { Customer } from '../../entities/Customer.js'
import { Order } from '../../entities/Order.js'
import { promisedCashback } from '../coins/cashback.js'
import { getSettings } from '../settings.js'
import { OrderItem } from '../../entities/OrderItem.js'
import { normalizeEmail } from '../account/emailCodes.js'
import { enqueueOrderEvent, writeOrderStatusEvent } from '../notifications/outbox.js'
import { nextOrderNumber } from '../orderNumber.js'
import { isUniqueViolation } from '../pgErrors.js'
import { packCart } from '../shipping/pack.js'
import { parseYcpOptionId } from './deliveryOptions.js'
import { lookupPickupPoint } from './pickupPoints.js'
import { normalizeYcpId, ycpGoodsTotal, ycpPackLines, type YcpLine } from './pricing.js'

export interface ActualInventoryItem {
  id: string
  regular_price: number
  final_price: number
  warehouses: { id: string; available_quantity: number }[]
}

// Расхождение цены или нехватка остатка — 409 с actual_inventory (спека YCP,
// POST /checkout п. 2). Сверяем целые рубли без допуска: Яндекс присылает ровно
// то, что отдал basket/check, а тот считает тем же loadYcpLines.
export function inventoryConflict(
  items: readonly { id: string; regular_price: number; final_price: number }[],
  lines: ReadonlyMap<string, YcpLine>,
  warehouseId: string,
): { items: ActualInventoryItem[] } | null {
  let changed = false
  const actual = new Map<string, ActualInventoryItem>()
  for (const item of items) {
    const key = normalizeYcpId(item.id)
    const line = lines.get(key)
    if (!line) {
      changed = true
      actual.set(key, {
        id: item.id,
        regular_price: item.regular_price,
        final_price: item.final_price,
        warehouses: [{ id: warehouseId, available_quantity: 0 }],
      })
      continue
    }
    if (
      line.regularPriceRub !== item.regular_price ||
      line.finalPriceRub !== item.final_price ||
      line.quantity > line.availableQuantity
    ) {
      changed = true
    }
    actual.set(key, {
      id: line.product.id,
      regular_price: line.regularPriceRub,
      final_price: line.finalPriceRub,
      warehouses: [{ id: warehouseId, available_quantity: line.availableQuantity }],
    })
  }
  return changed ? { items: [...actual.values()] } : null
}

export interface YcpOrderAddress {
  locality?: string
  address?: string
  apartment?: string
  entrance?: string
  floor?: string
  intercom?: string
  pickup_point_id?: string
}

export interface YcpCheckoutInput {
  session_id: string
  customer: { full_name: string; phone: string; email: string }
  delivery: {
    delivery_method: 'courier' | 'pickup_point'
    price: number
    address: YcpOrderAddress
    ycp_delivery_option_id?: string
    delivery_notes?: string
  }
}

function joinParts(parts: (string | null | undefined)[], separator: string): string | null {
  const joined = parts
    .map((p) => p?.trim())
    .filter(Boolean)
    .join(separator)
  return joined === '' ? null : joined
}

// Заказ из Яндекса: та же структура, что у заказа с сайта, но цены — те, что
// спишет Яндекс (final_price × количество), доставка — delivery.price, подарка
// нет, оплата — у Яндекса (paymentProvider ycp, в Т-Кассу не идёт).
export async function createYcpOrder(
  input: YcpCheckoutInput,
  lines: YcpLine[],
): Promise<{ created: Order } | { existing: Order }> {
  const d = input.delivery
  const a = d.address
  const isPvz = d.delivery_method === 'pickup_point'
  const option = parseYcpOptionId(d.ycp_delivery_option_id)
  const found = isPvz && a.pickup_point_id ? lookupPickupPoint(a.pickup_point_id) : null
  const point = typeof found === 'object' ? found : null
  const subtotalRub = lines.reduce((sum, l) => sum + l.regularPriceRub * l.quantity, 0)
  const goodsRub = ycpGoodsTotal(lines)
  const shippingRub = Math.round(d.price)
  // Промокодов в заказах из Яндекса нет: обещание — от суммы товаров по ценам Яндекса.
  const cashbackPromisedCoins = promisedCashback(
    { subtotalRub, discountRub: subtotalRub - goodsRub, promoDiscountRub: 0 },
    await getSettings(),
  )
  // Тем же правилом, что и публичный чекаут: владелец подтверждённого email.
  // По телефону не связываем — телефон не подтверждён.
  const owner = await AppDataSource.getRepository(Customer).findOneBy({
    email: normalizeEmail(input.customer.email),
  })
  try {
    const created = await AppDataSource.transaction(async (em) => {
      const orderNumber = await nextOrderNumber(em)
      const repo = em.getRepository(Order)
      const order = await repo.save(
        repo.create({
          orderNumber,
          status: 'pending',
          source: 'ycp',
          externalSessionId: input.session_id,
          customerId: owner?.id ?? null,
          placedSignedIn: false,
          customerName: input.customer.full_name,
          customerPhone: input.customer.phone,
          customerEmail: input.customer.email,
          customerTelegram: null,
          deliveryAddress: {
            address: isPvz
              ? (point?.point.address ??
                joinParts([a.locality, a.address], ', ') ??
                `ПВЗ СДЭК ${a.pickup_point_id}`)
              : (joinParts(
                  [a.locality, a.address, a.apartment ? `кв. ${a.apartment}` : null],
                  ', ',
                ) ?? ''),
            comment: joinParts(
              [
                d.delivery_notes,
                a.entrance ? `подъезд ${a.entrance}` : null,
                a.floor ? `этаж ${a.floor}` : null,
                a.intercom ? `домофон ${a.intercom}` : null,
              ],
              '; ',
            ),
            cityCode: point?.cityCode ?? option?.cityCode ?? null,
            deliveryPointCode: isPvz ? (a.pickup_point_id ?? null) : null,
            postalCode: null,
            // Расчёт делал Яндекс по нашему delivery/options; тариф для СДЭК
            // воркер возьмёт из окружения по способу доставки.
            quote: null,
            packages: packCart(ycpPackLines(lines)),
          },
          deliveryMethod: isPvz ? 'cdek_pvz' : 'cdek_courier',
          subtotalRub,
          discountRub: subtotalRub - goodsRub,
          shippingRub,
          totalRub: goodsRub + shippingRub,
          cashbackPromisedCoins,
          paymentProvider: 'ycp',
          idempotencyKey: null,
          statusHistory: [],
        }),
      )
      const preorder = activePreorder()
      const itemRepo = em.getRepository(OrderItem)
      order.items = await itemRepo.save(
        lines.map((l) =>
          itemRepo.create({
            orderId: order.id,
            productId: l.product.id,
            productSnapshot: {
              name: l.product.name,
              sku: l.product.sku,
              priceRub: l.product.priceRub,
              ...(preorder ? { preorderShipOn: preorder.shipOn } : {}),
            },
            quantity: l.quantity,
            unitPriceRub: l.finalPriceRub,
            lineTotalRub: l.finalPriceRub * l.quantity,
          }),
        ),
      )
      await enqueueOrderEvent(em, order.id, 'created')
      return order
    })
    return { created }
  } catch (err) {
    // Два одновременных /checkout одной сессии: проигравший гонку за
    // уникальный индекс отвечает 409, как на обычный повтор.
    if (!isUniqueViolation(err)) throw err
    const existing = await AppDataSource.getRepository(Order).findOneBy({
      externalSessionId: input.session_id,
    })
    if (!existing) throw err
    return { existing }
  }
}

// Заказ под блокировкой строки (SELECT … FOR UPDATE): два одновременных вызова
// Яндекса для одного заказа выполняются по очереди, и второй видит уже
// изменённый статус — событие и отправка в СДЭК не двоятся.
export async function withLockedOrder<T>(
  where: FindOptionsWhere<Order>,
  fn: (em: EntityManager, order: Order | null) => Promise<T>,
): Promise<T> {
  return AppDataSource.transaction(async (em) => {
    const order = await em
      .getRepository(Order)
      .findOne({ where, lock: { mode: 'pessimistic_write' } })
    return fn(em, order)
  })
}

export function appendYcpHistory(order: Order, to: OrderStatus, now: Date, comment: string): void {
  order.statusHistory = [
    ...(order.statusHistory ?? []),
    { from: order.status, to, at: now.toISOString(), by: 'ycp', comment },
  ]
  order.status = to
}

export type YcpPlacedOutcome = 'paid' | 'already_paid' | 'on_delivery' | 'cancelled' | 'not_found'

export interface YcpPlacedInput {
  sessionId: string
  orderId: string
  paymentMethod: 'online' | 'on_delivery'
  onlinePaymentMethod: string | null
  acquiringId: string | null
}

// Яндекс сообщил, что заказ оформлен (спека YCP, POST /checkout/placed).
// online — деньги уже у Яндекса: paid тем же путём, что вебхук Т-Кассы
// (событие, карточка в чат, очередь СДЭК). on_delivery не поддерживаем:
// заказ остаётся неоплаченным, менеджеру — сигнал.
export async function markYcpOrderPlaced(
  input: YcpPlacedInput,
  now: Date = new Date(),
): Promise<YcpPlacedOutcome> {
  return withLockedOrder({ externalSessionId: input.sessionId }, async (em, order) => {
    if (!order) return 'not_found'
    if (order.status === 'cancelled') return 'cancelled'
    if (isPaidOrderStatus(order.status)) {
      // Заказ оплачен другим путём (вебхук, ручная отметка): запоминаем order_id
      // Яндекса, иначе /order/cancel не найдёт заказ (404) и мы отгрузим отменённое.
      // Другой id у уже привязанного заказа не перезаписываем — только лог
      // (номер заказа и id, без данных покупателя).
      if (!order.externalOrderId) {
        await em.update(Order, order.id, { externalOrderId: input.orderId })
      } else if (order.externalOrderId !== input.orderId) {
        console.warn(
          `[ycp] /checkout/placed: у заказа ${order.orderNumber} уже сохранён order_id ${order.externalOrderId}, пришёл другой: ${input.orderId}`,
        )
      }
      return 'already_paid'
    }
    await em.update(Order, order.id, { externalOrderId: input.orderId })
    if (input.paymentMethod === 'on_delivery') {
      await enqueueOrderEvent(em, order.id, 'ycp:on_delivery')
      return 'on_delivery'
    }
    const previous = order.status
    order.paidAt = order.paidAt ?? now
    order.paymentIntentId = input.acquiringId ?? order.paymentIntentId
    appendYcpHistory(
      order,
      'paid',
      now,
      input.onlinePaymentMethod
        ? `Оплата в Яндексе: ${input.onlinePaymentMethod}`
        : 'Оплата в Яндексе',
    )
    await writeOrderStatusEvent(em, order, previous)
    return 'paid'
  })
}

// Отправка в СДЭК начата: заказ уже ушёл в СДЭК или мог уйти (POST был).
// Очередь queued без попытки отправки ещё не начата — обработчик отменённый
// заказ не отправит (lib/cdek/worker.ts, PAID_STATUSES). Но queued с attempts > 0
// и без uuid — «мог уйти»: прошлый POST мог дойти до СДЭК, а ответ потеряться
// (таймаут, 5xx; та же неоднозначность описана в lib/cdek/worker.ts).
export function isShipmentStarted(
  s: Pick<CdekShipment, 'state' | 'cdekUuid' | 'submittedAt' | 'attempts'> | null,
): boolean {
  if (!s) return false
  return (
    s.state === 'registering' ||
    s.state === 'created' ||
    s.cdekUuid !== null ||
    s.submittedAt !== null ||
    (s.state === 'queued' && s.attempts > 0)
  )
}

// Сессия не завершена (час прошёл или покупатель вернулся в корзину). Резерва
// нет — снимать нечего; оплаченный заказ не трогаем.
export async function cancelYcpSession(
  sessionId: string,
  now: Date = new Date(),
): Promise<'not_found' | 'cancelled' | 'unchanged'> {
  return withLockedOrder({ externalSessionId: sessionId }, async (em, order) => {
    if (!order) return 'not_found'
    if (order.status !== 'pending') return 'unchanged'
    const previous = order.status
    appendYcpHistory(order, 'cancelled', now, 'Сессия оформления в Яндексе отменена')
    await writeOrderStatusEvent(em, order, previous)
    return 'cancelled'
  })
}

// Яндекс отменил оформленный заказ. Отменяем в базе всегда; если заказ был
// оплачен или отправлен либо отправка в СДЭК начата — менеджеру сигнал: склад
// уже получил карточку «оплачен», отмена в СДЭК и возврат денег — руками
// (автовозврата нет, порядок возврата у Яндекса не описан). Неоплаченный заказ
// сигнала не требует. Результат 'cancelled_after_ship' — как и раньше только
// при начатой отправке или статусе shipped.
export async function cancelYcpOrder(
  externalOrderId: string,
  now: Date = new Date(),
): Promise<'not_found' | 'cancelled' | 'cancelled_after_ship' | 'unchanged'> {
  return withLockedOrder({ externalOrderId }, async (em, order) => {
    if (!order) return 'not_found'
    if (order.status === 'cancelled') return 'unchanged'
    const shipment = await em.getRepository(CdekShipment).findOneBy({ orderId: order.id })
    const shipped =
      order.status === 'shipped' || order.status === 'delivered' || isShipmentStarted(shipment)
    const previous = order.status
    appendYcpHistory(order, 'cancelled', now, 'Заказ отменён в Яндексе')
    await writeOrderStatusEvent(em, order, previous)
    if (isPaidOrderStatus(previous) || shipped) {
      await enqueueOrderEvent(em, order.id, 'ycp:cancel_after_ship')
    }
    return shipped ? 'cancelled_after_ship' : 'cancelled'
  })
}
