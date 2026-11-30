import type { EntityManager } from 'typeorm'
import type { NotificationChannel, OrderEventKey, OrderStatus } from '@ximi4ka-shop/shared'
import { AppDataSource } from '../../config/dataSource.js'
import { Order } from '../../entities/Order.js'
import { OrderNotification } from '../../entities/OrderNotification.js'
import { enqueueCdekShipment } from '../cdek/queue.js'
import { enqueueMetrikaConversion } from '../metrika/queue.js'
import { accrueCashbackForOrder, revokeCashbackForOrder } from '../coins/cashback.js'
import { grantMaterialsForOrder } from '../materials/grants.js'
import { createPendingSpinIfEligible } from '../roulette/spins.js'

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
// И рулетка, которая не крутится: оплаченный заказ без СДЭК и карточки иначе
// висел бы молча.
export const MANAGER_ALERT_EVENTS: readonly OrderEventKey[] = [
  'ycp:on_delivery',
  'ycp:cancel_after_ship',
  'cdek:failed',
  'roulette:stuck',
]

// Письма покупателю. Трек СДЭК раньше был только на странице «спасибо» и в
// кабинете — гость, закрывший вкладку, его не видел.
export const CUSTOMER_EMAIL_EVENTS: readonly OrderEventKey[] = ['cdek:track']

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
// (СДЭК и status:paid придерживаются, если заказу выдан спин рулетки). Пишем только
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
    // Привязку платежа никто не снимает — null из памяти не пишем.
    ...(order.paymentIntentId ? { paymentIntentId: order.paymentIntentId } : {}),
  })
  // Новогодняя рулетка: при первой оплате подходящий заказ получает спин, а
  // создание в СДЭК и карточка заказа (status:paid — чат и таблица) ждут спина:
  // приз должен попасть в посылку и в карточку. Их ставит releaseHeldOrder
  // после спина. Метрику и материалы не придерживаем.
  const becamePaid = order.status === 'paid' && previousStatus !== 'paid'
  const heldForSpin = becamePaid && (await createPendingSpinIfEligible(em, order))
  const key = order.status === previousStatus ? null : statusEventKey(order.status)
  if (key && !(heldForSpin && key === 'status:paid')) await enqueueOrderEvent(em, order.id, key)
  // Кэшбек: начисляем при первом получении, отзываем при отмене полученного заказа.
  if (stampDelivered) await accrueCashbackForOrder(em, order)
  if (order.status === 'cancelled' && previousStatus === 'delivered') {
    await revokeCashbackForOrder(em, order)
  }
  // Оплаченный заказ — в очередь создания в СДЭК, той же транзакцией.
  if (becamePaid) {
    if (!heldForSpin) await enqueueCdekShipment(em, order)
    await enqueueMetrikaConversion(em, order)
    await grantMaterialsForOrder(em, order)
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
