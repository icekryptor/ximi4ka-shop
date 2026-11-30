import { timingSafeEqual } from 'node:crypto'
import { Router } from 'express'
import type { PublicOrderShipment } from '@ximi4ka-shop/shared'
import type { PublicOrderSpin } from '@ximi4ka-shop/shared/types/roulette'
import { AppDataSource } from '../../config/dataSource.js'
import { CdekShipment } from '../../entities/CdekShipment.js'
import { Order } from '../../entities/Order.js'
import { OrderSpin } from '../../entities/OrderSpin.js'
import { cdekTrackingUrl } from '../../lib/cdek/trackingUrl.js'
import { sendMaterialFile } from '../../lib/materials/files.js'
import { findOrderMaterial, isUuid, listOrderMaterials } from '../../lib/materials/queries.js'
import { performSpin, toPublicSpin } from '../../lib/roulette/spins.js'
import { notFound } from '../errors.js'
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

// Спин рулетки заказа в публичном виде; null — у заказа нет спина.
export async function publicSpinFor(orderId: string): Promise<PublicOrderSpin | null> {
  const spin = await AppDataSource.getRepository(OrderSpin).findOneBy({ orderId })
  return spin ? toPublicSpin(spin) : null
}

// Public order-status lookup for the "спасибо за заказ" page. The payload is
// deliberately PII-free: order numbers travel in URLs, referrers and support
// chats, so knowing one must not expose the customer's name/phone/address.
// Трек СДЭК (по нему видны город и пункт выдачи) — только с секретом заказа
// `?t=`, который получает оформивший заказ: номера идут подряд и
// перебираются. Лимит — против перебора номеров; с запасом, потому что у
// мобильных операторов много покупателей за одним IP, а открытая страница
// заказа опрашивает статус 12 раз в минуту.
// Материалы (методички и т. п.) — тоже только с секретом заказа.
publicOrdersRouter.get(
  '/:number/status',
  rateLimit({ limit: 300, windowMs: 60_000 }),
  async (req, res, next) => {
    try {
      const repo = AppDataSource.getRepository(Order)
      const order = await repo.findOneBy({ orderNumber: req.params.number })
      if (!order) throw notFound('order_not_found', 'Заказ не найден')
      const withSecret = tokenMatches(req.query.t, order.publicToken)
      // Кнопка «Оплатить»: ссылка на форму Яндекса или CloudPayments — только с секретом
      // и пока заказ не оплачен. У CloudPayments после отказа карты ссылка рабочая.
      const payLink =
        withSecret &&
        order.status === 'pending' &&
        (order.paymentProvider === 'yandex_pay' || order.paymentProvider === 'cloudpayments')
          ? order.paymentUrl
          : null
      res.json({
        data: {
          orderNumber: order.orderNumber,
          status: order.status,
          totalRub: order.totalRub,
          // Not PII: the status page uses the provider to decide whether to
          // poll for a payment result (tbank) or render the manual-order copy.
          paymentProvider: order.paymentProvider,
          createdAt: order.createdAt,
          paidAt: order.paidAt,
          ...(withSecret ? { shipment: await shipmentFor(order.id) } : {}),
          ...(withSecret ? { materials: await listOrderMaterials(order.id) } : {}),
          ...(withSecret ? { spin: await publicSpinFor(order.id) } : {}),
          ...(payLink ? { paymentUrl: payLink } : {}),
        },
      })
    } catch (err) {
      next(err)
    }
  },
)

// Кнопка «Крутить»: только с секретом заказа. Любой отказ по заказу — один и
// тот же 404, как у скачивания материала. Повтор отдаёт сохранённый результат.
publicOrdersRouter.post(
  '/:number/spin',
  rateLimit({ limit: 30, windowMs: 60_000 }),
  async (req, res, next) => {
    try {
      const order = await AppDataSource.getRepository(Order).findOneBy({
        orderNumber: req.params.number,
      })
      if (!order || !tokenMatches(req.query.t, order.publicToken)) {
        throw notFound('order_not_found', 'Заказ не найден')
      }
      const spin = await performSpin(order.id, 'customer')
      if (!spin) throw notFound('spin_not_found', 'Рулетка для заказа недоступна')
      res.json({ data: spin })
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
