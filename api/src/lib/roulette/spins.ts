import type { EntityManager } from 'typeorm'
import type { Order } from '../../entities/Order.js'
import { OrderSpin } from '../../entities/OrderSpin.js'
import { SiteSettings } from '../../entities/SiteSettings.js'
import { enqueueCdekShipment } from '../cdek/queue.js'
import { GIFT_THRESHOLD_RUB, giftThresholdBaseRub } from '../gift.js'
import { enqueueOrderEvent } from '../notifications/outbox.js'

// Право на спин решается в момент оплаты: выключатель рулетки включён, заказ не
// из Яндекса (YCP), за товары после оптовых скидок не меньше порога подарка.
// Выключатель читаем через em — той же транзакцией, что пишет оплату.
async function isEligible(em: EntityManager, order: Order): Promise<boolean> {
  if (order.source === 'ycp') return false
  const settings = await em.findOneBy(SiteSettings, { id: 'default' })
  if (!settings?.rouletteEnabled) return false
  return (await giftThresholdBaseRub(em, order.id)) >= GIFT_THRESHOLD_RUB
}

// Выдаёт спин оплаченному заказу. Вызывать в транзакции, которая переводит
// заказ в paid, после записи заказа: строка заказа уже заблокирована, спин —
// вторым (порядок блокировок R2). Один спин на заказ — PK order_id и
// ON CONFLICT DO NOTHING: повторная оплата или параллельные вебхук и сверка
// второй строки не создают. Возвращает true, если у заказа после этого есть
// спин в статусе pending: тогда СДЭК и карточку заказа (status:paid) придерживаем
// до спина — их ставит releaseHeldOrder. Уже прокрученный или пропущенный спин —
// false: события ставятся как обычно.
export async function createPendingSpinIfEligible(
  em: EntityManager,
  order: Order,
): Promise<boolean> {
  if (await isEligible(em, order)) {
    await em
      .createQueryBuilder()
      .insert()
      .into(OrderSpin)
      .values({ orderId: order.id, status: 'pending' })
      .orIgnore()
      .execute()
  }
  const spin = await em.findOneBy(OrderSpin, { orderId: order.id })
  return spin?.status === 'pending'
}

// Ставит то, что придержали ради спина: заказ в очередь СДЭК (если флаг включён
// и доставка СДЭК) и событие status:paid — карточку в рабочий чат и строку
// таблицы. Повтор — no-op (уникальные индексы очередей).
export async function releaseHeldOrder(em: EntityManager, order: Order): Promise<void> {
  await enqueueCdekShipment(em, order)
  await enqueueOrderEvent(em, order.id, 'status:paid')
}
