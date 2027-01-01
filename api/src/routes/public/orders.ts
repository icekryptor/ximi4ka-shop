import { timingSafeEqual } from 'node:crypto'
import { Router } from 'express'
import type { PublicOrderShipment } from '@ximi4ka-shop/shared'
import type { RetryPaymentMethod } from '@ximi4ka-shop/shared/types/order'
import { OrderItem } from '../../entities/OrderItem.js'
import { AppDataSource } from '../../config/dataSource.js'
import { CdekShipment } from '../../entities/CdekShipment.js'
import { Order } from '../../entities/Order.js'
import { cdekTrackingUrl } from '../../lib/cdek/trackingUrl.js'
import { sendMaterialFile } from '../../lib/materials/files.js'
import { findOrderMaterial, isUuid, listOrderMaterials } from '../../lib/materials/queries.js'
import {
  isRetryProvider,
  liveGateways,
  retryPayment,
  type RetryProvider,
} from '../../lib/payments/retry.js'
import { isYandexPayAvailable } from '../../lib/payments/yandexPay/config.js'
import { ApiError, badRequest, conflict, notFound } from '../errors.js'
import { rateLimit } from '../middleware/rateLimit.js'

export const publicOrdersRouter: Router = Router()

// Сравниваем байты, а не символы: многобайтная строка той же длины в
// символах иначе уронила бы timingSafeEqual (разная длина буферов) → 500.
function tokenMatches(given: unknown, expected: string): boolean {
  if (typeof given !== 'string') return false
  const a = Buffer.from(given)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

export { cdekTrackingUrl }

const RETRY_METHOD_PROVIDER: Record<RetryPaymentMethod, RetryProvider> = {
  tbank: 'tbank',
  yandex_split: 'yandex_pay',
}

// Способы, которыми неоплаченный заказ можно оплатить со страницы заказа. Т-Касса — всегда;
// Сплит — по тем же правилам, что в чекауте: Яндекс Пэй включён, доставка не в ЕАЭС.
// CloudPayments (карты банков ЕАЭС, с надбавкой к сумме) сюда не входит: его заказ
// живёт по своей ссылке.
async function paymentOptionsFor(order: Order): Promise<RetryPaymentMethod[]> {
  if (!isRetryProvider(order.paymentProvider)) return []
  if (order.status !== 'pending' && order.status !== 'failed') return []
  const options: RetryPaymentMethod[] = ['tbank']
  if (order.deliveryMethod !== 'cdek_manual_cis' && (await isYandexPayAvailable())) {
    options.push('yandex_split')
  }
  return options
}

// Предзаказ: дата отправки из снимка строк — та, с которой согласился покупатель.
async function preorderShipOnFor(orderId: string): Promise<string | undefined> {
  const items = await AppDataSource.getRepository(OrderItem).findBy({ orderId })
  return items.find((i) => i.productSnapshot.preorderShipOn)?.productSnapshot.preorderShipOn
}

async function shipmentFor(orderId: string): Promise<PublicOrderShipment | null> {
  const s = await AppDataSource.getRepository(CdekShipment).findOneBy({ orderId })
  if (!s) return null
  if (s.state === 'created' && s.cdekNumber) {
    return {
      state: 'created',
      trackingNumber: s.cdekNumber,
      trackingUrl: cdekTrackingUrl(s.cdekNumber),
    }
  }
  return {
    state: s.state === 'failed' ? 'failed' : 'pending',
    trackingNumber: null,
    trackingUrl: null,
  }
}

// Публичный статус заказа для страницы «спасибо за заказ» и формы «Отследить заказ».
// Персональных данных (имя, телефон, адрес) нет никогда: номера заказов гуляют по
// адресам, реферерам и чатам поддержки. Номера к тому же идут подряд и
// перебираются, поэтому без секрета заказа `?t=` (его получает оформивший заказ)
// ответ — только номер и статус. Сумма, способ оплаты, даты, трек СДЭК (по нему
// видны город и пункт выдачи) и материалы — только с верным секретом; неверный
// секрет — как без него. Лимит — против перебора номеров; с запасом, потому что у
// мобильных операторов много покупателей за одним IP, а открытая страница заказа
// опрашивает статус 12 раз в минуту.
publicOrdersRouter.get(
  '/:number/status',
  rateLimit({ limit: 300, windowMs: 60_000 }),
  async (req, res, next) => {
    try {
      const repo = AppDataSource.getRepository(Order)
      const order = await repo.findOneBy({ orderNumber: req.params.number })
      if (!order) throw notFound('order_not_found', 'Заказ не найден')
      if (!tokenMatches(req.query.t, order.publicToken)) {
        res.json({ data: { orderNumber: order.orderNumber, status: order.status } })
        return
      }
      // Кнопка «Оплатить» со ссылкой — только у CloudPayments и пока заказ не оплачен: после
      // отказа карты его ссылка рабочая. Т-Касса и Яндекс Пэй платятся через POST /pay — там
      // же выбор способа (paymentOptions).
      const payLink =
        order.status === 'pending' && order.paymentProvider === 'cloudpayments'
          ? order.paymentUrl
          : null
      const preorderShipOn = await preorderShipOnFor(order.id)
      const retryable = isRetryProvider(order.paymentProvider)
      res.json({
        data: {
          orderNumber: order.orderNumber,
          status: order.status,
          totalRub: order.totalRub,
          // По способу оплаты страница решает, ждать ли результат платежа (опрос) или
          // показать текст ручного заказа «менеджер свяжется».
          paymentProvider: order.paymentProvider,
          createdAt: order.createdAt,
          paidAt: order.paidAt,
          ...(preorderShipOn ? { preorderShipOn } : {}),
          shipment: await shipmentFor(order.id),
          materials: await listOrderMaterials(order.id),
          ...(payLink ? { paymentUrl: payLink } : {}),
          ...(retryable
            ? {
                paymentStarted: order.paymentIntentId !== null,
                paymentOptions: await paymentOptionsFor(order),
              }
            : {}),
        },
      })
    } catch (err) {
      next(err)
    }
  },
)

// Повторная оплата со страницы заказа: покупатель отменил оплату, карту отклонили, Сплит не
// одобрили или он хочет платить иначе. Тело — { t, method? }: method — 'tbank' или
// 'yandex_split' (из paymentOptions статуса), без него — тем же способом. Отдаёт ссылку на
// форму — живую прошлую или новую (lib/payments/retry.ts). Без верного секрета — 404, как у
// статуса. Каждый вызов ходит к провайдеру, поэтому лимит строже, чем у опроса статуса.
publicOrdersRouter.post(
  '/:number/pay',
  rateLimit({ limit: 20, windowMs: 10 * 60_000 }),
  async (req, res, next) => {
    try {
      const body = (req.body ?? {}) as { t?: unknown; method?: unknown }
      const order = await AppDataSource.getRepository(Order).findOneBy({
        orderNumber: req.params.number,
      })
      if (!order || !tokenMatches(body.t, order.publicToken)) {
        throw notFound('order_not_found', 'Заказ не найден')
      }
      if (
        body.method !== undefined &&
        !(typeof body.method === 'string' && Object.hasOwn(RETRY_METHOD_PROVIDER, body.method))
      ) {
        throw badRequest('invalid_payment_method', 'Неизвестный способ оплаты')
      }
      const method =
        (body.method as RetryPaymentMethod | undefined) ??
        (order.paymentProvider === 'yandex_pay' ? 'yandex_split' : 'tbank')
      // Способ должен быть среди доступных этому заказу; пустой список — заказ оплачен или
      // онлайн не оплачивается, это скажет retryPayment.
      const options = await paymentOptionsFor(order)
      if (options.length > 0 && !options.includes(method)) {
        throw conflict('payment_method_unavailable', 'Этот способ оплаты сейчас недоступен')
      }
      const result = await retryPayment(order.id, RETRY_METHOD_PROVIDER[method], liveGateways())
      switch (result.kind) {
        case 'url':
          res.json({ data: { paymentUrl: result.paymentUrl } })
          return
        case 'paid':
          throw conflict('already_paid', 'Заказ уже оплачен')
        case 'not_allowed':
          throw conflict('payment_not_allowed', 'Этот заказ нельзя оплатить онлайн')
        case 'in_progress':
          throw conflict(
            'payment_in_progress',
            'Оплата уже идёт. Дождитесь её результата — страница обновится сама',
          )
        case 'unavailable':
          throw new ApiError(
            503,
            'payment_unavailable',
            'Не удалось открыть оплату. Попробуйте через минуту или напишите нам',
          )
      }
    } catch (err) {
      next(err)
    }
  },
)

// Скачивание материала со страницы заказа: только с секретом заказа и только
// материал, выданный этому заказу. Любой отказ — 404, чтобы по ответу нельзя
// было отличить «нет заказа» от «неверный токен».
publicOrdersRouter.get(
  '/:number/materials/:materialId/download',
  rateLimit({ limit: 60, windowMs: 60_000 }),
  async (req, res, next) => {
    try {
      const order = await AppDataSource.getRepository(Order).findOneBy({
        orderNumber: req.params.number,
      })
      if (!order || !tokenMatches(req.query.t, order.publicToken)) {
        throw notFound('order_not_found', 'Заказ не найден')
      }
      const { materialId } = req.params
      const material = isUuid(materialId) ? await findOrderMaterial(order.id, materialId) : null
      if (!material || material.kind !== 'file') {
        throw notFound('material_not_found', 'Материал не найден')
      }
      if (!(await sendMaterialFile(res, material))) {
        throw notFound('material_file_missing', 'Файл временно недоступен')
      }
    } catch (err) {
      next(err)
    }
  },
)
