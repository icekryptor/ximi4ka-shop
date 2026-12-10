import { isPaidOrderStatus } from '@ximi4ka-shop/shared/types/order'
import { AppDataSource } from '../../config/dataSource.js'
import { Order } from '../../entities/Order.js'
import { enqueueOrderEvent, writeOrderStatusEvent } from '../notifications/outbox.js'
import { applyPaymentStatus } from './orderStatus.js'
import type { PaymentStatus } from './types.js'

export interface SettleResult {
  /** Статус применён и сохранён. */
  applied: boolean
  /** Заказ, каким он стал под блокировкой; null — заказа нет. */
  order: Order | null
}

// Статус платежа, полученный у банка (GetState), — к заказу под блокировкой строки и
// только если заказ всё ещё привязан к этому платежу. Пока шёл запрос в банк, покупатель
// мог нажать «Оплатить» и привязать новый платёж (retry.ts): тогда статус старого не
// применяем, а его PaymentId в заказ не возвращаем (writeOrderStatusEvent пишет
// paymentIntentId из памяти).
export async function settlePaymentStatus(
  orderId: string,
  paymentIntentId: string | null,
  status: PaymentStatus,
  by: 'tbank' | 'yandex_pay' | 'cloudpayments' | 'reconcile',
  now: Date = new Date(),
): Promise<SettleResult> {
  return AppDataSource.transaction(async (em) => {
    const order = await em
      .getRepository(Order)
      .findOne({ where: { id: orderId }, lock: { mode: 'pessimistic_write' } })
    if (!order || order.paymentIntentId !== paymentIntentId) return { applied: false, order }
    const previousStatus = order.status
    if (!applyPaymentStatus(order, status, by, now)) return { applied: false, order }
    await writeOrderStatusEvent(em, order, previousStatus)
    return { applied: true, order }
  })
}

export interface PaymentEventInput {
  provider: 'tbank' | 'yandex_pay'
  /** Id платежа у провайдера: PaymentId Т-Банка, orderId Яндекса. */
  paymentId: string
  status: PaymentStatus
  /** Платёж — тот, что сейчас привязан к заказу (или заказ ещё не привязан ни к одному). */
  isCurrent: (order: Order) => boolean
}

export type PaymentEventOutcome = 'applied' | 'ignored' | 'duplicate'

// Вебхук провайдера — к заказу под блокировкой строки: решение «текущий платёж / прошлая
// форма / второе списание» и запись принимаются на свежем заказе. Без блокировки два
// одновременных вебхука (оплата старой формы и новой) оба видели бы заказ неоплаченным —
// второе списание прошло бы без сигнала, а вебхук мог бы вернуть заказу платёж, который
// повторная оплата (retry.ts) только что сменила.
//
// Платёж не текущий (покупатель нажал «Оплатить» ещё раз или сменил способ): его отказ
// или промежуточный статус заказ не трогает — он ждёт новую оплату. Деньги по нему
// засчитываем и привязываем заказ к этому платежу; за уже оплаченный заказ — второе
// списание, привязку не меняем, менеджеру сигнал вернуть лишний платёж.
export async function applyPaymentEvent(
  orderId: string,
  event: PaymentEventInput,
  now: Date = new Date(),
): Promise<PaymentEventOutcome> {
  return AppDataSource.transaction(async (em) => {
    const order = await em
      .getRepository(Order)
      .findOne({ where: { id: orderId }, lock: { mode: 'pessimistic_write' } })
    if (!order) return 'ignored'
    const previousStatus = order.status
    let changed = false
    if (!event.isCurrent(order)) {
      if (event.status !== 'paid') return 'ignored'
      if (isPaidOrderStatus(order.status)) {
        console.error(
          `payments: ПОВТОРНОЕ списание по ${order.orderNumber}: ${event.provider} ${event.paymentId} (в заказе ${order.paymentProvider} ${order.paymentIntentId}) — нужен возврат`,
        )
        await enqueueOrderEvent(em, order.id, 'payment:duplicate')
        return 'duplicate'
      }
      order.paymentProvider = event.provider
      order.paymentIntentId = event.paymentId
      changed = true
    }
    if (!order.paymentIntentId) {
      order.paymentIntentId = event.paymentId
      changed = true
    }
    // Повтор того же статуса — no-op внутри applyPaymentStatus.
    if (applyPaymentStatus(order, event.status, event.provider, now)) changed = true
    if (!changed) return 'ignored'
    await writeOrderStatusEvent(em, order, previousStatus)
    return 'applied'
  })
}
