import { Router } from 'express'
import { z } from 'zod'
import { IsNull, In, Not } from 'typeorm'
import type { CdekShipmentDto, MetrikaConversionDto } from '@ximi4ka-shop/shared'
import { AppDataSource } from '../../config/dataSource.js'
import { Order } from '../../entities/Order.js'
import { OrderItem } from '../../entities/OrderItem.js'
import { OrderNotification } from '../../entities/OrderNotification.js'
import { CdekShipment } from '../../entities/CdekShipment.js'
import { OrderSpin } from '../../entities/OrderSpin.js'
import { MetrikaConversion } from '../../entities/MetrikaConversion.js'
import { OrdersListQuerySchema, OrderStatusPatchSchema } from './orders.schemas.js'
import { conflict, notFound } from '../errors.js'
import { writeOrderStatusEvent } from '../../lib/notifications/outbox.js'
import { requireAdminAuth, requireCsrfToken, requireRole } from '../middleware/requireAdminAuth.js'
import { cdekOrdersEnabled } from '../../lib/cdek/orders.js'
import { enqueueCdekShipment, isCdekDelivery } from '../../lib/cdek/queue.js'
import { cdekWorkerStatus } from '../../lib/cdek/worker.js'

export const adminOrdersRouter: Router = Router()

adminOrdersRouter.use(requireAdminAuth)
adminOrdersRouter.use(requireCsrfToken)
// Заказы: персональные данные покупателей, ручная отметка оплаты, повторы
// уведомлений и СДЭК — только admin.
adminOrdersRouter.use(requireRole('admin'))

async function orderNotifications(orderId: string) {
  const rows = await AppDataSource.getRepository(OrderNotification).find({
    where: { orderId },
    order: { createdAt: 'ASC', channel: 'ASC' },
  })
  return rows.map((n) => ({
    channel: n.channel,
    eventKey: n.eventKey,
    attempts: n.attempts,
    nextAttemptAt: n.nextAttemptAt.toISOString(),
    sentAt: n.sentAt?.toISOString() ?? null,
    failedAt: n.failedAt?.toISOString() ?? null,
    lastError: n.lastError,
  }))
}

function cdekShipmentDto(s: CdekShipment): CdekShipmentDto {
  return {
    state: s.state,
    cdekNumber: s.cdekNumber,
    attempts: s.attempts,
    nextAttemptAt: s.nextAttemptAt.toISOString(),
    lastError: s.lastError,
    updatedAt: s.updatedAt.toISOString(),
  }
}

async function cdekShipment(orderId: string): Promise<CdekShipmentDto | null> {
  const s = await AppDataSource.getRepository(CdekShipment).findOneBy({ orderId })
  return s ? cdekShipmentDto(s) : null
}

// Состояние отправки оплаты в Метрику; yclid наружу не дублируем (он в атрибуции).
async function metrikaConversion(orderId: string): Promise<MetrikaConversionDto | null> {
  const c = await AppDataSource.getRepository(MetrikaConversion).findOneBy({ orderId })
  if (!c) return null
  return {
    state: c.state,
    target: c.target,
    priceRub: c.priceRub,
    attempts: c.attempts,
    uploadId: c.uploadId,
    sentAt: c.sentAt?.toISOString() ?? null,
    lastError: c.lastError,
  }
}

// Сколько кэшбека реально начислено за заказ: сумма операции order_cashback или 0.
async function cashbackAccruedCoins(orderId: string): Promise<number> {
  const rows: { amount: number }[] = await AppDataSource.query(
    'SELECT amount FROM coin_transactions WHERE idempotency_key = $1',
    [`order_cashback:${orderId}`],
  )
  return rows[0]?.amount ?? 0
}

// List — newest first, optional status filter.
// Секрет ссылки покупателя (publicToken) админке не нужен — не отдаём.
function withoutSecret<T extends Order>(order: T): Omit<T, 'publicToken'> {
  const { publicToken: _secret, ...rest } = order
  return rest
}

// В списке адрес, браузер и источник заказа не нужны (они в карточке), а
// редактору, которому заказы не по роли, их показывать тем более незачем.
function toListItem(order: Order) {
  const {
    clientIp: _ip,
    clientUserAgent: _ua,
    attribution: _attribution,
    ...rest
  } = withoutSecret(order)
  return rest
}

adminOrdersRouter.get('/', async (req, res, next) => {
  try {
    const { limit, offset, status } = OrdersListQuerySchema.parse(req.query)
    const repo = AppDataSource.getRepository(Order)
    const [items, total] = await repo.findAndCount({
      where: status ? { status } : {},
      order: { createdAt: 'DESC' },
      skip: offset,
      take: limit,
    })
    res.json({ data: items.map(toListItem), pagination: { limit, offset, total } })
  } catch (err) {
    next(err)
  }
})

// Detail — items included (snapshots carry the composition even if the
// products were later edited or deleted).
adminOrdersRouter.get('/:id', async (req, res, next) => {
  try {
    const id = z.string().uuid().safeParse(req.params.id)
    if (!id.success) throw notFound('order_not_found', 'Заказ не найден')
    const repo = AppDataSource.getRepository(Order)
    const order = await repo.findOne({
      where: { id: id.data },
      relations: { items: true },
    })
    if (!order) throw notFound('order_not_found', 'Заказ не найден')
    const ordersEnabled = cdekOrdersEnabled()
    res.json({
      data: {
        ...withoutSecret(order),
        cashbackAccruedCoins: await cashbackAccruedCoins(order.id),
        notifications: await orderNotifications(order.id),
        cdekShipment: await cdekShipment(order.id),
        metrikaConversion: await metrikaConversion(order.id),
        cdekOrdersEnabled: ordersEnabled,
        // Флаг выключен — почему обработчик не запущен неважно, он и не
        // должен быть запущен. Флаг включён — если обработчик всё же не
        // поднялся (настройка сломана), админ должен это увидеть, а не
        // гадать по 0 попыток «в очереди» (F1).
        cdekWorkerProblem: ordersEnabled ? cdekWorkerStatus().problem : null,
      },
    })
  } catch (err) {
    next(err)
  }
})

// Ручная смена статуса: «Отметить оплаченным» / «Отменить» / «Отметить отправленным».
adminOrdersRouter.patch('/:id/status', async (req, res, next) => {
  try {
    const id = z.string().uuid().safeParse(req.params.id)
    if (!id.success) throw notFound('order_not_found', 'Заказ не найден')
    const { status, comment } = OrderStatusPatchSchema.parse(req.body)

    // Вся смена — под блокировкой строки (SELECT … FOR UPDATE): параллельный
    // /checkout/placed от Яндекса или вебхук Т-Кассы выполняются по очереди, и
    // проверки ниже идут по уже актуальному статусу, а не затирают оплату.
    // Без relations: Postgres не даёт FOR UPDATE на nullable-стороне outer join —
    // позиции читаем отдельно.
    const saved = await AppDataSource.transaction(async (em) => {
      const order = await em
        .getRepository(Order)
        .findOne({ where: { id: id.data }, lock: { mode: 'pessimistic_write' } })
      if (!order) throw notFound('order_not_found', 'Заказ не найден')

      if (order.status === status) {
        throw conflict('status_unchanged', 'Заказ уже находится в этом статусе')
      }
      // «Отправлен» ставится только оплаченному заказу. Оплаченный заказ — это
      // деньги: вернуть его в другое состояние можно только отправкой (возвраты —
      // отдельная будущая история). Отправленный заказ можно только отметить полученным.
      if (status === 'shipped' && order.status !== 'paid') {
        throw conflict('order_not_paid', 'Отправить можно только оплаченный заказ')
      }
      // Спин рулетки ещё не прокручен — приз не выбран, СДЭК и карточка заказа
      // придержаны: «Отправлен» сейчас сделал бы спин skipped, и карточку для
      // склада никто бы не поставил. Как и повтор СДЭК — ждём спина покупателя
      // или автоспина (обычно до 15 минут, при сбое — до часа, потом заказ уходит
      // без приза). Заказ уже заблокирован, так что спин не сменится
      // между проверкой и записью (performSpin берёт заказ первым, R2).
      if (status === 'shipped') {
        const spin = await em.findOneBy(OrderSpin, { orderId: order.id })
        if (spin?.status === 'pending') {
          throw conflict('spin_pending', 'Ждём спин рулетки — отправить заказ можно после него')
        }
      }
      if (status === 'delivered' && order.status !== 'shipped') {
        throw conflict('order_not_shipped', 'Получен можно поставить только отправленному заказу')
      }
      if (order.status === 'paid' && status !== 'shipped') {
        throw conflict('order_already_paid', 'Оплаченный заказ нельзя изменить вручную')
      }
      // Исключение: СДЭК сообщил о проблеме с вручением (не вручена, частично, не
      // дождались финала) — владелец решает вручную и может отменить заказ.
      const shippedCancelAllowed =
        status === 'cancelled' && order.status === 'shipped' && !!order.deliveryProblem
      if (order.status === 'shipped' && status !== 'delivered' && !shippedCancelAllowed) {
        throw conflict('order_already_shipped', 'Отправленный заказ нельзя изменить вручную')
      }
      // Полученный заказ можно только отменить (возврат); назад в оплачен/отправлен нельзя.
      if (order.status === 'delivered' && status !== 'cancelled') {
        throw conflict('order_already_delivered', 'Полученный заказ можно только отменить')
      }

      const now = new Date()
      const from = order.status
      order.status = status
      if (status === 'paid' && !order.paidAt) order.paidAt = now
      order.statusHistory = [
        ...(order.statusHistory ?? []),
        {
          from,
          to: status,
          at: now.toISOString(),
          by: 'admin' as const,
          ...(comment ? { comment } : {}),
        },
      ]
      await writeOrderStatusEvent(em, order, from)
      order.items = await em.getRepository(OrderItem).findBy({ orderId: order.id })
      return order
    })
    res.json({ data: withoutSecret(saved) })
  } catch (err) {
    next(err)
  }
})

// «Отправить ещё раз»: несданные записи возвращаются в очередь как новые.
adminOrdersRouter.post('/:id/notifications/retry', async (req, res, next) => {
  try {
    const id = z.string().uuid().safeParse(req.params.id)
    if (!id.success) throw notFound('order_not_found', 'Заказ не найден')
    const exists = await AppDataSource.getRepository(Order).exists({ where: { id: id.data } })
    if (!exists) throw notFound('order_not_found', 'Заказ не найден')
    await AppDataSource.getRepository(OrderNotification).update(
      { orderId: id.data, failedAt: Not(IsNull()) },
      { failedAt: null, attempts: 0, lastError: null, nextAttemptAt: new Date() },
    )
    res.json({ data: await orderNotifications(id.data) })
  } catch (err) {
    next(err)
  }
})

// «Создать в СДЭК ещё раз»: запись возвращается в очередь со свежим окном
// повторов, у оплаченного заказа без записи — создаётся. Созданный или ещё
// регистрирующийся заказ не трогаем — иначе дубль.
adminOrdersRouter.post('/:id/cdek/retry', async (req, res, next) => {
  try {
    const id = z.string().uuid().safeParse(req.params.id)
    if (!id.success) throw notFound('order_not_found', 'Заказ не найден')
    const order = await AppDataSource.getRepository(Order).findOneBy({ id: id.data })
    if (!order) throw notFound('order_not_found', 'Заказ не найден')
    if (!cdekOrdersEnabled()) {
      throw conflict('cdek_orders_disabled', 'Создание заказов в СДЭК выключено')
    }
    // Флаг включён, но обработчик не поднялся (сломанная настройка) — класть
    // записи в очередь некому, кнопка только создавала бы висящие записи (F1).
    if (!cdekWorkerStatus().running) {
      throw conflict(
        'cdek_worker_stopped',
        'Обработчик очереди СДЭК не запущен — проверьте настройки сервера',
      )
    }
    // Полученному заказу новая отправка не нужна — только оплаченный или отправленный.
    if (order.status !== 'paid' && order.status !== 'shipped') {
      throw conflict('order_not_paid', 'Заказ не оплачен')
    }
    if (!isCdekDelivery(order.deliveryMethod)) {
      throw conflict('not_cdek_delivery', 'Доставка не СДЭК')
    }
    // Спин рулетки ещё не прокручен — заказ в СДЭК придержан до спина: приз
    // должен попасть в посылку. Его поставит сам спин (releaseHeldOrder).
    const spin = await AppDataSource.getRepository(OrderSpin).findOneBy({ orderId: order.id })
    if (spin?.status === 'pending') {
      throw conflict('spin_pending', 'Ждём спин рулетки — заказ уйдёт в СДЭК после него')
    }
    const repo = AppDataSource.getRepository(CdekShipment)
    const existing = await repo.findOneBy({ orderId: order.id })
    // Без записи и уже отправлен — вручную заведённый в СДЭК заказ (принят до
    // включения автосоздания или до самого этапа 4): создавать не предлагаем,
    // это не «оплачен, но забыли поставить в очередь» (F4).
    if (!existing && order.status !== 'paid') {
      throw conflict(
        'cdek_not_queued',
        'Заказ отправлен до автосоздания — создайте в СДЭК вручную, если нужно',
      )
    }
    if (existing?.state === 'created') {
      throw conflict('cdek_already_created', 'Заказ уже создан в СДЭК')
    }
    if (existing?.state === 'registering') {
      throw conflict('cdek_registering', 'СДЭК ещё регистрирует заказ')
    }
    if (existing) {
      // Между чтением выше и этим UPDATE обработчик мог успеть перевести
      // запись в registering — условие в WHERE защищает от перезаписи его
      // прогресса тем же способом, что и он сам (F2). submittedAt сбрасываем:
      // повтор начинает регистрацию заново, старое время начала — не про
      // текущую попытку (F3); cdekUuid не трогаем — обработчик всегда сперва
      // ищет заказ по номеру, прежний uuid не мешает.
      const result = await repo.update(
        { id: existing.id, state: In(['queued', 'failed']) },
        {
          state: 'queued',
          attempts: 0,
          lastError: null,
          nextAttemptAt: new Date(),
          submittedAt: null,
        },
      )
      if (!result.affected) {
        throw conflict('cdek_registering', 'СДЭК ещё регистрирует заказ')
      }
    } else {
      await enqueueCdekShipment(AppDataSource.manager, order)
    }
    res.json({ data: cdekShipmentDto(await repo.findOneByOrFail({ orderId: order.id })) })
  } catch (err) {
    next(err)
  }
})
