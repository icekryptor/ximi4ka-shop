import 'reflect-metadata'
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest'
import request from 'supertest'
import { AppDataSource } from '../config/dataSource.js'
import { Order } from '../entities/Order.js'
import { OrderItem } from '../entities/OrderItem.js'
import { OrderNotification } from '../entities/OrderNotification.js'
import { CdekShipment } from '../entities/CdekShipment.js'
import { OrderSpin } from '../entities/OrderSpin.js'
import { createApp } from '../app.js'
import { setCdekWorkerStatusForTests } from '../lib/cdek/worker.js'
import { authHeaders, loginAsAdmin, type AdminAuth } from './testUtils.js'

let seq = 0
async function seedOrder(overrides: Partial<Order> = {}): Promise<Order> {
  seq += 1
  const repo = AppDataSource.getRepository(Order)
  return repo.save(
    repo.create({
      orderNumber: `XM-2026-7${String(seq).padStart(4, '0')}`,
      status: 'pending',
      customerName: 'Мария Смирнова',
      customerPhone: '+79005556677',
      customerEmail: 'maria@example.com',
      deliveryAddress: { address: 'Казань, ул. Баумана, 5', comment: null },
      deliveryMethod: 'cdek_courier',
      subtotalRub: 4000,
      shippingRub: 500,
      totalRub: 4500,
      paymentProvider: 'manual',
      statusHistory: [],
      ...overrides,
    }),
  )
}

async function seedItem(orderId: string): Promise<OrderItem> {
  const repo = AppDataSource.getRepository(OrderItem)
  return repo.save(
    repo.create({
      orderId,
      productId: '11111111-1111-4111-8111-111111111111',
      productSnapshot: { name: 'Набор «Кристаллы»', sku: 'XIM-042', priceRub: 2000 },
      quantity: 2,
      unitPriceRub: 2000,
    }),
  )
}

describe('Admin orders', () => {
  let app: ReturnType<typeof createApp>
  let auth: AdminAuth

  beforeAll(async () => {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize()
    app = createApp()
  })

  afterAll(async () => {
    if (AppDataSource.isInitialized) await AppDataSource.destroy()
  })

  beforeEach(async () => {
    await AppDataSource.query(
      'TRUNCATE orders, order_items, admin_sessions, admin_users RESTART IDENTITY CASCADE',
    )
    auth = await loginAsAdmin(app)
    // Обработчик очереди СДЭК запущен по умолчанию — большинство тестов ниже
    // проверяют поведение при включённом и рабочем автосоздании; тест на
    // «обработчик не запущен» (F1) переопределяет статус явно.
    setCdekWorkerStatusForTests({ running: true, problem: null })
  })

  afterEach(() => vi.unstubAllEnvs())

  it('lists orders newest-first with pagination', async () => {
    await seedOrder()
    await seedOrder({ status: 'paid', paidAt: new Date() })
    await seedOrder({ status: 'cancelled' })

    const res = await request(app).get('/api/admin/orders?limit=2&offset=0').set(authHeaders(auth))
    expect(res.status).toBe(200)
    expect(res.body.data).toHaveLength(2)
    expect(res.body.pagination).toMatchObject({ limit: 2, offset: 0, total: 3 })
    // Секрет ссылки покупателя админке не отдаём.
    expect(res.body.data[0]).not.toHaveProperty('publicToken')
  })

  it('список отдаёт deliveryProblem', async () => {
    const o = await seedOrder({
      status: 'shipped',
      paidAt: new Date(),
      deliveryProblem: 'cdek_not_delivered',
    })
    const res = await request(app).get('/api/admin/orders').set(authHeaders(auth))
    const row = res.body.data.find((x: { id: string }) => x.id === o.id)
    expect(row.deliveryProblem).toBe('cdek_not_delivered')
  })

  it('filters by status', async () => {
    await seedOrder()
    const paid = await seedOrder({ status: 'paid', paidAt: new Date() })

    const res = await request(app).get('/api/admin/orders?status=paid').set(authHeaders(auth))
    expect(res.status).toBe(200)
    expect(res.body.data).toHaveLength(1)
    expect(res.body.data[0].id).toBe(paid.id)
  })

  it('фильтрует отправленные заказы', async () => {
    await seedOrder({ status: 'paid', paidAt: new Date() })
    const shipped = await seedOrder({ status: 'shipped', paidAt: new Date() })

    const res = await request(app).get('/api/admin/orders?status=shipped').set(authHeaders(auth))
    expect(res.status).toBe(200)
    expect(res.body.data).toHaveLength(1)
    expect(res.body.data[0].id).toBe(shipped.id)
  })

  it('returns the detail with items', async () => {
    const order = await seedOrder()
    await seedItem(order.id)

    const res = await request(app).get(`/api/admin/orders/${order.id}`).set(authHeaders(auth))
    expect(res.status).toBe(200)
    expect(res.body.data.orderNumber).toBe(order.orderNumber)
    expect(res.body.data.items).toHaveLength(1)
    expect(res.body.data.items[0].productSnapshot.name).toBe('Набор «Кристаллы»')
    expect(res.body.data).not.toHaveProperty('publicToken')
    expect(res.body.data.discountRub).toBe(0)
  })

  it('404s for unknown and malformed ids', async () => {
    const missing = await request(app)
      .get('/api/admin/orders/11111111-1111-4111-8111-111111111111')
      .set(authHeaders(auth))
    expect(missing.status).toBe(404)

    const malformed = await request(app).get('/api/admin/orders/not-a-uuid').set(authHeaders(auth))
    expect(malformed.status).toBe(404)
  })

  it('marks a pending order paid with a comment in the history', async () => {
    const order = await seedOrder()
    const res = await request(app)
      .patch(`/api/admin/orders/${order.id}/status`)
      .set(authHeaders(auth))
      .send({ status: 'paid', comment: 'Оплата по счёту, платёжка №42' })
    expect(res.status).toBe(200)
    expect(res.body.data.status).toBe('paid')
    expect(res.body.data.paidAt).not.toBeNull()
    expect(res.body.data.statusHistory).toEqual([
      expect.objectContaining({
        from: 'pending',
        to: 'paid',
        by: 'admin',
        comment: 'Оплата по счёту, платёжка №42',
      }),
    ])
  })

  it('cancels a pending order', async () => {
    const order = await seedOrder()
    const res = await request(app)
      .patch(`/api/admin/orders/${order.id}/status`)
      .set(authHeaders(auth))
      .send({ status: 'cancelled' })
    expect(res.status).toBe(200)
    expect(res.body.data.status).toBe('cancelled')
    expect(res.body.data.paidAt).toBeNull()

    const events = await AppDataSource.getRepository(OrderNotification).find({
      where: { orderId: order.id },
    })
    expect(events.map((e) => e.eventKey)).toEqual(['status:cancelled'])
  })

  it('marks a failed order paid (manual override after offline payment)', async () => {
    const order = await seedOrder({ status: 'failed' })
    const res = await request(app)
      .patch(`/api/admin/orders/${order.id}/status`)
      .set(authHeaders(auth))
      .send({ status: 'paid' })
    expect(res.status).toBe(200)
    expect(res.body.data.status).toBe('paid')
  })

  it('409s on a no-op transition and on changing a paid order', async () => {
    const cancelled = await seedOrder({ status: 'cancelled' })
    const noop = await request(app)
      .patch(`/api/admin/orders/${cancelled.id}/status`)
      .set(authHeaders(auth))
      .send({ status: 'cancelled' })
    expect(noop.status).toBe(409)
    expect(noop.body.error.code).toBe('status_unchanged')

    const paid = await seedOrder({ status: 'paid', paidAt: new Date() })
    const res = await request(app)
      .patch(`/api/admin/orders/${paid.id}/status`)
      .set(authHeaders(auth))
      .send({ status: 'cancelled' })
    expect(res.status).toBe(409)
    expect(res.body.error.code).toBe('order_already_paid')
  })

  it('отмечает оплаченный заказ отправленным и ставит событие', async () => {
    const paid = await seedOrder({ status: 'paid', paidAt: new Date() })
    const res = await request(app)
      .patch(`/api/admin/orders/${paid.id}/status`)
      .set(authHeaders(auth))
      .send({ status: 'shipped', comment: 'сдали в ПВЗ' })
    expect(res.status).toBe(200)
    expect(res.body.data.status).toBe('shipped')
    const saved = await AppDataSource.getRepository(Order).findOneByOrFail({ id: paid.id })
    expect(saved.statusHistory.at(-1)).toMatchObject({
      from: 'paid',
      to: 'shipped',
      by: 'admin',
      comment: 'сдали в ПВЗ',
    })
    const events = await AppDataSource.getRepository(OrderNotification).find({
      where: { orderId: paid.id },
    })
    expect(events.map((e) => e.eventKey)).toEqual(['status:shipped'])
  })

  it('409, если отправить неоплаченный заказ', async () => {
    const pending = await seedOrder()
    const res = await request(app)
      .patch(`/api/admin/orders/${pending.id}/status`)
      .set(authHeaders(auth))
      .send({ status: 'shipped' })
    expect(res.status).toBe(409)
    expect(res.body.error.code).toBe('order_not_paid')
  })

  it('«Отправлен», пока спин рулетки pending — 409 spin_pending, статус и спин не меняются', async () => {
    const order = await seedOrder({ status: 'paid', paidAt: new Date() })
    await AppDataSource.getRepository(OrderSpin).save({ orderId: order.id, status: 'pending' })
    const res = await request(app)
      .patch(`/api/admin/orders/${order.id}/status`)
      .set(authHeaders(auth))
      .send({ status: 'shipped' })
    expect(res.status).toBe(409)
    expect(res.body.error.code).toBe('spin_pending')
    expect(
      (await AppDataSource.getRepository(Order).findOneByOrFail({ id: order.id })).status,
    ).toBe('paid')
    expect(
      await AppDataSource.getRepository(OrderSpin).findOneByOrFail({ orderId: order.id }),
    ).toMatchObject({ status: 'pending' })
  })

  it.each(['spun', 'skipped'] as const)(
    '«Отправлен» после спина (%s) — можно',
    async (spinStatus) => {
      const order = await seedOrder({ status: 'paid', paidAt: new Date() })
      await AppDataSource.getRepository(OrderSpin).save({ orderId: order.id, status: spinStatus })
      const res = await request(app)
        .patch(`/api/admin/orders/${order.id}/status`)
        .set(authHeaders(auth))
        .send({ status: 'shipped' })
      expect(res.status).toBe(200)
      expect(res.body.data.status).toBe('shipped')
    },
  )

  it('409 на изменение отправленного заказа', async () => {
    const shipped = await seedOrder({ status: 'shipped', paidAt: new Date() })
    const res = await request(app)
      .patch(`/api/admin/orders/${shipped.id}/status`)
      .set(authHeaders(auth))
      .send({ status: 'cancelled' })
    expect(res.status).toBe(409)
    expect(res.body.error.code).toBe('order_already_shipped')
  })

  describe('shipped → cancelled при проблеме доставки', () => {
    const cancel = (id: string) =>
      request(app)
        .patch(`/api/admin/orders/${id}/status`)
        .set(authHeaders(auth))
        .send({ status: 'cancelled' })

    it.each(['cdek_not_delivered', 'cdek_tracking_timeout', 'cdek_partial_delivery'])(
      'shipped с deliveryProblem=%s → cancelled: 200, событие status:cancelled',
      async (problem) => {
        const shipped = await seedOrder({
          status: 'shipped',
          paidAt: new Date(),
          deliveryProblem: problem,
        })
        const res = await cancel(shipped.id)
        expect(res.status).toBe(200)
        expect(res.body.data.status).toBe('cancelled')
        const events = await AppDataSource.getRepository(OrderNotification).find({
          where: { orderId: shipped.id },
        })
        expect(events.map((e) => e.eventKey)).toContain('status:cancelled')
      },
    )

    it('shipped без deliveryProblem → cancelled по-прежнему 409 order_already_shipped', async () => {
      const shipped = await seedOrder({ status: 'shipped', paidAt: new Date() })
      const res = await cancel(shipped.id)
      expect(res.status).toBe(409)
      expect(res.body.error.code).toBe('order_already_shipped')
    })

    it('shipped с проблемой → paid остаётся 409', async () => {
      const shipped = await seedOrder({
        status: 'shipped',
        paidAt: new Date(),
        deliveryProblem: 'cdek_not_delivered',
      })
      const res = await request(app)
        .patch(`/api/admin/orders/${shipped.id}/status`)
        .set(authHeaders(auth))
        .send({ status: 'paid' })
      expect(res.status).toBe(409)
    })
  })

  describe('статус «Получен»', () => {
    const patch = (id: string, status: string) =>
      request(app).patch(`/api/admin/orders/${id}/status`).set(authHeaders(auth)).send({ status })

    it('shipped → delivered: 200, deliveredAt заполнен, событие status:delivered', async () => {
      const shipped = await seedOrder({ status: 'shipped', paidAt: new Date() })
      const res = await patch(shipped.id, 'delivered')
      expect(res.status).toBe(200)
      expect(res.body.data.status).toBe('delivered')
      const saved = await AppDataSource.getRepository(Order).findOneByOrFail({ id: shipped.id })
      expect(saved.deliveredAt).toBeInstanceOf(Date)
      expect(saved.statusHistory.at(-1)).toMatchObject({
        from: 'shipped',
        to: 'delivered',
        by: 'admin',
      })
      const events = await AppDataSource.getRepository(OrderNotification).find({
        where: { orderId: shipped.id },
      })
      expect(events.map((e) => e.eventKey)).toEqual(['status:delivered'])
    })

    it('paid → delivered: 409, статус не меняется', async () => {
      const paid = await seedOrder({ status: 'paid', paidAt: new Date() })
      const res = await patch(paid.id, 'delivered')
      expect(res.status).toBe(409)
      const saved = await AppDataSource.getRepository(Order).findOneByOrFail({ id: paid.id })
      expect(saved.status).toBe('paid')
      expect(saved.deliveredAt).toBeNull()
    })

    it('pending → delivered: 409', async () => {
      const pending = await seedOrder()
      expect((await patch(pending.id, 'delivered')).status).toBe(409)
    })

    it.each(['shipped', 'paid'])('delivered → %s: 409', async (target) => {
      const delivered = await seedOrder({
        status: 'delivered',
        paidAt: new Date(),
        deliveredAt: new Date(),
      })
      expect((await patch(delivered.id, target)).status).toBe(409)
    })

    it('delivered → cancelled: 200', async () => {
      const delivered = await seedOrder({
        status: 'delivered',
        paidAt: new Date(),
        deliveredAt: new Date(),
      })
      const res = await patch(delivered.id, 'cancelled')
      expect(res.status).toBe(200)
      expect(res.body.data.status).toBe('cancelled')
    })

    it('фильтр списка принимает status=delivered', async () => {
      const delivered = await seedOrder({ status: 'delivered', paidAt: new Date() })
      const res = await request(app)
        .get('/api/admin/orders?status=delivered')
        .set(authHeaders(auth))
      expect(res.status).toBe(200)
      expect(res.body.data.map((o: { id: string }) => o.id)).toEqual([delivered.id])
    })
  })

  it('rejects invalid status values with 400', async () => {
    const order = await seedOrder()
    const res = await request(app)
      .patch(`/api/admin/orders/${order.id}/status`)
      .set(authHeaders(auth))
      .send({ status: 'failed' })
    expect(res.status).toBe(400)
  })

  it('карточка заказа отдаёт состояние уведомлений', async () => {
    const order = await seedOrder()
    const repo = AppDataSource.getRepository(OrderNotification)
    await repo.save([
      repo.create({
        orderId: order.id,
        channel: 'sheets',
        eventKey: 'created',
        sentAt: new Date(),
        attempts: 1,
      }),
      repo.create({
        orderId: order.id,
        channel: 'telegram',
        eventKey: 'created',
        failedAt: new Date(),
        attempts: 1,
        lastError: 'Telegram 403: Forbidden: bot was kicked from the group chat',
      }),
    ])
    const res = await request(app).get(`/api/admin/orders/${order.id}`).set(authHeaders(auth))
    expect(res.status).toBe(200)
    expect(res.body.data.notifications).toHaveLength(2)
    expect(res.body.data.notifications[1]).toMatchObject({
      channel: 'telegram',
      eventKey: 'created',
      attempts: 1,
      lastError: expect.stringContaining('kicked'),
    })
    expect(res.body.data.notifications[1].failedAt).not.toBeNull()
  })

  it('«Отправить ещё раз» возвращает несданные записи в очередь', async () => {
    const order = await seedOrder()
    const repo = AppDataSource.getRepository(OrderNotification)
    const sent = await repo.save(
      repo.create({
        orderId: order.id,
        channel: 'sheets',
        eventKey: 'created',
        sentAt: new Date(),
        attempts: 1,
      }),
    )
    const failed = await repo.save(
      repo.create({
        orderId: order.id,
        channel: 'telegram',
        eventKey: 'created',
        failedAt: new Date(),
        attempts: 3,
        lastError: 'x',
      }),
    )
    const res = await request(app)
      .post(`/api/admin/orders/${order.id}/notifications/retry`)
      .set(authHeaders(auth))
    expect(res.status).toBe(200)
    const retried = await repo.findOneByOrFail({ id: failed.id })
    expect(retried).toMatchObject({ failedAt: null, attempts: 0, lastError: null })
    expect(retried.nextAttemptAt.getTime()).toBeLessThanOrEqual(Date.now())
    expect((await repo.findOneByOrFail({ id: sent.id })).sentAt).not.toBeNull()
  })

  it('404 на повтор для неизвестного заказа', async () => {
    const res = await request(app)
      .post('/api/admin/orders/00000000-0000-4000-8000-000000000999/notifications/retry')
      .set(authHeaders(auth))
    expect(res.status).toBe(404)
  })

  it('rejects missing auth (401) and missing CSRF (403)', async () => {
    const order = await seedOrder()
    const unauth = await request(app).get('/api/admin/orders')
    expect(unauth.status).toBe(401)

    const noCsrf = await request(app)
      .patch(`/api/admin/orders/${order.id}/status`)
      .set('Cookie', `${auth.sessionCookie}; ${auth.csrfCookie}`)
      .send({ status: 'paid' })
    expect(noCsrf.status).toBe(403)
  })

  const cdekRepo = () => AppDataSource.getRepository(CdekShipment)
  const retryCdek = (id: string) =>
    request(app).post(`/api/admin/orders/${id}/cdek/retry`).set(authHeaders(auth))

  it('детали заказа — статус СДЭК и флаг автосоздания', async () => {
    vi.stubEnv('CDEK_ORDERS_ENABLED', '')
    setCdekWorkerStatusForTests({ running: false, problem: 'не важно при выключенном флаге' })
    const order = await seedOrder({ status: 'paid' })
    await cdekRepo().save(
      cdekRepo().create({ orderId: order.id, state: 'created', cdekNumber: '10325990882' }),
    )
    const res = await request(app).get(`/api/admin/orders/${order.id}`).set(authHeaders(auth))
    expect(res.status).toBe(200)
    expect(res.body.data.cdekOrdersEnabled).toBe(false)
    expect(res.body.data.cdekShipment).toMatchObject({
      state: 'created',
      cdekNumber: '10325990882',
      attempts: 0,
    })
    // Флаг выключен — причину поломки обработчика показывать незачем.
    expect(res.body.data.cdekWorkerProblem).toBeNull()
  })

  it('детали заказа — флаг включён, но обработчик не запущен: cdekWorkerProblem с причиной', async () => {
    vi.stubEnv('CDEK_ORDERS_ENABLED', 'true')
    setCdekWorkerStatusForTests({ running: false, problem: 'Не заданы CDEK_SENDER_NAME' })
    const order = await seedOrder({ status: 'paid' })
    const res = await request(app).get(`/api/admin/orders/${order.id}`).set(authHeaders(auth))
    expect(res.status).toBe(200)
    expect(res.body.data.cdekOrdersEnabled).toBe(true)
    expect(res.body.data.cdekWorkerProblem).toBe('Не заданы CDEK_SENDER_NAME')
  })

  it('детали заказа — флаг включён и обработчик запущен: cdekWorkerProblem — null', async () => {
    vi.stubEnv('CDEK_ORDERS_ENABLED', 'true')
    setCdekWorkerStatusForTests({ running: true, problem: null })
    const order = await seedOrder({ status: 'paid' })
    const res = await request(app).get(`/api/admin/orders/${order.id}`).set(authHeaders(auth))
    expect(res.body.data.cdekWorkerProblem).toBeNull()
  })

  it('без записи СДЭК — cdekShipment: null', async () => {
    const order = await seedOrder()
    const res = await request(app).get(`/api/admin/orders/${order.id}`).set(authHeaders(auth))
    expect(res.body.data.cdekShipment).toBeNull()
  })

  it('повтор СДЭК при выключенном флаге — 409', async () => {
    vi.stubEnv('CDEK_ORDERS_ENABLED', '')
    const order = await seedOrder({ status: 'paid' })
    const res = await retryCdek(order.id)
    expect(res.status).toBe(409)
    expect(res.body.error.code).toBe('cdek_orders_disabled')
  })

  it('повтор СДЭК: флаг включён, но обработчик не запущен — 409', async () => {
    vi.stubEnv('CDEK_ORDERS_ENABLED', 'true')
    setCdekWorkerStatusForTests({ running: false, problem: 'Не заданы CDEK_SENDER_NAME' })
    const order = await seedOrder({ status: 'paid' })
    const res = await retryCdek(order.id)
    expect(res.status).toBe(409)
    expect(res.body.error.code).toBe('cdek_worker_stopped')
    // Запись не создаётся — кнопка не должна плодить записи, которые некому
    // обработать.
    expect(await cdekRepo().countBy({ orderId: order.id })).toBe(0)
  })

  it('оплаченный заказ без записи — ставится в очередь', async () => {
    vi.stubEnv('CDEK_ORDERS_ENABLED', 'true')
    const order = await seedOrder({ status: 'paid' })
    const res = await retryCdek(order.id)
    expect(res.status).toBe(200)
    expect(res.body.data).toMatchObject({ state: 'queued', attempts: 0 })
    expect(await cdekRepo().countBy({ orderId: order.id })).toBe(1)
  })

  it('спин рулетки ещё не прокручен — 409 spin_pending, в очередь не ставится', async () => {
    vi.stubEnv('CDEK_ORDERS_ENABLED', 'true')
    const order = await seedOrder({ status: 'paid' })
    await AppDataSource.getRepository(OrderSpin).save({ orderId: order.id, status: 'pending' })

    const res = await retryCdek(order.id)

    expect(res.status).toBe(409)
    expect(res.body.error.code).toBe('spin_pending')
    expect(await cdekRepo().countBy({ orderId: order.id })).toBe(0)
  })

  it.each(['spun', 'skipped'] as const)(
    'спин рулетки %s — заказ ставится в очередь СДЭК',
    async (status) => {
      vi.stubEnv('CDEK_ORDERS_ENABLED', 'true')
      const order = await seedOrder({ status: 'paid' })
      await AppDataSource.getRepository(OrderSpin).save({ orderId: order.id, status })

      const res = await retryCdek(order.id)

      expect(res.status).toBe(200)
      expect(await cdekRepo().countBy({ orderId: order.id })).toBe(1)
    },
  )

  it('ошибка СДЭК — запись возвращается в очередь со свежим окном, submittedAt сброшен', async () => {
    vi.stubEnv('CDEK_ORDERS_ENABLED', 'true')
    const order = await seedOrder({ status: 'paid' })
    const failed = await cdekRepo().save(
      cdekRepo().create({
        orderId: order.id,
        state: 'failed',
        attempts: 8,
        lastError: 'x',
        // Место так и не подтверждено, но submittedAt мог остаться от
        // прежней (не дошедшей) попытки — повтор должен его сбросить (F3):
        // иначе таймаут регистрации (CDEK_REGISTER_TIMEOUT_MS) отсчитывался
        // бы от чужого времени.
        submittedAt: new Date('2026-09-24T10:00:00Z'),
      }),
    )
    const res = await retryCdek(order.id)
    expect(res.status).toBe(200)
    const row = await cdekRepo().findOneByOrFail({ id: failed.id })
    expect(row).toMatchObject({ state: 'queued', attempts: 0, lastError: null, submittedAt: null })
    expect(row.nextAttemptAt.getTime()).toBeLessThanOrEqual(Date.now())
  })

  it.each(['created', 'registering'] as const)(
    'запись в %s — 409, дубль не создаём',
    async (state) => {
      vi.stubEnv('CDEK_ORDERS_ENABLED', 'true')
      const order = await seedOrder({ status: 'paid' })
      await cdekRepo().save(cdekRepo().create({ orderId: order.id, state }))
      expect((await retryCdek(order.id)).status).toBe(409)
    },
  )

  it('гонка: запись стала registering между чтением и записью — не сбрасываем (F2)', async () => {
    vi.stubEnv('CDEK_ORDERS_ENABLED', 'true')
    const order = await seedOrder({ status: 'paid' })
    const row = await cdekRepo().save(
      cdekRepo().create({
        orderId: order.id,
        state: 'registering',
        cdekUuid: '1aa05817-5e99-4bae-99af-69b3b3c16233',
      }),
    )
    // В БД запись уже registering (воркер успел её забрать между тем, как
    // админ открыл карточку, и кликом «повторить») — маршрут должен увидеть
    // это не только на чтении для проверки, но и в самом UPDATE. Подменяем
    // то, что вернёт первое чтение, будто оно ещё застало queued — честная
    // симуляция гонки: реальный UPDATE ниже идёт в настоящую БД с настоящим
    // текущим состоянием, только его WHERE и должен защитить от перезаписи.
    // Спай — на самом экземпляре репозитория (он один на DataSource+сущность),
    // а не на прототипе Repository — иначе подменился бы и findOneBy у Order.
    const spy = vi
      .spyOn(cdekRepo(), 'findOneBy')
      .mockImplementationOnce(async () => ({ ...row, state: 'queued' }))
    const res = await retryCdek(order.id)
    spy.mockRestore()
    expect(res.status).toBe(409)
    expect(res.body.error.code).toBe('cdek_registering')
    const after = await cdekRepo().findOneByOrFail({ id: row.id })
    expect(after.state).toBe('registering')
    expect(after.cdekUuid).toBe('1aa05817-5e99-4bae-99af-69b3b3c16233')
  })

  it('неоплаченный заказ и доставка не СДЭК — 409', async () => {
    vi.stubEnv('CDEK_ORDERS_ENABLED', 'true')
    const pending = await seedOrder()
    const pickup = await seedOrder({ status: 'paid', deliveryMethod: 'pickup' })
    expect((await retryCdek(pending.id)).body.error.code).toBe('order_not_paid')
    expect((await retryCdek(pickup.id)).body.error.code).toBe('not_cdek_delivery')
  })

  it('отправленный заказ без записи СДЭК — 409 cdek_not_queued (заведён вручную, F4)', async () => {
    vi.stubEnv('CDEK_ORDERS_ENABLED', 'true')
    const shipped = await seedOrder({ status: 'shipped', paidAt: new Date() })
    const res = await retryCdek(shipped.id)
    expect(res.status).toBe(409)
    expect(res.body.error.code).toBe('cdek_not_queued')
    expect(await cdekRepo().countBy({ orderId: shipped.id })).toBe(0)
  })

  it('отправленный заказ с существующей записью — обычное правило «оплачен или отправлен» (F4)', async () => {
    vi.stubEnv('CDEK_ORDERS_ENABLED', 'true')
    const shipped = await seedOrder({ status: 'shipped', paidAt: new Date() })
    const failed = await cdekRepo().save(
      cdekRepo().create({ orderId: shipped.id, state: 'failed', attempts: 3, lastError: 'x' }),
    )
    const res = await retryCdek(shipped.id)
    expect(res.status).toBe(200)
    expect((await cdekRepo().findOneByOrFail({ id: failed.id })).state).toBe('queued')
  })

  it('полученный заказ — повтор СДЭК 409 order_not_paid, запись не меняется', async () => {
    vi.stubEnv('CDEK_ORDERS_ENABLED', 'true')
    const delivered = await seedOrder({ status: 'delivered', paidAt: new Date() })
    const failed = await cdekRepo().save(
      cdekRepo().create({ orderId: delivered.id, state: 'failed', attempts: 3, lastError: 'x' }),
    )
    const res = await retryCdek(delivered.id)
    expect(res.status).toBe(409)
    expect(res.body.error.code).toBe('order_not_paid')
    expect((await cdekRepo().findOneByOrFail({ id: failed.id })).state).toBe('failed')
  })

  it('повтор СДЭК: 404 для неизвестного заказа, 403 без CSRF', async () => {
    const unknown = await retryCdek('00000000-0000-4000-8000-000000000999')
    expect(unknown.status).toBe(404)
    const order = await seedOrder({ status: 'paid' })
    const noCsrf = await request(app)
      .post(`/api/admin/orders/${order.id}/cdek/retry`)
      .set('Cookie', `${auth.sessionCookie}; ${auth.csrfCookie}`)
    expect(noCsrf.status).toBe(403)
  })

  // F6: тот же путь, которым проходит вебхук Т-Кассы и сверка — ручная
  // отметка «оплачен» в админке (PATCH /:id/status) идёт через
  // saveOrderWithStatusEvent, который ставит заказ в очередь СДЭК той же
  // транзакцией (lib/notifications/outbox.ts). Это единственный
  // маршрутный тест на постановку в очередь — остальное покрыто юнит-тестами
  // enqueueCdekShipment/processDueShipments.
  it('админ отмечает заказ оплаченным — заказ становится в очередь СДЭК (маршрут статуса)', async () => {
    vi.stubEnv('CDEK_ORDERS_ENABLED', 'true')
    vi.stubEnv('CDEK_SHIPMENT_POINT', 'MOS4')
    vi.stubEnv('CDEK_SENDER_COMPANY', 'ИП Тестова')
    vi.stubEnv('CDEK_SENDER_NAME', 'Тестова Анна')
    vi.stubEnv('CDEK_SENDER_PHONE', '+79990000000')
    const order = await seedOrder() // pending, deliveryMethod: cdek_courier
    const res = await request(app)
      .patch(`/api/admin/orders/${order.id}/status`)
      .set(authHeaders(auth))
      .send({ status: 'paid' })
    expect(res.status).toBe(200)
    expect(await cdekRepo().countBy({ orderId: order.id })).toBe(1)
    expect((await cdekRepo().findOneByOrFail({ orderId: order.id })).state).toBe('queued')
  })
})
