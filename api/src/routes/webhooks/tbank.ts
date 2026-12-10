import { Router } from 'express'
import { AppDataSource } from '../../config/dataSource.js'
import { Order } from '../../entities/Order.js'
import { TBankProvider, orderNumberFromTbankOrderId } from '../../lib/payments/tbank.js'
import { applyPaymentEvent } from '../../lib/payments/settle.js'

export const tbankWebhookRouter: Router = Router()

// Т-Касса payment notifications (NotificationURL).
//
// Contract: answer HTTP 200 with the plain-text body `OK` as fast as
// possible — anything else makes Т-Касса retry hourly for 24h, then daily
// for a month. So every recognized-but-uninteresting case (unknown order,
// repeat of an already-applied status, intermediate statuses) still gets
// an `OK`; only a failed signature check is rejected.
tbankWebhookRouter.post('/', async (req, res, next) => {
  try {
    // Always the tbank adapter here regardless of PAYMENT_PROVIDER — the
    // endpoint exists only for Т-Касса, and signature verification fails
    // closed when TBANK_* credentials are not configured.
    const provider = new TBankProvider()
    const event = provider.verifyAndParseWebhook(req.body)
    if (!event) {
      res.status(403).json({
        error: {
          code: 'invalid_notification',
          message: 'Notification signature check failed',
        },
      })
      return
    }

    const repo = AppDataSource.getRepository(Order)
    let order = await repo.findOneBy({ paymentIntentId: event.externalId })
    if (!order && event.orderNumber) {
      order = await repo.findOneBy({ orderNumber: orderNumberFromTbankOrderId(event.orderNumber) })
    }

    if (!order) {
      console.error(
        `tbank webhook: no order for PaymentId=${event.externalId} OrderId=${event.orderNumber}`,
      )
      res.status(200).type('text/plain').send('OK')
      return
    }

    // Под блокировкой строки (settle.ts): статус прошлой попытки после повторной оплаты или
    // смены способа (retry.ts) заказ не трогает, её оплата засчитывается, второе списание —
    // сигнал менеджеру. Повтор того же статуса — no-op.
    await applyPaymentEvent(order.id, {
      provider: 'tbank',
      paymentId: event.externalId,
      status: event.status,
      isCurrent: (o) =>
        o.paymentProvider !== 'yandex_pay' &&
        (o.paymentIntentId === null || o.paymentIntentId === event.externalId),
    })

    res.status(200).type('text/plain').send('OK')
  } catch (err) {
    next(err)
  }
})
