import 'reflect-metadata'
import request from 'supertest'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../app.js'
import { AppDataSource } from '../config/dataSource.js'
import { Customer } from '../entities/Customer.js'
import { setMailerForTests } from '../lib/mail/mailer.js'
import {
  customerHeaders,
  loginAsCustomer,
  resetAccountTables,
  seedOrder,
  setCoinsProgram,
  type CustomerAuth,
} from './testUtils.js'

const URL_ = 'https://yandex.ru/maps/org/ximi4ka/1/reviews/'

async function setBonus(enabled: boolean, url = URL_) {
  await AppDataSource.query(
    `UPDATE site_settings SET review_bonus_enabled = $1, review_bonus_yandex_url = $2 WHERE id = 'default'`,
    [enabled, url],
  )
}

describe('бонус за отзыв в кабинете', () => {
  let app: ReturnType<typeof createApp>

  beforeAll(async () => {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize()
  })
  afterAll(async () => {
    if (AppDataSource.isInitialized) await AppDataSource.destroy()
  })
  beforeEach(async () => {
    await resetAccountTables()
    await setCoinsProgram(true)
    await setBonus(true)
    app = createApp()
  })
  afterEach(async () => {
    setMailerForTests(null)
    await setBonus(false, '')
    await setCoinsProgram(false)
  })

  const idOf = async (email: string) =>
    (await AppDataSource.getRepository(Customer).findOneByOrFail({ email })).id
  const post = (auth: CustomerAuth, proof: unknown) =>
    request(app).post('/api/account/review-bonus').set(customerHeaders(auth)).send({ proof })
  const get = (auth: CustomerAuth) =>
    request(app).get('/api/account/review-bonus').set(customerHeaders(auth))
  const withOrder = async (email: string, status: 'paid' | 'delivered' | 'pending') => {
    const auth = await loginAsCustomer(app, email)
    await seedOrder({ customerId: await idOf(email), status })
    return auth
  }

  it('GET без заказов: none', async () => {
    const auth = await loginAsCustomer(app, 'a@test.local')
    const res = await get(auth)
    expect(res.status).toBe(200)
    expect(res.headers['cache-control']).toBe('no-store')
    expect(res.body.data).toEqual({
      status: 'none',
      eligible: false,
      proof: null,
      rejectReason: null,
      coins: 500,
    })
  })

  it('POST без оплаченного заказа 403, в том числе pending/cancelled/failed/удалённый paid', async () => {
    const auth = await loginAsCustomer(app, 'a@test.local')
    const id = await idOf('a@test.local')
    expect((await post(auth, 'мой отзыв')).body.error.code).toBe('no_paid_order')
    for (const status of ['pending', 'cancelled', 'failed'] as const) {
      await seedOrder({ customerId: id, status })
    }
    await seedOrder({ customerId: id, status: 'paid', deletedAt: new Date() })
    const res = await post(auth, 'мой отзыв')
    expect(res.status).toBe(403)
    expect(res.body.error.code).toBe('no_paid_order')
  })

  it('POST с delivered: 200 и pending', async () => {
    const auth = await withOrder('a@test.local', 'delivered')
    const res = await post(auth, 'мой отзыв')
    expect(res.status).toBe(200)
    expect(res.body.data).toMatchObject({ status: 'pending', eligible: true, proof: 'мой отзыв' })
  })

  it('валидация proof, сессия и CSRF', async () => {
    const auth = await withOrder('a@test.local', 'paid')
    expect((await post(auth, ' a ')).status).toBe(400)
    expect((await post(auth, 'x'.repeat(301))).status).toBe(400)
    expect((await post(auth, 'x'.repeat(300))).status).toBe(200)
    expect(
      (await request(app).post('/api/account/review-bonus').send({ proof: 'ok' })).status,
    ).toBe(401)
    const res = await request(app)
      .post('/api/account/review-bonus')
      .set({ Cookie: auth.cookie })
      .send({ proof: 'ok' })
    expect(res.status).toBe(403)
  })

  it('повторный POST в pending меняет proof, строка одна', async () => {
    const auth = await withOrder('a@test.local', 'paid')
    await post(auth, 'первый')
    const res = await post(auth, 'второй')
    expect(res.body.data.proof).toBe('второй')
    const rows = await AppDataSource.query('SELECT 1 FROM review_bonus_claims')
    expect(rows).toHaveLength(1)
  })

  it('после rejected POST возвращает pending без причины', async () => {
    const auth = await withOrder('a@test.local', 'paid')
    await post(auth, 'первый')
    await AppDataSource.query(
      `UPDATE review_bonus_claims SET status = 'rejected', reject_reason = 'не нашли'`,
    )
    expect((await get(auth)).body.data).toMatchObject({
      status: 'rejected',
      rejectReason: 'не нашли',
    })
    const res = await post(auth, 'новый')
    expect(res.body.data).toMatchObject({ status: 'pending', rejectReason: null })
  })

  it('approved: POST 409 already_approved', async () => {
    const auth = await withOrder('a@test.local', 'paid')
    await post(auth, 'первый')
    await AppDataSource.query(`UPDATE review_bonus_claims SET status = 'approved'`)
    const res = await post(auth, 'ещё')
    expect(res.status).toBe(409)
    expect(res.body.error.code).toBe('already_approved')
  })

  it('выключено: флаг, coins_enabled или пустая ссылка дают 404', async () => {
    const auth = await withOrder('a@test.local', 'paid')
    for (const off of [
      () => setBonus(false),
      async () => {
        await setBonus(true)
        await setCoinsProgram(false)
      },
      () => setBonus(true, ''),
    ]) {
      await off()
      for (const res of [await get(auth), await post(auth, 'отзыв')]) {
        expect(res.status).toBe(404)
        expect(res.body.error.code).toBe('review_bonus_disabled')
      }
      await setCoinsProgram(true)
    }
  })

  it('чужая заявка не видна', async () => {
    const a = await withOrder('a@test.local', 'paid')
    await post(a, 'отзыв A')
    const b = await loginAsCustomer(app, 'b@test.local')
    expect((await get(b)).body.data).toMatchObject({ status: 'none', proof: null })
  })
})
