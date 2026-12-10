import { Router, type ErrorRequestHandler } from 'express'
import { isPaidOrderStatus } from '@ximi4ka-shop/shared/types/order'
import { AppDataSource } from '../../config/dataSource.js'
import { Order } from '../../entities/Order.js'
import { applyPaymentStatus } from '../../lib/payments/orderStatus.js'
import { orderNumberFromYandexOrderId } from '../../lib/payments/yandexPay/client.js'
import { verifyYandexWebhook } from '../../lib/payments/yandexPay/webhook.js'
import { alertDuplicatePayment } from '../../lib/payments/duplicate.js'
import { saveOrderWithStatusEvent } from '../../lib/notifications/outbox.js'

export const yandexPayWebhookRouter: Router = Router()

// HTTP-статус отказа по reasonCode. Любой не-200 Яндекс повторяет до суток.
const FAIL_STATUS = { UNAUTHORIZED: 401, TOKEN_EXPIRED: 401, OTHER: 400 } as const

// Уведомления Яндекс Пэй. Callback URL в кабинете — https://ximi4ka.ru/api/webhooks/yandex-pay,
// путь /v1/webhook Яндекс дописывает сам. 200 {"status":"success"} — обработано, в том
// числе неизвестный заказ, заказ другого провайдера и повтор статуса; не-200 — только
// при неудачной проверке токена. Статус применяется как у Т-Кассы: уведомления, выдача
// материалов и офлайн-конверсии Метрики срабатывают без доработок.
yandexPayWebhookRouter.post('/v1/webhook', async (req, res, next) => {
  try {
    const rawBody = Buffer.isBuffer(req.body) ? req.body : undefined
    const result = await verifyYandexWebhook(rawBody)
    if (!result.ok) {
      res
        .status(FAIL_STATUS[result.reasonCode])
        .json({ status: 'fail', reasonCode: result.reasonCode, reason: result.reason })
      return
    }

    // orderId у Яндекса — номер заказа, у повторной попытки с суффиксом «-r…» (retry.ts).
    const yandexOrderId = result.orderNumber
    const repo = AppDataSource.getRepository(Order)
    const order =
      (await repo.findOneBy({ orderNumber: yandexOrderId })) ??
      (await repo.findOneBy({ orderNumber: orderNumberFromYandexOrderId(yandexOrderId) }))
    if (!order) {
      console.error(`yandex_pay webhook: заказ ${yandexOrderId} не найден — ответили 200`)
      res.status(200).json({ status: 'success' })
      return
    }
    // Заказы ручной оплаты, CloudPayments и YCP с совпавшим номером подписанное событие не
    // трогает. Заказ Т-Кассы — только если покупатель ушёл со Сплита на Т-Кассу (ниже).
    if (order.paymentProvider !== 'yandex_pay' && order.paymentProvider !== 'tbank') {
      console.error(
        `yandex_pay webhook: заказ ${order.orderNumber} оплачивается не через Яндекс Пэй`,
      )
      res.status(200).json({ status: 'success' })
      return
    }

    let changed = false
    // Событие не той формы, что сейчас привязана к заказу: покупатель нажал «Оплатить» ещё
    // раз или перешёл на Т-Кассу (retry.ts). Отказ или промежуточный статус прошлой формы
    // заказ не трогает. Оплату по ней засчитываем и привязываем заказ к ней; за уже
    // оплаченный заказ — это второе списание, его возвращает менеджер.
    const current =
      order.paymentProvider === 'yandex_pay' &&
      (order.paymentIntentId === null || order.paymentIntentId === yandexOrderId)
    if (!current) {
      if (result.status === 'paid' && isPaidOrderStatus(order.status)) {
        await alertDuplicatePayment(order, `Яндекс Пэй orderId=${yandexOrderId}`)
      }
      if (result.status !== 'paid' || isPaidOrderStatus(order.status)) {
        res.status(200).json({ status: 'success' })
        return
      }
      order.paymentProvider = 'yandex_pay'
      order.paymentIntentId = yandexOrderId
      changed = true
    }
    if (!order.paymentIntentId) {
      order.paymentIntentId = yandexOrderId
      changed = true
    }
    // Повтор того же статуса — no-op внутри applyPaymentStatus.
    const previousStatus = order.status
    if (applyPaymentStatus(order, result.status, 'yandex_pay')) changed = true
    if (changed) await saveOrderWithStatusEvent(order, previousStatus)

    res.status(200).json({ status: 'success' })
  } catch (err) {
    next(err)
  }
})

// express.raw отклоняет тело больше лимита (entity.too.large) — отвечаем в формате
// Яндекса, а не общим 500.
export const yandexPayWebhookErrors: ErrorRequestHandler = (err, _req, res, next) => {
  if ((err as { type?: unknown } | null)?.type === 'entity.too.large') {
    res
      .status(413)
      .json({ status: 'fail', reasonCode: 'OTHER', reason: 'Request body is too large' })
    return
  }
  next(err)
}
