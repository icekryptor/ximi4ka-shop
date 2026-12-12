import 'reflect-metadata'
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest'
import request from 'supertest'
import { AppDataSource } from '../config/dataSource.js'
import { Order } from '../entities/Order.js'
import { CdekShipment } from '../entities/CdekShipment.js'
import { OrderNotification } from '../entities/OrderNotification.js'
import { createApp } from '../app.js'
import { generateToken } from '../lib/payments/token.js'

const TERMINAL_KEY = 'WebhookTestTerminal'
const PASSWORD = 'webhook-test-password'

async function seedOrder(overrides: Partial<Order> = {}): Promise<Order> {
  const repo = AppDataSource.getRepository(Order)
  return repo.save(
    repo.create({
      orderNumber: `XM-2026-9${Math.floor(Math.random() * 9000 + 1000)}`,
      status: 'pending',
      customerName: 'Тест Тестов',
      customerPhone: '+79001112233',
      customerEmail: 'test@example.com',
      deliveryAddress: { address: 'Москва', comment: null },
      deliveryMethod: 'cdek_pvz',
      subtotalRub: 2000,
      shippingRub: 350,
      totalRub: 2350,
      paymentProvider: 'tbank',
      paymentIntentId: '555001',
      statusHistory: [],
      ...overrides,
    }),
  )
}

function notification(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const body: Record<string, unknown> = {
    TerminalKey: TERMINAL_KEY,
    OrderId: 'XM-2026-99999',
    Success: true,
    Status: 'CONFIRMED',
    PaymentId: 555001,
    ErrorCode: '0',
    Amount: 235000,
    ...overrides,
  }
  body.Token = generateToken(body, PASSWORD)
  return body
}

describe('POST /api/webhooks/tbank', () => {
  let app: ReturnType<typeof createApp>

  beforeAll(async () => {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize()
    app = createApp()
  })

  afterAll(async () => {
    if (AppDataSource.isInitialized) await AppDataSource.destroy()
  })

  beforeEach(async () => {
    await AppDataSource.query('TRUNCATE orders, order_items RESTART IDENTITY CASCADE')
    vi.stubEnv('TBANK_TERMINAL_KEY', TERMINAL_KEY)
    vi.stubEnv('TBANK_PASSWORD', PASSWORD)
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('marks a pending order paid on CONFIRMED and answers OK', async () => {
    const order = await seedOrder()
    const res = await request(app)
      .post('/api/webhooks/tbank')
      .send(notification({ OrderId: order.orderNumber }))

    expect(res.status).toBe(200)
    expect(res.text).toBe('OK')

    const updated = await AppDataSource.getRepository(Order).findOneByOrFail({ id: order.id })
    expect(updated.status).toBe('paid')
    expect(updated.paidAt).not.toBeNull()
    expect(updated.statusHistory).toHaveLength(1)
    expect(updated.statusHistory[0]).toMatchObject({ from: 'pending', to: 'paid', by: 'tbank' })

    const events = await AppDataSource.getRepository(OrderNotification).find({
      where: { orderId: order.id },
      order: { channel: 'ASC' },
    })
    // Оплата — в таблицу и в рабочий чат.
    expect(events.map((e) => [e.channel, e.eventKey])).toEqual([
      ['sheets', 'status:paid'],
      ['telegram', 'status:paid'],
    ])
  })

  it('is idempotent: a repeated notification does not duplicate history', async () => {
    const order = await seedOrder()
    const body = notification({ OrderId: order.orderNumber })
    await request(app).post('/api/webhooks/tbank').send(body).expect(200)
    const res = await request(app).post('/api/webhooks/tbank').send(body)
    expect(res.status).toBe(200)
    expect(res.text).toBe('OK')
    const updated = await AppDataSource.getRepository(Order).findOneByOrFail({ id: order.id })
    expect(updated.statusHistory).toHaveLength(1)
  })

  it('marks a pending order failed on REJECTED', async () => {
    const order = await seedOrder()
    await request(app)
      .post('/api/webhooks/tbank')
      .send(notification({ OrderId: order.orderNumber, Status: 'REJECTED', Success: false }))
      .expect(200)
    const updated = await AppDataSource.getRepository(Order).findOneByOrFail({ id: order.id })
    expect(updated.status).toBe('failed')
    expect(updated.paidAt).toBeNull()
  })

  it('never downgrades a paid order', async () => {
    const paidAt = new Date('2026-07-01T10:00:00Z')
    const order = await seedOrder({ status: 'paid', paidAt })
    await request(app)
      .post('/api/webhooks/tbank')
      .send(notification({ OrderId: order.orderNumber, Status: 'REJECTED', Success: false }))
      .expect(200)
    const updated = await AppDataSource.getRepository(Order).findOneByOrFail({ id: order.id })
    expect(updated.status).toBe('paid')
    expect(updated.statusHistory).toHaveLength(0)
  })

  it('a late CONFIRMED retry does not revert a shipped order', async () => {
    const paidAt = new Date('2026-07-01T10:00:00Z')
    const history = [
      { from: 'pending', to: 'paid', at: '2026-07-01T10:00:00.000Z', by: 'tbank' },
      { from: 'paid', to: 'shipped', at: '2026-07-02T10:00:00.000Z', by: 'admin' },
    ]
    const order = await seedOrder({
      status: 'shipped',
      paidAt,
      statusHistory: history as Order['statusHistory'],
    })
    const res = await request(app)
      .post('/api/webhooks/tbank')
      .send(notification({ OrderId: order.orderNumber }))
    expect(res.status).toBe(200)
    expect(res.text).toBe('OK')
    const updated = await AppDataSource.getRepository(Order).findOneByOrFail({ id: order.id })
    expect(updated.status).toBe('shipped')
    expect(updated.statusHistory).toEqual(history)
    const events = await AppDataSource.getRepository(OrderNotification).count({
      where: { orderId: order.id },
    })
    expect(events).toBe(0)
  })

  it('ignores intermediate statuses (FORM_SHOWED) but still answers OK', async () => {
    const order = await seedOrder()
    const res = await request(app)
      .post('/api/webhooks/tbank')
      .send(notification({ OrderId: order.orderNumber, Status: 'FORM_SHOWED' }))
    expect(res.status).toBe(200)
    expect(res.text).toBe('OK')
    const updated = await AppDataSource.getRepository(Order).findOneByOrFail({ id: order.id })
    expect(updated.status).toBe('pending')
  })

  it('matches by order number and backfills payment_intent_id', async () => {
    const order = await seedOrder({ paymentIntentId: null })
    await request(app)
      .post('/api/webhooks/tbank')
      .send(notification({ OrderId: order.orderNumber, PaymentId: 777888 }))
      .expect(200)
    const updated = await AppDataSource.getRepository(Order).findOneByOrFail({ id: order.id })
    expect(updated.paymentIntentId).toBe('777888')
    expect(updated.status).toBe('paid')
  })

  // Повторная оплата: к заказу привязан новый платёж, а банк досылает отказ по старому.
  it('поздний отказ по старому платежу не валит заказ с новой попыткой оплаты', async () => {
    const order = await seedOrder({ paymentIntentId: '555002' })
    await request(app)
      .post('/api/webhooks/tbank')
      .send(notification({ OrderId: order.orderNumber, PaymentId: 555001, Status: 'CANCELED' }))
      .expect(200)
    const updated = await AppDataSource.getRepository(Order).findOneByOrFail({ id: order.id })
    expect(updated.status).toBe('pending')
    expect(updated.paymentIntentId).toBe('555002')
  })

  it('деньги по старому платежу всё же пришли — заказ paid, привязка на этот платёж', async () => {
    const order = await seedOrder({ status: 'failed', paymentIntentId: '555002' })
    await request(app)
      .post('/api/webhooks/tbank')
      .send(notification({ OrderId: order.orderNumber, PaymentId: 555001 }))
      .expect(200)
    const updated = await AppDataSource.getRepository(Order).findOneByOrFail({ id: order.id })
    expect(updated.status).toBe('paid')
    expect(updated.paymentIntentId).toBe('555001')
  })

  it('второе списание по уже оплаченному заказу: привязку не меняем, пишем в лог', async () => {
    const paidAt = new Date('2026-07-01T10:00:00Z')
    const order = await seedOrder({ status: 'paid', paidAt, paymentIntentId: '555002' })
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    await request(app)
      .post('/api/webhooks/tbank')
      .send(notification({ OrderId: order.orderNumber, PaymentId: 555001 }))
      .expect(200)
    const updated = await AppDataSource.getRepository(Order).findOneByOrFail({ id: order.id })
    expect(updated.paymentIntentId).toBe('555002')
    expect(updated.statusHistory).toEqual([])
    expect(log.mock.calls.flat().join(' ')).toMatch(/ПОВТОРНОЕ списание/)
    // Сигнал менеджеру в рабочий чат — вернуть лишний платёж.
    const alerts = await AppDataSource.getRepository(OrderNotification).findBy({
      orderId: order.id,
      eventKey: 'payment:duplicate',
    })
    expect(alerts.map((a) => a.channel)).toEqual(['telegram'])
    log.mockRestore()
  })

  it('покупатель ушёл на Сплит: отказ старой формы банка заказ не трогает', async () => {
    const order = await seedOrder({
      paymentProvider: 'yandex_pay',
      paymentIntentId: 'XM-SPLIT-rx',
    })
    await request(app)
      .post('/api/webhooks/tbank')
      .send(notification({ OrderId: order.orderNumber, PaymentId: 555001, Status: 'CANCELED' }))
      .expect(200)
    const updated = await AppDataSource.getRepository(Order).findOneByOrFail({ id: order.id })
    expect(updated.status).toBe('pending')
    expect(updated.paymentProvider).toBe('yandex_pay')
    expect(updated.paymentIntentId).toBe('XM-SPLIT-rx')
  })

  it('покупатель ушёл на Сплит, но оплатил старую форму банка — заказ paid и снова на Т-Кассе', async () => {
    const order = await seedOrder({
      paymentProvider: 'yandex_pay',
      paymentIntentId: 'XM-SPLIT-rx',
    })
    await request(app)
      .post('/api/webhooks/tbank')
      .send(notification({ OrderId: order.orderNumber, PaymentId: 555001 }))
      .expect(200)
    const updated = await AppDataSource.getRepository(Order).findOneByOrFail({ id: order.id })
    expect(updated.status).toBe('paid')
    expect(updated.paymentProvider).toBe('tbank')
    expect(updated.paymentIntentId).toBe('555001')
  })

  it('OrderId повторной попытки (с суффиксом -r…) находит заказ', async () => {
    const order = await seedOrder({ status: 'failed', paymentIntentId: null })
    await request(app)
      .post('/api/webhooks/tbank')
      .send(notification({ OrderId: `${order.orderNumber}-rmabc12`, PaymentId: 555003 }))
      .expect(200)
    const updated = await AppDataSource.getRepository(Order).findOneByOrFail({ id: order.id })
    expect(updated.status).toBe('paid')
    expect(updated.paymentIntentId).toBe('555003')
  })

  it('rejects a notification with a broken signature (403)', async () => {
    const order = await seedOrder()
    const body = notification({ OrderId: order.orderNumber })
    body.Amount = 1 // tamper after signing
    const res = await request(app).post('/api/webhooks/tbank').send(body)
    expect(res.status).toBe(403)
    const updated = await AppDataSource.getRepository(Order).findOneByOrFail({ id: order.id })
    expect(updated.status).toBe('pending')
  })

  it('answers OK for a valid notification about an unknown order', async () => {
    const res = await request(app)
      .post('/api/webhooks/tbank')
      .send(notification({ OrderId: 'XM-2026-00404', PaymentId: 999999 }))
    expect(res.status).toBe(200)
    expect(res.text).toBe('OK')
  })
})

describe('GET /api/public/orders/:number/status', () => {
  let app: ReturnType<typeof createApp>

  beforeAll(async () => {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize()
    app = createApp()
  })

  afterAll(async () => {
    if (AppDataSource.isInitialized) await AppDataSource.destroy()
  })

  beforeEach(async () => {
    await AppDataSource.query(
      'TRUNCATE orders, order_items, cdek_shipments RESTART IDENTITY CASCADE',
    )
  })

  it('without the order secret returns only the number and status', async () => {
    const order = await seedOrder({ status: 'paid', paidAt: new Date() })
    const res = await request(app).get(`/api/public/orders/${order.orderNumber}/status`)
    expect(res.status).toBe(200)
    // Номера заказов идут подряд и перебираются: без секрета ни суммы, ни способа
    // оплаты, ни дат — иначе по соседним номерам видны чужие суммы и объём заказов.
    expect(res.body.data).toEqual({ orderNumber: order.orderNumber, status: 'paid' })
  })

  it('with a wrong secret answers exactly as without one', async () => {
    const order = await seedOrder({ status: 'paid', paidAt: new Date() })
    const url = `/api/public/orders/${order.orderNumber}/status`
    const anon = await request(app).get(url)
    for (const t of ['x'.repeat(order.publicToken.length), 'short', '']) {
      const res = await request(app).get(url).query({ t })
      expect(res.status).toBe(200)
      expect(res.body.data).toEqual(anon.body.data)
    }
  })

  it('with the order secret returns the amount, provider and dates, still without PII', async () => {
    const paidAt = new Date('2026-12-01T10:00:00Z')
    const order = await seedOrder({ status: 'paid', paidAt })
    const res = await request(app)
      .get(`/api/public/orders/${order.orderNumber}/status`)
      .query({ t: order.publicToken })
    expect(res.status).toBe(200)
    expect(res.body.data).toMatchObject({
      orderNumber: order.orderNumber,
      status: 'paid',
      totalRub: 2350,
      paymentProvider: 'tbank',
      paidAt: paidAt.toISOString(),
    })
    expect(res.body.data.createdAt).toBeTruthy()
    // PII must never leak through the public endpoint, even with the secret.
    expect(Object.keys(res.body.data).sort()).toEqual([
      'createdAt',
      'materials',
      'orderNumber',
      'paidAt',
      'paymentOptions',
      'paymentProvider',
      'paymentStarted',
      'shipment',
      'status',
      'totalRub',
    ])
  })

  it('adds the CDEK tracking only with the order secret token', async () => {
    const order = await seedOrder({ status: 'paid', paidAt: new Date() })
    await AppDataSource.getRepository(CdekShipment).save({
      orderId: order.id,
      state: 'created',
      cdekNumber: '1234567890',
    })
    const url = `/api/public/orders/${order.orderNumber}/status`

    const anon = await request(app).get(url)
    expect(anon.body.data).not.toHaveProperty('shipment')
    const wrong = await request(app).get(`${url}?t=${'x'.repeat(order.publicToken.length)}`)
    expect(wrong.body.data).not.toHaveProperty('shipment')

    const res = await request(app).get(`${url}?t=${order.publicToken}`)
    expect(res.status).toBe(200)
    expect(res.body.data.shipment).toEqual({
      state: 'created',
      trackingNumber: '1234567890',
      trackingUrl: 'https://www.cdek.ru/ru/tracking?order_id=1234567890',
    })
  })

  it('rejects a multi-byte token of the same character length without a 500', async () => {
    const order = await seedOrder({ status: 'paid', paidAt: new Date() })
    const res = await request(app).get(
      `/api/public/orders/${order.orderNumber}/status?t=${encodeURIComponent('é'.repeat(order.publicToken.length))}`,
    )
    expect(res.status).toBe(200)
    expect(res.body.data).not.toHaveProperty('shipment')
  })

  it('reports a queued or registering shipment as pending, and null without one', async () => {
    const order = await seedOrder({ status: 'paid', paidAt: new Date() })
    const url = `/api/public/orders/${order.orderNumber}/status?t=${order.publicToken}`
    expect((await request(app).get(url)).body.data.shipment).toBeNull()

    await AppDataSource.getRepository(CdekShipment).save({
      orderId: order.id,
      state: 'registering',
    })
    expect((await request(app).get(url)).body.data.shipment).toEqual({
      state: 'pending',
      trackingNumber: null,
      trackingUrl: null,
    })
  })

  it('gives every order its own unguessable public token', async () => {
    const a = await seedOrder()
    const b = await seedOrder()
    expect(a.publicToken).toMatch(/^[0-9a-f]{32}$/)
    expect(a.publicToken).not.toBe(b.publicToken)
  })

  it('returns 404 for an unknown order number', async () => {
    const res = await request(app).get('/api/public/orders/XM-2026-00404/status')
    expect(res.status).toBe(404)
    expect(res.body.error.code).toBe('order_not_found')
  })
})
