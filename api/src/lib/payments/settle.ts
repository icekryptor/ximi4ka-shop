import { AppDataSource } from '../../config/dataSource.js'
import { Order } from '../../entities/Order.js'
import { writeOrderStatusEvent } from '../notifications/outbox.js'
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
