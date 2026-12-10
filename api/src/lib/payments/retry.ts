import { isPaidOrderStatus } from '@ximi4ka-shop/shared/types/order'
import { AppDataSource } from '../../config/dataSource.js'
import { Order } from '../../entities/Order.js'
import { settlePaymentStatus } from './settle.js'
import { TBankProvider } from './tbank.js'
import type { CreatePaymentResult, PaymentCheck } from './types.js'
import { checkYandexPayment, createYandexOrder, rollbackYandexOrder } from './yandexPay/client.js'

// Повторная оплата со страницы заказа (кнопка «Оплатить») — тем же способом или другим.
//
// Покупатель отменил оплату на форме, карту отклонили, Сплит не одобрили или он просто
// передумал и хочет платить иначе. Заказу выдаётся форма выбранного провайдера: Т-Касса
// (карта, СБП) или Яндекс Пэй (Сплит).
//
// Правила:
//   * сначала спрашиваем текущего провайдера о прошлом платеже: уже оплачен — засчитываем
//     оплату; провайдер не ответил — новую форму не создаём;
//   * тот же способ и прошлая форма ещё открыта — отдаём её же ссылку: у заказа не должно
//     быть двух живых форм одного провайдера;
//   * другой способ: если по прошлой форме идёт списание (3-D Secure, авторизация) — ждём
//     его исхода, способ не меняем; если форма просто открыта — закрываем её у провайдера
//     (лучшее усилие) и создаём новую. Если старую форму всё же оплатят, вебхук засчитает
//     оплату или, если заказ уже оплачен, позовёт менеджера вернуть лишний платёж;
//   * статус заказа не возвращаем в pending: из failed путь только в paid вебхуком новой
//     оплаты — на этом держится возврат и повторный захват приза рулетки (notifications/outbox.ts, R3);
//   * отменённый менеджером заказ (cancelled) повторно не оплачивается.

export type RetryProvider = 'tbank' | 'yandex_pay'

// Провайдер оплаты глазами повторной оплаты. Подменяется в тестах.
export interface PaymentGateway {
  check(paymentIntentId: string): Promise<PaymentCheck>
  create(order: Order, orderIdSuffix: string): Promise<CreatePaymentResult | null>
  // Закрыть открытую форму, чтобы её уже нельзя было оплатить. Лучшее усилие.
  abandon(paymentIntentId: string): Promise<void>
}

export type PaymentGateways = Record<RetryProvider, PaymentGateway>

export type RetryPaymentResult =
  | { kind: 'url'; paymentUrl: string }
  | { kind: 'paid' }
  | { kind: 'not_allowed' }
  | { kind: 'in_progress' }
  | { kind: 'unavailable' }

export function isRetryProvider(provider: string): provider is RetryProvider {
  return provider === 'tbank' || provider === 'yandex_pay'
}

// Настоящие провайдеры. Ссылка Яндекса всегда открывается на Сплите (как в чекауте).
export function liveGateways(): PaymentGateways {
  const tbank = new TBankProvider()
  return {
    tbank: {
      check: (id) => tbank.checkPayment(id),
      create: (order, suffix) => tbank.createPayment(order, { orderIdSuffix: suffix }),
      abandon: async (id) => {
        await tbank.cancelPayment(id)
      },
    },
    yandex_pay: {
      check: (id) => checkYandexPayment(id),
      create: (order, suffix) =>
        createYandexOrder(order, { preferSplit: true, orderIdSuffix: suffix }),
      abandon: async (id) => {
        await rollbackYandexOrder(id)
      },
    },
  }
}

export async function retryPayment(
  orderId: string,
  target: RetryProvider,
  gateways: PaymentGateways,
  now: Date = new Date(),
): Promise<RetryPaymentResult> {
  const repo = AppDataSource.getRepository(Order)
  // Позиции нужны чеку Т-Кассы и корзине Яндекса: без них провайдер откажет.
  const order = await repo.findOne({ where: { id: orderId }, relations: { items: true } })
  if (!order) return { kind: 'unavailable' }
  if (isPaidOrderStatus(order.status)) return { kind: 'paid' }
  if (!isRetryProvider(order.paymentProvider)) return { kind: 'not_allowed' }
  if (order.status !== 'pending' && order.status !== 'failed') return { kind: 'not_allowed' }

  const current = order.paymentProvider
  const switching = current !== target
  const previousIntentId = order.paymentIntentId
  if (previousIntentId) {
    const state = await gateways[current].check(previousIntentId)
    if (state === 'unknown') return { kind: 'unavailable' }
    if (state === 'open' || state === 'in_progress') {
      if (!switching) {
        // Форма прошлой попытки ещё жива у провайдера — её и продолжаем.
        return order.paymentUrl
          ? { kind: 'url', paymentUrl: order.paymentUrl }
          : { kind: 'unavailable' }
      }
      if (state === 'in_progress') return { kind: 'in_progress' }
      await gateways[current].abandon(previousIntentId)
    } else {
      // paid — уведомление потерялось; failed у pending-заказа — то же, что сделали бы
      // вебхук или сверка (приз рулетки возвращается до новой оплаты). Под блокировкой:
      // пока шёл запрос, заказ мог оплатиться или получить новую форму в соседней вкладке.
      const settled = await settlePaymentStatus(order.id, previousIntentId, state, 'reconcile', now)
      if (!settled.order) return { kind: 'unavailable' }
      if (isPaidOrderStatus(settled.order.status)) return { kind: 'paid' }
      if (settled.order.paymentIntentId !== previousIntentId)
        return currentLink(settled.order, target)
    }
  }

  // orderId у провайдера уникален на попытку: новая идёт как «<номер>-r<метка>».
  const payment = await gateways[target].create(order, `-r${now.getTime().toString(36)}`)
  if (!payment) return { kind: 'unavailable' }

  // Привязываем новую форму, только если заказ ещё на прошлой: две вкладки, нажавшие
  // «Оплатить» разом, не должны получить две живые формы. Проигравшей вкладке — ссылка
  // победившей; её собственная форма у провайдера истечёт неоплаченной.
  const qb = repo
    .createQueryBuilder()
    .update(Order)
    .set({
      paymentProvider: target,
      paymentIntentId: payment.externalId,
      paymentUrl: payment.paymentUrl,
    })
    .where('id = :id', { id: order.id })
    .andWhere('status IN (:...statuses)', { statuses: ['pending', 'failed'] })
    .andWhere('payment_provider = :current', { current })
  if (previousIntentId) qb.andWhere('payment_intent_id = :prev', { prev: previousIntentId })
  else qb.andWhere('payment_intent_id IS NULL')
  const { affected } = await qb.execute()
  if (affected === 1) {
    if (switching) {
      console.info(
        `payments: заказ ${order.orderNumber} — оплата переключена ${current} → ${target}`,
      )
    }
    return { kind: 'url', paymentUrl: payment.paymentUrl }
  }

  const reloaded = await repo.findOneBy({ id: order.id })
  return reloaded ? currentLink(reloaded, target) : { kind: 'unavailable' }
}

// Заказ уже привязан к форме из соседней вкладки — отдаём её ссылку, если это форма
// выбранного способа; иначе покупатель нажмёт ещё раз.
function currentLink(current: Order, target: RetryProvider): RetryPaymentResult {
  if (isPaidOrderStatus(current.status)) return { kind: 'paid' }
  return current.paymentUrl &&
    current.paymentProvider === target &&
    (current.status === 'pending' || current.status === 'failed')
    ? { kind: 'url', paymentUrl: current.paymentUrl }
    : { kind: 'unavailable' }
}
