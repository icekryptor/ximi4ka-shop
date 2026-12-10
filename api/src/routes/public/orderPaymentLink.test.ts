import 'reflect-metadata'
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest'
import request from 'supertest'
import { AppDataSource } from '../../config/dataSource.js'
import { SiteSettings } from '../../entities/SiteSettings.js'
import { createApp } from '../../app.js'
import { resetAccountTables, seedOrder } from '../testUtils.js'

const LINK = 'https://pay.ya.ru/l/test-link'

describe('статус заказа: ссылка «Оплатить» для Яндекс Пэй', () => {
  const app = createApp()
  const status = (number: string, t?: string) =>
    request(app)
      .get(`/api/public/orders/${number}/status`)
      .query(t ? { t } : {})

  beforeAll(async () => {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize()
  })
  afterAll(async () => {
    if (AppDataSource.isInitialized) await AppDataSource.destroy()
  })
  beforeEach(async () => {
    await resetAccountTables()
  })

  it('Яндекс Пэй и Т-Касса — без ссылки: они платятся через POST /pay', async () => {
    const yandex = await seedOrder({ paymentProvider: 'yandex_pay', paymentUrl: LINK })
    expect((await status(yandex.orderNumber, yandex.publicToken)).body.data).not.toHaveProperty(
      'paymentUrl',
    )
    const tbank = await seedOrder({
      paymentProvider: 'tbank',
      paymentUrl: 'https://securepay.tinkoff.ru/x',
    })
    expect((await status(tbank.orderNumber, tbank.publicToken)).body.data).not.toHaveProperty(
      'paymentUrl',
    )
  })

  it('paymentOptions: Т-Касса всегда, Сплит — когда Яндекс Пэй включён и доставка не в ЕАЭС', async () => {
    const tbank = await seedOrder({ paymentProvider: 'tbank', status: 'failed' })
    // Яндекс Пэй в тестах не настроен: только Т-Касса.
    expect((await status(tbank.orderNumber, tbank.publicToken)).body.data.paymentOptions).toEqual([
      'tbank',
    ])
    expect((await status(tbank.orderNumber)).body.data).not.toHaveProperty('paymentOptions')

    vi.stubEnv('YANDEX_PAY_MERCHANT_ID', '00000000-aaaa-bbbb-cccc-000000000001')
    await AppDataSource.getRepository(SiteSettings).save({
      id: 'default',
      yandexPayEnabled: true,
      yandexPayMode: 'sandbox',
    })
    try {
      const yandex = await seedOrder({ paymentProvider: 'yandex_pay', paymentUrl: LINK })
      expect(
        (await status(yandex.orderNumber, yandex.publicToken)).body.data.paymentOptions,
      ).toEqual(['tbank', 'yandex_split'])
      const cis = await seedOrder({ paymentProvider: 'tbank', deliveryMethod: 'cdek_manual_cis' })
      expect((await status(cis.orderNumber, cis.publicToken)).body.data.paymentOptions).toEqual([
        'tbank',
      ])
    } finally {
      await AppDataSource.getRepository(SiteSettings).save({
        id: 'default',
        yandexPayEnabled: false,
      })
      vi.unstubAllEnvs()
    }

    const paid = await seedOrder({ paymentProvider: 'tbank', status: 'paid', paidAt: new Date() })
    expect((await status(paid.orderNumber, paid.publicToken)).body.data.paymentOptions).toEqual([])
    const cloud = await seedOrder({ paymentProvider: 'cloudpayments' })
    expect((await status(cloud.orderNumber, cloud.publicToken)).body.data).not.toHaveProperty(
      'paymentOptions',
    )
  })

  it('«Оплатить» отдаётся для неоплаченного заказа CloudPayments с секретом', async () => {
    const o = await seedOrder({
      paymentProvider: 'cloudpayments',
      paymentUrl: 'https://orders.cloudpayments.ru/d/gASGZ',
    })
    const res = await status(o.orderNumber, o.publicToken)
    expect(res.body.data.paymentUrl).toBe('https://orders.cloudpayments.ru/d/gASGZ')
    const noSecret = await status(o.orderNumber)
    expect(noSecret.body.data.paymentUrl ?? null).toBeNull()
  })

  it('Т-Касса с секретом: paymentStarted — создан ли платёж в банке', async () => {
    const started = await seedOrder({ paymentProvider: 'tbank', paymentIntentId: '700001' })
    const notStarted = await seedOrder({ paymentProvider: 'tbank', paymentIntentId: null })
    expect((await status(started.orderNumber, started.publicToken)).body.data.paymentStarted).toBe(
      true,
    )
    expect(
      (await status(notStarted.orderNumber, notStarted.publicToken)).body.data.paymentStarted,
    ).toBe(false)
    expect((await status(started.orderNumber)).body.data).not.toHaveProperty('paymentStarted')
    const manual = await seedOrder()
    expect((await status(manual.orderNumber, manual.publicToken)).body.data).not.toHaveProperty(
      'paymentStarted',
    )
  })

  it('статус заказа с секретом не отдаёт поле spin', async () => {
    const order = await seedOrder()
    const res = await status(order.orderNumber, order.publicToken)
    expect(res.status).toBe(200)
    expect(res.body.data).not.toHaveProperty('spin')
  })

  it('POST /:number/spin больше нет — 404', async () => {
    const order = await seedOrder({ status: 'paid' })
    const res = await request(app).post(
      `/api/public/orders/${order.orderNumber}/spin?t=${order.publicToken}`,
    )
    expect(res.status).toBe(404)
    expect(res.body.error?.code).not.toBe('spin_not_found')
  })
})

// Сама логика повторной оплаты — в lib/payments/retry.test.ts; здесь — доступ к ней.
describe('POST /api/public/orders/:number/pay — повторная оплата', () => {
  const app = createApp()
  const pay = (number: string, t?: string) =>
    request(app)
      .post(`/api/public/orders/${number}/pay`)
      .send(t ? { t } : {})

  beforeAll(async () => {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize()
  })
  afterAll(async () => {
    if (AppDataSource.isInitialized) await AppDataSource.destroy()
  })
  beforeEach(async () => {
    await resetAccountTables()
    // Ключей Т-Кассы в тестах нет: запрос в настоящий банк невозможен.
    vi.stubEnv('TBANK_TERMINAL_KEY', '')
    vi.stubEnv('TBANK_PASSWORD', '')
  })
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('без секрета, с чужим секретом или без заказа — 404', async () => {
    const order = await seedOrder({ paymentProvider: 'tbank', status: 'failed' })
    expect((await pay(order.orderNumber)).status).toBe(404)
    expect((await pay(order.orderNumber, 'x'.repeat(order.publicToken.length))).status).toBe(404)
    expect((await pay('XM-2026-00404', order.publicToken)).status).toBe(404)
  })

  it('оплаченный заказ — 409 already_paid', async () => {
    const order = await seedOrder({ paymentProvider: 'tbank', status: 'paid', paidAt: new Date() })
    const res = await pay(order.orderNumber, order.publicToken)
    expect(res.status).toBe(409)
    expect(res.body.error.code).toBe('already_paid')
  })

  it('отменённый менеджером и ручной заказ — 409 payment_not_allowed', async () => {
    const cancelled = await seedOrder({ paymentProvider: 'tbank', status: 'cancelled' })
    const manual = await seedOrder({ paymentProvider: 'manual' })
    for (const o of [cancelled, manual]) {
      const res = await pay(o.orderNumber, o.publicToken)
      expect(res.status).toBe(409)
      expect(res.body.error.code).toBe('payment_not_allowed')
    }
  })

  it('неизвестный способ — 400; Сплит, когда Яндекс Пэй выключен, — 409', async () => {
    const order = await seedOrder({ paymentProvider: 'tbank', status: 'failed' })
    const bad = await request(app)
      .post(`/api/public/orders/${order.orderNumber}/pay`)
      .send({ t: order.publicToken, method: 'cash' })
    expect(bad.status).toBe(400)
    expect(bad.body.error.code).toBe('invalid_payment_method')
    const proto = await request(app)
      .post(`/api/public/orders/${order.orderNumber}/pay`)
      .send({ t: order.publicToken, method: '__proto__' })
    expect(proto.status).toBe(400)
    const split = await request(app)
      .post(`/api/public/orders/${order.orderNumber}/pay`)
      .send({ t: order.publicToken, method: 'yandex_split' })
    expect(split.status).toBe(409)
    expect(split.body.error.code).toBe('payment_method_unavailable')
  })

  it('Т-Касса не настроена — 503, заказ не тронут', async () => {
    const order = await seedOrder({ paymentProvider: 'tbank', status: 'failed' })
    const res = await pay(order.orderNumber, order.publicToken)
    expect(res.status).toBe(503)
    expect(res.body.error.code).toBe('payment_unavailable')
  })
})
