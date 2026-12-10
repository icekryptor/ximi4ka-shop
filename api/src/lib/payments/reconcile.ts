import { AppDataSource } from '../../config/dataSource.js'
import { Order } from '../../entities/Order.js'
import { getPaymentProvider } from './index.js'
import { getYandexOrderStatus } from './yandexPay/client.js'
import { hasYandexPayMerchant } from './yandexPay/config.js'
import { getCloudPaymentsStatus } from './cloudpayments/client.js'
import { hasCloudPaymentsKeys } from './cloudpayments/config.js'
import { settlePaymentStatus } from './settle.js'
import type { PaymentProvider } from './types.js'

// Reconciliation job skeleton: webhooks can get lost (network, deploys),
// so pending orders that already have a provider-side payment are re-polled
// via GetState and settled to paid/failed.

// Don't poll orders younger than this — the customer is likely still on the
// payment form and the webhook will arrive on its own.
export const RECONCILE_MIN_AGE_MS = 2 * 60 * 1000
export const RECONCILE_INTERVAL_MS = 60 * 1000

export const YANDEX_RECONCILE_MAX_AGE_DAYS = 8

// Неоплаченный (failed) заказ может получить новую форму со страницы заказа (retry.ts) —
// статус при этом остаётся failed (R3). Если вебхук новой формы потеряется, оплату найдёт
// сверка: failed-заказы Т-Кассы и Яндекс Пэй опрашиваем ещё столько дней после провала
// (форма Т-Банка живёт сутки, Яндекса — трое).
export const FAILED_RECONCILE_MAX_AGE_DAYS = 3

// Запуск по таймеру не наслаивается на незаконченный предыдущий: иначе два прогона
// могут применить один и тот же статус и дважды поставить в очередь исходящие события.
export function skipWhileRunning(run: () => Promise<unknown>): () => Promise<void> {
  let running = false
  return async () => {
    if (running) return
    running = true
    try {
      await run()
    } finally {
      running = false
    }
  }
}

export interface ReconcileResult {
  checked: number
  updated: number
}

export async function reconcilePendingOrders(
  provider: PaymentProvider,
  minAgeMs: number = RECONCILE_MIN_AGE_MS,
): Promise<ReconcileResult> {
  const repo = AppDataSource.getRepository(Order)
  // The age cutoff is computed IN SQL: created_at is `timestamp without
  // time zone` filled by the DB's now(), so comparing it against a JS Date
  // parameter would silently shift by the server/session timezone offset.
  const pending = await repo
    .createQueryBuilder('o')
    .where(
      "(o.status = 'pending' OR (o.status = 'failed' AND o.payment_provider IN ('tbank', 'yandex_pay') AND (o.status_history -> -1 ->> 'at')::timestamptz > now() - make_interval(days => :failedDays)))",
      { failedDays: FAILED_RECONCILE_MAX_AGE_DAYS },
    )
    .andWhere('o.payment_intent_id IS NOT NULL')
    // Заказы из Яндекса оплачены у Яндекса: Т-Касса о них не знает.
    .andWhere("o.payment_provider <> 'ycp'")
    // Заказ Яндекса живёт YANDEX_ORDER_TTL_SEC (3 суток), потом Яндекс сам ставит FAILED.
    // Ссылки Яндекса и CloudPayments живут ограниченно; если статус так и не пришёл,
    // старше 8 суток не опрашиваем.
    .andWhere(
      "(o.payment_provider NOT IN ('yandex_pay', 'cloudpayments') OR o.created_at > now() - make_interval(days => :maxDays))",
      { maxDays: YANDEX_RECONCILE_MAX_AGE_DAYS },
    )
    .andWhere('o.created_at < now() - make_interval(secs => :ageSec)', {
      ageSec: minAgeMs / 1000,
    })
    .orderBy('o.created_at', 'ASC')
    .getMany()

  let updated = 0
  for (const order of pending) {
    // Яндекс Пэй сверяется по orderId текущей формы (у повторной попытки он с суффиксом,
    // retry.ts), CloudPayments — у себя по номеру заказа, остальные — как раньше.
    const status =
      order.paymentProvider === 'yandex_pay'
        ? await getYandexOrderStatus(order.paymentIntentId ?? order.orderNumber)
        : order.paymentProvider === 'cloudpayments'
          ? await getCloudPaymentsStatus(order)
          : await provider.getStatus(order.paymentIntentId!)
    if (status === 'unknown') continue
    // Под блокировкой и только для того же платежа: пока сверка шла по списку, покупатель
    // мог нажать «Оплатить» и получить новый платёж (retry.ts).
    const { applied } = await settlePaymentStatus(
      order.id,
      order.paymentIntentId,
      status,
      'reconcile',
    )
    if (applied) updated += 1
  }
  return { checked: pending.length, updated }
}

// Started from the api entry point. Only meaningful for providers that
// actually create online payments — in manual mode there is nothing to poll.
export function startReconciliationJob(
  provider: PaymentProvider = getPaymentProvider(),
  env: NodeJS.ProcessEnv = process.env,
): NodeJS.Timeout | null {
  // Т-Касса — как раньше; Яндекс и CloudPayments досверяются, пока заданы их ключи.
  if (provider.name !== 'tbank' && !hasYandexPayMerchant(env) && !hasCloudPaymentsKeys(env))
    return null
  const tick = skipWhileRunning(() =>
    reconcilePendingOrders(provider).catch((err) => {
      console.error('payments: reconciliation run failed', err)
    }),
  )
  const timer = setInterval(() => void tick(), RECONCILE_INTERVAL_MS)
  // Never keep the process alive just for the poller.
  timer.unref()
  return timer
}
