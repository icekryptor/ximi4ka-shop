import 'reflect-metadata'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Express } from 'express'
import request from 'supertest'
import { EntityManager } from 'typeorm'
import { createApp } from '../app.js'
import { AppDataSource } from '../config/dataSource.js'
import { Customer } from '../entities/Customer.js'
import { ProductCategory } from '../entities/ProductCategory.js'
import { RouletteSpin } from '../entities/RouletteSpin.js'
import { issueEmailCode } from '../lib/account/emailCodes.js'
import { MemoryMailer, setMailerForTests } from '../lib/mail/mailer.js'
import { resetMaterialTables, seedProduct } from '../lib/materials/testUtils.js'
import { ROULETTE_VISITOR_COOKIE, hashVisitorToken } from '../lib/roulette/visitor.js'
import { TelegramLoginBot, setLoginBotForTests } from '../lib/telegram/loginBot.js'
import { customerAuthFrom, loginAsCustomer, resetAccountTables } from './testUtils.js'

// Вход привязывает анонимный спин рулетки этого браузера к аккаунту (почта и Telegram).

const SPIN = '/api/public/roulette/spin'
const ME = '/api/public/roulette/me'

/** POST /spin так, как его шлёт витрина: с заголовком X-Roulette: 1. */
const postSpin = (a: Express) => request(a).post(SPIN).set('X-Roulette', '1')
const TG_SECRET = 'hook-secret'

const spins = () => AppDataSource.getRepository(RouletteSpin)
const customers = () => AppDataSource.getRepository(Customer)

let app: Express
let mailer: MemoryMailer
let botCalls: Array<{ method: string; body: Record<string, unknown> }>

async function setRoulette(enabled: boolean): Promise<void> {
  await AppDataSource.query(`UPDATE site_settings SET roulette_enabled = $1 WHERE id = 'default'`, [
    enabled,
  ])
}

/** Пул: один реактив категории reagents — любой спин выдаёт его. */
async function seedPools(): Promise<void> {
  const categories = AppDataSource.getRepository(ProductCategory)
  const category =
    (await categories.findOne({ where: { slug: 'reagents' } })) ??
    (await categories.save(categories.create({ slug: 'reagents', name: 'reagents' })))
  const product = await seedProduct('sulfat-medi', 100)
  await AppDataSource.query(
    'INSERT INTO product_category_links (product_id, category_id) VALUES ($1, $2)',
    [product.id, category.id],
  )
}

/** «roulette_vid=…» из Set-Cookie ответа спина — для следующих запросов того же браузера. */
function browserCookie(res: request.Response): string {
  const line = ([] as string[])
    .concat(res.headers['set-cookie'] ?? [])
    .find((c) => c.startsWith(`${ROULETTE_VISITOR_COOKIE}=`))
  if (!line) throw new Error('в ответе нет roulette_vid')
  return line.split(';')[0]
}

const hashOf = (cookie: string) => hashVisitorToken(cookie.split('=')[1])

/** Спин этого браузера в базе. */
const spinOf = (cookie: string) => spins().findOneByOrFail({ visitorTokenHash: hashOf(cookie) })

/**
 * Повторный вход на тот же адрес из другого браузера. /email/start на этот адрес
 * ответил бы 429 (код выдавался меньше минуты назад) — код выпускаем напрямую.
 */
async function loginAgain(email: string, cookie: string): Promise<request.Response> {
  const issued = await issueEmailCode(email, new Date(Date.now() + 61_000))
  if (!issued.ok) throw new Error('код не выпустился')
  return request(app)
    .post('/api/account/auth/email/verify')
    .set('Cookie', cookie)
    .send({ email, code: issued.code })
}

describe('привязка спина рулетки при входе', () => {
  beforeAll(async () => {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize()
  })
  afterAll(async () => {
    await setRoulette(false)
    if (AppDataSource.isInitialized) await AppDataSource.destroy()
  })
  beforeEach(async () => {
    // все запросы тестов — с одного IP (R12)
    await AppDataSource.query('TRUNCATE roulette_spins')
    await resetAccountTables()
    await resetMaterialTables()
    await seedPools()
    await setRoulette(true)
    mailer = new MemoryMailer()
    botCalls = []
    setLoginBotForTests(
      new TelegramLoginBot({
        token: 'T',
        username: 'ximi4ka_bot',
        webhookSecret: TG_SECRET,
        fetch: async (url, init) => {
          botCalls.push({
            method: String(url).split('/').pop()!,
            body: JSON.parse(String(init?.body)),
          })
          return new Response('{"ok":true,"result":true}', { status: 200 })
        },
      }),
    )
    app = createApp()
  })
  afterEach(() => {
    vi.restoreAllMocks()
    setMailerForTests(null)
    setLoginBotForTests(null)
  })

  it('вход по почте из браузера с анонимным спином — спин привязан к аккаунту', async () => {
    const spinRes = await postSpin(app)
    expect(spinRes.status).toBe(200)
    const vid = browserCookie(spinRes)

    const auth = await loginAsCustomer(app, 'a@test.local', mailer, { cookie: vid })

    const me = await request(app).get(ME).set('Cookie', `${vid}; ${auth.cookie}`)
    expect(me.status).toBe(200)
    expect(me.body.data.spin).toEqual({ ...spinRes.body.data, attachedToAccount: true })
    const customer = await customers().findOneByOrFail({ email: 'a@test.local' })
    expect((await spinOf(vid)).customerId).toBe(customer.id)
  })

  it('вход без cookie рулетки — спин браузера не трогается', async () => {
    const vid = browserCookie(await postSpin(app))

    await loginAsCustomer(app, 'a@test.local', mailer)

    expect((await spinOf(vid)).customerId).toBeNull()
  })

  it('у аккаунта уже есть приз — второй браузер при входе не привязывается, /me отдаёт приз аккаунта', async () => {
    const first = await postSpin(app)
    const vid1 = browserCookie(first)
    await loginAsCustomer(app, 'a@test.local', mailer, { cookie: vid1 })
    const vid2 = browserCookie(await postSpin(app))

    const login2 = await loginAgain('a@test.local', vid2)
    expect(login2.status).toBe(200)
    const auth2 = customerAuthFrom(login2.headers['set-cookie'])

    const customer = await customers().findOneByOrFail({ email: 'a@test.local' })
    expect((await spinOf(vid1)).customerId).toBe(customer.id)
    expect((await spinOf(vid2)).customerId).toBeNull()
    const me = await request(app).get(ME).set('Cookie', `${vid2}; ${auth2.cookie}`)
    expect(me.body.data.spin).toEqual({ ...first.body.data, attachedToAccount: true })
  })

  it('вход через Telegram (подтверждённый запрос) из браузера со спином — спин привязан', async () => {
    const agent = request.agent(app)
    const spinRes = await agent.post(SPIN).set('X-Roulette', '1')
    expect(spinRes.status).toBe(200)
    const vid = browserCookie(spinRes)

    const start = await agent.post('/api/account/auth/telegram/start')
    expect(start.status).toBe(200)
    const nonce = new URL(start.body.data.deepLink).searchParams.get('start')!
    const hook = (update: unknown) =>
      request(app)
        .post('/api/telegram/login-webhook')
        .set('X-Telegram-Bot-Api-Secret-Token', TG_SECRET)
        .send(update)
    await hook({
      update_id: 1,
      message: {
        message_id: 10,
        chat: { id: 1001, type: 'private' },
        from: { id: 1001, username: 'ivan_tg', first_name: 'Иван' },
        text: `/start ${nonce}`,
      },
    })
    const send = botCalls.filter((c) => c.method === 'sendMessage').pop()!
    const button = (
      send.body.reply_markup as { inline_keyboard: Array<Array<{ callback_data: string }>> }
    ).inline_keyboard[0][0].callback_data
    await hook({
      update_id: 2,
      callback_query: {
        id: 'cb1',
        from: { id: 1001, username: 'ivan_tg', first_name: 'Иван' },
        message: { message_id: 11, chat: { id: 1001, type: 'private' } },
        data: button,
      },
    })

    const done = await agent.get('/api/account/auth/telegram/status')
    expect(done.body.data.status).toBe('ok')
    const customer = await customers().findOneByOrFail({ telegramId: 1001 })
    expect((await spinOf(vid)).customerId).toBe(customer.id)
    const me = await agent.get(ME)
    expect(me.body.data.spin.attachedToAccount).toBe(true)
  })

  it('сбой привязки не ломает вход (attachVisitorSpin бросает) — 200 и cookie сессии', async () => {
    const vid = browserCookie(await postSpin(app))
    // Замок аккаунта рулетки берёт только attachVisitorSpin — на нём и падаем.
    const realQuery = EntityManager.prototype.query
    vi.spyOn(EntityManager.prototype, 'query').mockImplementation(function (
      this: EntityManager,
      sql: string,
      params?: unknown[],
    ) {
      if (sql.includes('roulette-customer:')) throw new Error('db down')
      return realQuery.call(this, sql, params)
    })
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})

    const auth = await loginAsCustomer(app, 'a@test.local', mailer, { cookie: vid })

    expect(auth.cookie).toMatch(/ximi4ka_customer_session=/)
    expect(logged).toHaveBeenCalledWith('roulette: attach on login failed', expect.any(Error))
    vi.restoreAllMocks()
    expect((await spinOf(vid)).customerId).toBeNull()
    const me = await request(app).get('/api/account/me').set('Cookie', auth.cookie)
    expect(me.status).toBe(200)
  })
})
