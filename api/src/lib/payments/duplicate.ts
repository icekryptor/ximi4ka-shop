import { AppDataSource } from '../../config/dataSource.js'
import type { Order } from '../../entities/Order.js'
import { enqueueOrderEvent } from '../notifications/outbox.js'

// Пришла оплата уже оплаченного заказа другим платежом: покупатель оплатил старую форму
// после повторной оплаты или смены способа (retry.ts). Привязку заказа не меняем — лишний
// платёж менеджер возвращает в кабинете провайдера; сигнал — в рабочий чат (один на заказ).
export async function alertDuplicatePayment(order: Order, payment: string): Promise<void> {
  console.error(
    `payments: ПОВТОРНОЕ списание по ${order.orderNumber}: ${payment} (в заказе ${order.paymentProvider} ${order.paymentIntentId}) — нужен возврат`,
  )
  await AppDataSource.transaction((em) => enqueueOrderEvent(em, order.id, 'payment:duplicate'))
}
