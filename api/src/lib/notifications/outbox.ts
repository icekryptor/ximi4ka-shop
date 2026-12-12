import type { EntityManager } from 'typeorm'
import type { NotificationChannel, OrderEventKey, OrderStatus } from '@ximi4ka-shop/shared'
import { AppDataSource } from '../../config/dataSource.js'
import { Order } from '../../entities/Order.js'
import { OrderNotification } from '../../entities/OrderNotification.js'
import { enqueueCdekShipment } from '../cdek/queue.js'
import { enqueueMetrikaConversion } from '../metrika/queue.js'
import { accrueCashbackForOrder, revokeCashbackForOrder } from '../coins/cashback.js'
import { grantMaterialsForOrder } from '../materials/grants.js'
import { partnerChatFor } from '../partners/telegram.js'
import { isDoublePrize, reclaimRoulettePrize, releaseRoulettePrize } from '../roulette/claim.js'

// Куда сообщаем о каждом событии заказа.
export const CHANNELS: NotificationChannel[] = ['sheets', 'telegram']

// Единственное событие, которое попадает в Telegram.
export const TELEGRAM_EVENT: OrderEventKey = 'status:paid'

// Куда уходит событие. В рабочий чат — только карточка оплаченного заказа:
// созданные, но не оплаченные заказы склад не интересуют, их видно в админке
// и в таблице. Остальные смены статуса — только в таблицу: ответы на карточку
// заспамливали чат и мешали складу (решение владельца,
// docs/superpowers/specs/2026-09-25-cdek-auto-orders-design.md §6; про
// «только после оплаты» — 08.10.2026).
// Сигналы менеджеру — отдельные сообщения в рабочий чат, не карточка заказа
// и не строка таблицы (заказы из Яндекса, docs/superpowers/specs/2026-10-11-ycp-integration-design.md):
// оплата при получении и отмена оплаченного (или отправленного) заказа.
// Сюда же — заказ, который не удалось создать в СДЭК: покупателю обещан трек
// «от менеджера», а без сигнала о сбое менеджер о нём не знал (XM-2026-00153).
// И заказ, оплаченный после отказа или отмены, чей приз рулетки уже не вернуть (R3).
// И второе списание за уже оплаченный заказ — лишний платёж менеджер возвращает вручную.
export const MANAGER_ALERT_EVENTS: readonly OrderEventKey[] = [
  'ycp:on_delivery',
  'ycp:cancel_after_ship',
  'cdek:failed',
  'roulette:double_prize',
  'payment:duplicate',
]

// Письма покупателю. Трек СДЭК раньше был только на странице «спасибо» и в
// кабинете — гость, закрывший вкладку, его не видел.
export const CUSTOMER_EMAIL_EVENTS: readonly OrderEventKey[] = ['cdek:track']

// Партнёру — только оплаченный заказ с его кодом, в его группу (решение владельца
// 13.12.2026). Не через channelsForEvent: канал зависит от заказа, а не от события.
export async function enqueuePartnerNotification(em: EntityManager, order: Order): Promise<void> {
  if (!partnerChatFor(order.promoCode)) return
  await em
    .createQueryBuilder()
    .insert()
    .into(OrderNotification)
    .values({ orderId: order.id, channel: 'partner', eventKey: TELEGRAM_EVENT })
    .orIgnore()
    .execute()
}

export function isManagerAlert(eventKey: OrderEventKey): boolean {
  return MANAGER_ALERT_EVENTS.includes(eventKey)
}

export function channelsForEvent(eventKey: OrderEventKey): NotificationChannel[] {
  if (isManagerAlert(eventKey)) return ['telegram']
  if (CUSTOMER_EMAIL_EVENTS.includes(eventKey)) return ['email']
  return eventKey === TELEGRAM_EVENT ? CHANNELS : ['sheets']
}

// pending — стартовое состояние, отдельным событием не считается: о нём
// сообщает `created`.
export function statusEventKey(status: OrderStatus): OrderEventKey | null {
  return status === 'pending' ? null : (`status:${status}` as OrderEventKey)
}

// Единственная точка постановки в очередь. Вызывать внутри транзакции,
// которая меняет заказ: событие и заказ сохраняются или откатываются вместе.
// Повтор того же события — no-op (уникальный индекс + ON CONFLICT DO NOTHING).
export async function enqueueOrderEvent(
  em: EntityManager,
  orderId: string,
  eventKey: OrderEventKey,
): Promise<void> {
  await em
    .createQueryBuilder()
    .insert()
    .into(OrderNotification)
    .values(channelsForEvent(eventKey).map((channel) => ({ orderId, channel, eventKey })))
    .orIgnore()
    .execute()
}

// Пишет смену статуса заказа и, если статус изменился, ставит событие и, при
// оплате, заказ в очередь СДЭК и выдачу материалов — внутри переданной транзакции
// (СДЭК придерживается, если поздняя оплата дала второй приз рулетки, R3/M3). Пишем только
// колонки, которые эти вызовы меняют (status, paid_at, status_history и
// привязку платежа), а не всю сущность: save() записал бы и устаревший
// telegram_message_id из памяти поверх id карточки, который обработчик
// очереди успел сохранить, пока шли сетевые вызовы.
export async function writeOrderStatusEvent(
  em: EntityManager,
  order: Order,
  previousStatus: OrderStatus,
): Promise<void> {
  // Первый переход в «получен» — фиксируем момент получения.
  const stampDelivered = order.status === 'delivered' && previousStatus !== 'delivered'
  if (stampDelivered) order.deliveredAt = new Date()
  await em.update(Order, order.id, {
    status: order.status,
    paidAt: order.paidAt,
    ...(stampDelivered ? { deliveredAt: order.deliveredAt } : {}),
    statusHistory: order.statusHistory,
    // Привязку платежа никто не снимает — null из памяти не пишем. Провайдер — вместе с ней:
    // вебхук прошлой формы мог вернуть заказ на неё после смены способа (retry.ts).
    ...(order.paymentIntentId
      ? { paymentIntentId: order.paymentIntentId, paymentProvider: order.paymentProvider }
      : {}),
  })
  const becamePaid = order.status === 'paid' && previousStatus !== 'paid'
  const key = order.status === previousStatus ? null : statusEventKey(order.status)
  if (key) await enqueueOrderEvent(em, order.id, key)
  // Кэшбек: начисляем при первом получении, отзываем при отмене полученного заказа.
  if (stampDelivered) await accrueCashbackForOrder(em, order)
  if (order.status === 'cancelled' && previousStatus === 'delivered') {
    await revokeCashbackForOrder(em, order)
  }
  // Приз рулетки: неоплаченный заказ, который не оплатился или отменён, его возвращает
  // (V1, R2 — только из pending: оплаченный приз мог уехать в посылке). Поздняя оплата
  // такого заказа забирает приз снова, а если не вышло — сигнал менеджеру (R3).
  // R3 опирается на то, что из failed/cancelled нет пути обратно в pending: заказ,
  // вернувший приз, снова приз получает только оплатой.
  if (previousStatus === 'pending' && (order.status === 'failed' || order.status === 'cancelled')) {
    await releaseRoulettePrize(em, order.id)
  }
  // Второй приз (M3): заказ в СДЭК сам не уходит — менеджер решает, класть ли приз, и
  // создаёт отправку кнопкой «Создать в СДЭК» в админке. Карточка status:paid уходит как обычно.
  let holdCdek = false
  if (becamePaid && (previousStatus === 'failed' || previousStatus === 'cancelled')) {
    if (isDoublePrize(await reclaimRoulettePrize(em, order))) {
      holdCdek = true
      await enqueueOrderEvent(em, order.id, 'roulette:double_prize')
    }
  }
  // Оплаченный заказ — в очередь создания в СДЭК, той же транзакцией.
  if (becamePaid) {
    if (!holdCdek) await enqueueCdekShipment(em, order)
    await enqueueMetrikaConversion(em, order)
    await grantMaterialsForOrder(em, order)
    await enqueuePartnerNotification(em, order)
  }
}

// То же в своей транзакции — для вебхука Т-Кассы, сверки и ручной смены
// статуса в админке.
export async function saveOrderWithStatusEvent(
  order: Order,
  previousStatus: OrderStatus,
): Promise<Order> {
  return AppDataSource.transaction(async (em) => {
    await writeOrderStatusEvent(em, order, previousStatus)
    return order
  })
}
