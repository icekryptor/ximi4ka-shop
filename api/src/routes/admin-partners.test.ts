import 'reflect-metadata'
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import request from 'supertest'
import type { PartnerReport } from '@ximi4ka-shop/shared/types/promo'
import { AppDataSource } from '../config/dataSource.js'
import { createApp } from '../app.js'
import { savePartnerReward } from '../lib/partners/reward.js'
import { authHeaders, loginAsAdmin, loginAsEditor, seedOrder, type AdminAuth } from './testUtils.js'

// Метки времени со смещением +03:00: границы дней считаются по Москве.
async function seedPartnerOrder(opts: {
  status: 'pending' | 'paid' | 'shipped' | 'delivered' | 'cancelled'
  promoCode: string | null
  rewardRub: number
  discountRub: number
  paidAt: string | null
  totalRub?: number
}): Promise<string> {
  const order = await seedOrder({
    status: opts.status,
    totalRub: opts.totalRub ?? 5000,
    promoCode: opts.promoCode,
    promoDiscountRub: opts.discountRub,
  })
  await AppDataSource.query(
    'UPDATE orders SET paid_at = $1, partner_reward_rub = $2 WHERE id = $3',
    [opts.paidAt, opts.rewardRub, order.id],
  )
  return order.id
}

describe('GET /api/admin/partners', () => {
  let app: ReturnType<typeof createApp>
  let auth: AdminAuth

  const get = (query: string) =>
    request(app).get(`/api/admin/partners?${query}`).set(authHeaders(auth))

  beforeAll(async () => {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize()
    app = createApp()
    auth = await loginAsAdmin(app)
  })
  afterAll(async () => {
    if (AppDataSource.isInitialized) await AppDataSource.destroy()
  })
  beforeEach(async () => {
    await AppDataSource.query('TRUNCATE order_items, orders RESTART IDENTITY CASCADE')
  })

  it('без сессии админа — 401, редактору — 403', async () => {
    const anon = await request(app).get('/api/admin/partners?from=2026-12-01&to=2026-12-31')
    expect(anon.status).toBe(401)
    const editor = await loginAsEditor(app)
    const res = await request(app)
      .get('/api/admin/partners?from=2026-12-01&to=2026-12-31')
      .set(authHeaders(editor))
    expect(res.status).toBe(403)
    expect(res.body.data).toBeUndefined()
  })

  it('400 на неверный период', async () => {
    expect((await get('from=2026-12-31&to=2026-12-01')).status).toBe(400)
  })

  it('считает только оплаченные заказы по коду партнёра с оплатой в периоде', async () => {
    const inside = await seedPartnerOrder({
      status: 'paid',
      promoCode: 'MARKOVC',
      rewardRub: 600,
      discountRub: 600,
      paidAt: '2026-12-10T12:00:00+03:00',
    })
    // Отгружен, оплачен ровно в 00:00 первого дня периода — входит.
    await seedPartnerOrder({
      status: 'shipped',
      promoCode: 'MARKOVC',
      rewardRub: 400,
      discountRub: 400,
      paidAt: '2026-12-01T00:00:00+03:00',
    })
    // Оплачен до периода — только во «всё время».
    await seedPartnerOrder({
      status: 'delivered',
      promoCode: 'MARKOVC',
      rewardRub: 200,
      discountRub: 200,
      paidAt: '2026-11-30T23:59:59+03:00',
    })
    // Отменён после оплаты — нигде.
    await seedPartnerOrder({
      status: 'cancelled',
      promoCode: 'MARKOVC',
      rewardRub: 200,
      discountRub: 200,
      paidAt: '2026-12-05T12:00:00+03:00',
    })
    // Не оплачен — в счётчик ожидающих.
    await seedPartnerOrder({
      status: 'pending',
      promoCode: 'MARKOVC',
      rewardRub: 200,
      discountRub: 200,
      paidAt: null,
    })
    // Второй код партнёра — своя карточка, в MARKOVC не попадает.
    const markovO = await seedPartnerOrder({
      status: 'paid',
      promoCode: 'MARKOVO',
      rewardRub: 300,
      discountRub: 150,
      paidAt: '2026-12-11T12:00:00+03:00',
    })
    // Другой код — не партнёрский.
    await seedPartnerOrder({
      status: 'paid',
      promoCode: 'RENATA2026',
      rewardRub: 0,
      discountRub: 250,
      paidAt: '2026-12-10T12:00:00+03:00',
    })

    const res = await get('from=2026-12-01&to=2026-12-31')
    expect(res.status).toBe(200)
    const report = res.body.data as PartnerReport
    expect(report.codes.map((c) => c.code)).toEqual(['MARKOVC', 'MARKOVO'])
    const markov = report.codes[0]!
    expect(markov.orders).toHaveLength(2)
    expect(markov.orders[0]!.id).toBe(inside) // новые сверху
    expect(markov.rewardRub).toBe(1000)
    expect(markov.discountRub).toBe(1000)
    expect(markov.lifetimeRewardRub).toBe(1200)
    expect(markov.pendingOrders).toBe(1)
    const second = report.codes[1]!
    expect(second.orders.map((o) => o.id)).toEqual([markovO])
    expect(second.rewardRub).toBe(300)
    expect(second.discountRub).toBe(150)
    expect(second.lifetimeRewardRub).toBe(300)
    expect(second.pendingOrders).toBe(0)
  })

  it('пустой период — нули, код всё равно в отчёте', async () => {
    const res = await get('from=2026-12-01&to=2026-12-07')
    expect(res.status).toBe(200)
    expect(res.body.data.codes).toEqual(
      ['MARKOVC', 'MARKOVO'].map((code) => ({
        code,
        orders: [],
        rewardRub: 0,
        discountRub: 0,
        lifetimeRewardRub: 0,
        pendingOrders: 0,
      })),
    )
  })
})

describe('savePartnerReward без колонки', () => {
  beforeAll(async () => {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize()
  })
  afterAll(async () => {
    if (AppDataSource.isInitialized) await AppDataSource.destroy()
  })

  it('не обрывает транзакцию заказа, пока миграции нет', async () => {
    await AppDataSource.query('TRUNCATE order_items, orders RESTART IDENTITY CASCADE')
    const order = await seedOrder({ status: 'pending' })
    await AppDataSource.transaction(async (em) => {
      // Имитация выкатки до миграции: колонку прячем внутри этой же транзакции.
      await em.query('ALTER TABLE orders RENAME COLUMN partner_reward_rub TO partner_reward_tmp')
      await savePartnerReward(em, order.id, 400)
      // Транзакция жива: следующий запрос проходит.
      const rows: Array<{ n: string }> = await em.query('SELECT count(*) AS n FROM orders')
      expect(Number(rows[0]!.n)).toBe(1)
      await em.query('ALTER TABLE orders RENAME COLUMN partner_reward_tmp TO partner_reward_rub')
    })
  })
})
