import 'reflect-metadata'
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from 'vitest'
import request from 'supertest'
import { AppDataSource } from '../config/dataSource.js'
import { createApp } from '../app.js'
import { Customer } from '../entities/Customer.js'
import { CustomerSession } from '../entities/CustomerSession.js'
import { Order } from '../entities/Order.js'
import { RouletteSpin } from '../entities/RouletteSpin.js'
import { mergeCustomers } from '../lib/account/customers.js'
import { MemoryMailer, setMailerForTests } from '../lib/mail/mailer.js'
import { issueEmailCode } from '../lib/account/emailCodes.js'
import { hashVisitorToken, newVisitorToken } from '../lib/roulette/visitor.js'
import { lockRouletteCustomer } from '../lib/roulette/visitorSpins.js'
import { TelegramLoginBot, setLoginBotForTests } from '../lib/telegram/loginBot.js'
import {
  customerHeaders,
  loginAsCustomer,
  resetAccountTables,
  seedOrder,
  type CustomerAuth,
} from './testUtils.js'

describe('привязка способов входа', () => {
  let app: ReturnType<typeof createApp>
  let mailer: MemoryMailer
  const sent: Array<Record<string, unknown>> = []

  beforeAll(async () => {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize()
  })
  afterAll(async () => {
    if (AppDataSource.isInitialized) await AppDataSource.destroy()
  })
  beforeEach(async () => {
    await AppDataSource.query('TRUNCATE roulette_spins')
    await resetAccountTables()
    mailer = new MemoryMailer()
    sent.length = 0
    setLoginBotForTests(
      new TelegramLoginBot({
        token: 'T',
        username: 'ximi4ka_bot',
        webhookSecret: 'S',
        fetch: async (_u, init) => {
          sent.push(JSON.parse(String(init?.body)))
          return new Response('{"ok":true,"result":true}', { status: 200 })
        },
      }),
    )
    app = createApp()
  })
  afterEach(() => {
    setMailerForTests(null)
    setLoginBotForTests(null)
  })

  const hook = (body: unknown) =>
    request(app)
      .post('/api/telegram/login-webhook')
      .set('X-Telegram-Bot-Api-Secret-Token', 'S')
      .send(body)

  // Начинает привязку Telegram, проходит «Старт» и «Привязать» от пользователя 9.
  // Возвращает cookie опроса — её браузер шлёт вместе с cookie сессии.
  async function confirmTelegramLink(auth: CustomerAuth): Promise<string> {
    const start = await request(app)
      .post('/api/account/link/telegram/start')
      .set(customerHeaders(auth))
    expect(start.status).toBe(200)
    const nonce = new URL(start.body.data.deepLink).searchParams.get('start')!
    const poll = ([] as string[])
      .concat(start.headers['set-cookie'] ?? [])
      .find((c) => c.startsWith('ximi4ka_customer_tg_poll='))!
      .split(';')[0]
    await hook({
      message: {
        message_id: 1,
        chat: { id: 9, type: 'private' },
        from: { id: 9, username: 'me_tg' },
        text: `/start ${nonce}`,
      },
    })
    const markup = sent.at(-1)!.reply_markup as {
      inline_keyboard: Array<Array<{ text: string; callback_data: string }>>
    }
    expect(markup.inline_keyboard[0][0].text).toBe('Привязать')
    await hook({
      callback_query: {
        id: 'c',
        from: { id: 9, username: 'me_tg' },
        data: markup.inline_keyboard[0][0].callback_data,
      },
    })
    return poll
  }

  const spins = () => AppDataSource.getRepository(RouletteSpin)

  // Спин рулетки браузера (сырой токен — значение cookie roulette_vid), сразу на аккаунте
  // или анонимный; expired — срок вышел минуту назад, claimedOrderId — приз уже в заказе.
  async function seedSpin(
    customerId: string | null,
    opts: { expired?: boolean; claimedOrderId?: string } = {},
  ): Promise<{ id: string; raw: string }> {
    const raw = newVisitorToken()
    const reel = Array.from({ length: 50 }, (_, i) => ({
      slug: `p-${i}`,
      name: `Приз ${i}`,
      imageUrl: null,
      tier: 'common',
    }))
    const [row] = (await AppDataSource.query(
      `INSERT INTO roulette_spins
         (visitor_token_hash, customer_id, ip_hash, tier, reel, win_index, expires_at,
          claimed_order_id, claimed_at)
       VALUES ($1, $2, 'ip', 'common', $3::jsonb, 44,
               now() + CASE WHEN $4 THEN interval '-1 minute' ELSE interval '7 days' END,
               $5, CASE WHEN $5::uuid IS NULL THEN NULL ELSE now() END)
       RETURNING id`,
      [
        hashVisitorToken(raw),
        customerId,
        JSON.stringify(reel),
        opts.expired ?? false,
        opts.claimedOrderId ?? null,
      ],
    )) as { id: string }[]
    return { id: row.id, raw }
  }

  async function setRoulette(enabled: boolean): Promise<void> {
    await AppDataSource.query(
      `UPDATE site_settings SET roulette_enabled = $1 WHERE id = 'default'`,
      [enabled],
    )
  }

  // Два аккаунта: other@b.ru (будет удалён) и me@b.ru (вошёл, остаётся).
  async function twoAccounts(): Promise<{ auth: CustomerAuth; me: Customer; other: Customer }> {
    const repo = AppDataSource.getRepository(Customer)
    await loginAsCustomer(app, 'other@b.ru', mailer)
    const auth = await loginAsCustomer(app, 'me@b.ru', mailer)
    return {
      auth,
      me: await repo.findOneByOrFail({ email: 'me@b.ru' }),
      other: await repo.findOneByOrFail({ email: 'other@b.ru' }),
    }
  }

  // me@b.ru (вошёл, auth) привязывает other@b.ru — аккаунт other сливается в me.
  async function mergeOtherInto(auth: CustomerAuth): Promise<void> {
    // На other@b.ru код выдавался меньше минуты назад — выпускаем код напрямую.
    const issued = await issueEmailCode('other@b.ru', new Date(Date.now() + 61_000))
    if (!issued.ok) throw new Error('код не выпустился')
    await request(app)
      .post('/api/account/link/email/verify')
      .set(customerHeaders(auth))
      .send({ email: 'other@b.ru', code: issued.code })
      .expect(200)
  }

  /** Ждёт, пока чей-то pg_advisory_xact_lock встанет в очередь за занятым замком. */
  async function waitForAdvisoryWaiter(): Promise<void> {
    for (let i = 0; i < 200; i++) {
      const [{ n }] = (await AppDataSource.query(
        `SELECT count(*)::int AS n FROM pg_locks
          WHERE locktype = 'advisory' AND NOT granted AND database = (
            SELECT oid FROM pg_database WHERE datname = current_database())`,
      )) as { n: number }[]
      if (n > 0) return
      await new Promise((r) => setTimeout(r, 10))
    }
    throw new Error('никто не ждёт замок')
  }

  it('смена email через код: email записан, заказы на новый адрес подтянуты', async () => {
    const order = await seedOrder({ customerEmail: 'new@b.ru' })
    const auth = await loginAsCustomer(app, 'old@b.ru', mailer)
    await request(app)
      .post('/api/account/link/email/start')
      .set(customerHeaders(auth))
      .send({ email: 'new@b.ru' })
      .expect(204)
    await request(app)
      .post('/api/account/link/email/verify')
      .set(customerHeaders(auth))
      .send({ email: 'new@b.ru', code: mailer.lastCodeFor('new@b.ru') })
      .expect(200)
    const me = await AppDataSource.getRepository(Customer).findOneByOrFail({ email: 'new@b.ru' })
    expect(await AppDataSource.getRepository(Customer).count()).toBe(1)
    expect(
      (await AppDataSource.getRepository(Order).findOneByOrFail({ id: order.id })).customerId,
    ).toBe(me.id)
  })

  it('email другого аккаунта — слияние: заказы переезжают, второй удалён, его сессии мертвы', async () => {
    const otherAuth = await loginAsCustomer(app, 'other@b.ru', mailer)
    const repo = AppDataSource.getRepository(Customer)
    const other = await repo.findOneByOrFail({ email: 'other@b.ru' })
    await repo.update({ id: other.id }, { telegramId: 77, phone: '+7900' })
    const otherOrder = await seedOrder({ customerId: other.id })

    const auth = await loginAsCustomer(app, 'me@b.ru', mailer)
    const me = await repo.findOneByOrFail({ email: 'me@b.ru' })
    // На other@b.ru код выдавался меньше минуты назад — /link/email/start
    // ответил бы 429. Выпускаем код напрямую «через минуту».
    const issued = await issueEmailCode('other@b.ru', new Date(Date.now() + 61_000))
    if (!issued.ok) throw new Error('код не выпустился')
    await request(app)
      .post('/api/account/link/email/verify')
      .set(customerHeaders(auth))
      .send({ email: 'other@b.ru', code: issued.code })
      .expect(200)

    expect(await repo.findOneBy({ id: other.id })).toBeNull()
    const merged = await repo.findOneByOrFail({ id: me.id })
    expect(merged.email).toBe('other@b.ru')
    expect(merged.telegramId).toBe(77)
    expect(merged.phone).toBe('+7900')
    expect(
      (await AppDataSource.getRepository(Order).findOneByOrFail({ id: otherOrder.id })).customerId,
    ).toBe(me.id)
    expect(
      await AppDataSource.getRepository(CustomerSession).countBy({ customerId: other.id }),
    ).toBe(0)
    const dead = await request(app).post('/api/account/auth/logout').set(customerHeaders(otherAuth))
    expect(dead.status).toBe(401)
  })

  it('слияние по email: telegramId и telegramUsername переносятся только парой', async () => {
    const repo = AppDataSource.getRepository(Customer)
    await loginAsCustomer(app, 'other@b.ru', mailer)
    const other = await repo.findOneByOrFail({ email: 'other@b.ru' })
    await repo.update({ id: other.id }, { telegramId: 55, telegramUsername: 'other_tg' })

    const auth = await loginAsCustomer(app, 'me@b.ru', mailer)
    const me = await repo.findOneByOrFail({ email: 'me@b.ru' })
    await repo.update({ id: me.id }, { telegramId: 77, telegramUsername: null })

    // На other@b.ru код выдавался меньше минуты назад — выпускаем код напрямую.
    const issued = await issueEmailCode('other@b.ru', new Date(Date.now() + 61_000))
    if (!issued.ok) throw new Error('код не выпустился')
    await request(app)
      .post('/api/account/link/email/verify')
      .set(customerHeaders(auth))
      .send({ email: 'other@b.ru', code: issued.code })
      .expect(200)

    const merged = await repo.findOneByOrFail({ id: me.id })
    // У keep уже был свой telegramId — пара drop'а не переносится, username
    // чужого telegramId (55) не подменяет собой username для 77.
    expect(merged.telegramId).toBe(77)
    expect(merged.telegramUsername).toBeNull()
  })

  it('привязка Telegram: опрос из той же сессии — ok, telegram_id у текущего', async () => {
    const auth = await loginAsCustomer(app, 'me@b.ru', mailer)
    const poll = await confirmTelegramLink(auth)
    const status = await request(app)
      .get('/api/account/auth/telegram/status')
      .set('Cookie', `${auth.cookie}; ${poll}`)
    expect(status.body.data.status).toBe('ok')
    const me = await AppDataSource.getRepository(Customer).findOneByOrFail({ email: 'me@b.ru' })
    expect(me.telegramId).toBe(9)
    expect(me.telegramUsername).toBe('me_tg')
  })

  it('Telegram уже у другого аккаунта — конфликт, слияния нет', async () => {
    const tgOnly = await AppDataSource.getRepository(Customer).save({ telegramId: 9, name: 'Иван' })
    const auth = await loginAsCustomer(app, 'me@b.ru', mailer)
    const poll = await confirmTelegramLink(auth)
    const status = await request(app)
      .get('/api/account/auth/telegram/status')
      .set('Cookie', `${auth.cookie}; ${poll}`)
    expect(status.status).toBe(200)
    expect(status.body.data.status).toBe('conflict')
    const repo = AppDataSource.getRepository(Customer)
    expect(await repo.findOneByOrFail({ id: tgOnly.id })).toMatchObject({
      telegramId: 9,
      name: 'Иван',
    })
    const me = await repo.findOneByOrFail({ email: 'me@b.ru' })
    expect(me.telegramId).toBeNull()
  })

  it('запрос на привязку называет аккаунт и предупреждает про чужую ссылку', async () => {
    const auth = await loginAsCustomer(app, 'me@b.ru', mailer)
    const start = await request(app)
      .post('/api/account/link/telegram/start')
      .set(customerHeaders(auth))
    expect(start.status).toBe(200)
    const nonce = new URL(start.body.data.deepLink).searchParams.get('start')!
    await hook({
      message: {
        message_id: 1,
        chat: { id: 9, type: 'private' },
        from: { id: 9, username: 'me_tg' },
        text: `/start ${nonce}`,
      },
    })
    const text = sent.at(-1)!.text as string
    expect(text).toContain('m***@b.ru')
    expect(text).toContain('проигнорируйте')
  })

  it('опрос привязки без сессии не привязывает', async () => {
    const auth = await loginAsCustomer(app, 'me@b.ru', mailer)
    const poll = await confirmTelegramLink(auth)
    const status = await request(app).get('/api/account/auth/telegram/status').set('Cookie', poll)
    expect(status.body.data.status).toBe('expired')
    const me = await AppDataSource.getRepository(Customer).findOneByOrFail({ email: 'me@b.ru' })
    expect(me.telegramId).toBeNull()
  })

  it('опрос привязки из чужой сессии не привязывает', async () => {
    const auth = await loginAsCustomer(app, 'me@b.ru', mailer)
    const otherAuth = await loginAsCustomer(app, 'other@b.ru', mailer)
    const poll = await confirmTelegramLink(auth)
    const status = await request(app)
      .get('/api/account/auth/telegram/status')
      .set('Cookie', `${otherAuth.cookie}; ${poll}`)
    expect(status.body.data.status).toBe('expired')
    const repo = AppDataSource.getRepository(Customer)
    const me = await repo.findOneByOrFail({ email: 'me@b.ru' })
    const other = await repo.findOneByOrFail({ email: 'other@b.ru' })
    expect(me.telegramId).toBeNull()
    expect(other.telegramId).toBeNull()
  })

  it('отвязать единственный способ входа нельзя — 409; второй можно', async () => {
    const auth = await loginAsCustomer(app, 'me@b.ru', mailer)
    const r1 = await request(app).post('/api/account/email/unlink').set(customerHeaders(auth))
    expect(r1.status).toBe(409)
    expect(r1.body.error.code).toBe('last_login_method')
    await AppDataSource.getRepository(Customer).update({ email: 'me@b.ru' }, { telegramId: 1 })
    const r2 = await request(app).post('/api/account/telegram/unlink').set(customerHeaders(auth))
    expect(r2.status).toBe(204)
    const me = await AppDataSource.getRepository(Customer).findOneByOrFail({ email: 'me@b.ru' })
    expect(me.telegramId).toBeNull()
  })

  it('привязка без сессии — 401', async () => {
    const res = await request(app).post('/api/account/link/email/start').send({ email: 'a@b.ru' })
    expect(res.status).toBe(401)
  })

  it('привязка Telegram: бот без секрета вебхука — 503', async () => {
    setLoginBotForTests(new TelegramLoginBot({ token: 'T', username: 'ximi4ka_bot' }))
    const auth = await loginAsCustomer(app, 'me@b.ru', mailer)
    const res = await request(app)
      .post('/api/account/link/telegram/start')
      .set(customerHeaders(auth))
    expect(res.status).toBe(503)
    expect(res.body.error.code).toBe('telegram_login_unavailable')
  })

  it('слияние: спин удаляемого переезжает к оставшемуся, если у того нет', async () => {
    const repo = AppDataSource.getRepository(Customer)
    await loginAsCustomer(app, 'other@b.ru', mailer)
    const other = await repo.findOneByOrFail({ email: 'other@b.ru' })
    const dropSpin = await seedSpin(other.id)
    const before = await spins().findOneByOrFail({ id: dropSpin.id })
    const auth = await loginAsCustomer(app, 'me@b.ru', mailer)
    const me = await repo.findOneByOrFail({ email: 'me@b.ru' })

    await mergeOtherInto(auth)

    const after = await spins().findOneByOrFail({ id: dropSpin.id })
    expect(after.customerId).toBe(me.id)
    expect(after.expiresAt).toEqual(before.expiresAt)
    expect(after.visitorTokenHash).toBe(before.visitorTokenHash)
  })

  it('слияние: живые спины у обоих — у оставшегося свой; спин удаляемого истёк, без customer_id, но остаётся у своего браузера', async () => {
    const { auth, me, other } = await twoAccounts()
    const dropSpin = await seedSpin(other.id)
    const keepSpin = await seedSpin(me.id)
    const keepBefore = await spins().findOneByOrFail({ id: keepSpin.id })

    await mergeOtherInto(auth)

    expect(await AppDataSource.getRepository(Customer).findOneBy({ id: other.id })).toBeNull()
    expect(await spins().findBy({ customerId: me.id })).toEqual([keepBefore])
    const dropped = await spins().findOneByOrFail({ id: dropSpin.id })
    expect(dropped.customerId).toBeNull()
    expect(dropped.expiresAt.getTime()).toBeLessThanOrEqual(Date.now())
    expect(dropped.visitorTokenHash).toBe(hashVisitorToken(dropSpin.raw))

    // Браузер удалённого аккаунта видит свой спин истёкшим, крутить заново не может.
    const cookie = `roulette_vid=${dropSpin.raw}`
    const anon = await request(app).get('/api/public/roulette/me').set('Cookie', cookie)
    expect(anon.body.data.spin).not.toBeNull()
    expect(anon.body.data.spin.attachedToAccount).toBe(false)
    expect(new Date(anon.body.data.spin.expiresAt).getTime()).toBeLessThanOrEqual(Date.now())
    await setRoulette(true)
    try {
      const again = await request(app)
        .post('/api/public/roulette/spin')
        .set('X-Roulette', '1')
        .set('Cookie', cookie)
      expect(again.status).toBe(200)
      expect(again.body.data).toEqual(anon.body.data.spin)
      expect(await spins().count()).toBe(2)
    } finally {
      await setRoulette(false)
    }
    // Истёкший спин не привязывается и к новому аккаунту.
    await loginAsCustomer(app, 'third@b.ru', mailer, { cookie })
    const third = await AppDataSource.getRepository(Customer).findOneByOrFail({
      email: 'third@b.ru',
    })
    expect(await spins().countBy({ customerId: third.id })).toBe(0)
  })

  it('слияние: использованный спин удаляемого важнее живого спина оставшегося — переезжает к нему, свой гаснет', async () => {
    const { auth, me, other } = await twoAccounts()
    const order = await seedOrder({ customerId: other.id })
    const dropSpin = await seedSpin(other.id, { claimedOrderId: order.id })
    const dropBefore = await spins().findOneByOrFail({ id: dropSpin.id })
    const keepSpin = await seedSpin(me.id)

    await mergeOtherInto(auth)

    const survived = await spins().findOneByOrFail({ id: dropSpin.id })
    expect(survived.customerId).toBe(me.id)
    expect(survived.claimedOrderId).toBe(order.id)
    expect(survived.expiresAt).toEqual(dropBefore.expiresAt)
    const own = await spins().findOneByOrFail({ id: keepSpin.id })
    expect(own.customerId).toBeNull()
    expect(own.expiresAt.getTime()).toBeLessThanOrEqual(Date.now())
    expect(own.visitorTokenHash).toBe(hashVisitorToken(keepSpin.raw))
  })

  it('слияние: истёкший спин у оставшегося, живой у удаляемого — выживает живой', async () => {
    const { auth, me, other } = await twoAccounts()
    const dropSpin = await seedSpin(other.id)
    const dropBefore = await spins().findOneByOrFail({ id: dropSpin.id })
    const keepSpin = await seedSpin(me.id, { expired: true })
    const keepBefore = await spins().findOneByOrFail({ id: keepSpin.id })

    await mergeOtherInto(auth)

    const survived = await spins().findOneByOrFail({ id: dropSpin.id })
    expect(survived.customerId).toBe(me.id)
    expect(survived.expiresAt).toEqual(dropBefore.expiresAt)
    const own = await spins().findOneByOrFail({ id: keepSpin.id })
    expect(own.customerId).toBeNull()
    // уже истёкший срок не сдвигается
    expect(own.expiresAt).toEqual(keepBefore.expiresAt)
  })

  it('слияние: использованный спин оставшегося не гаснет и остаётся при нём; живой удаляемого гаснет', async () => {
    const { auth, me, other } = await twoAccounts()
    const order = await seedOrder({ customerId: me.id })
    const keepSpin = await seedSpin(me.id, { claimedOrderId: order.id })
    const keepBefore = await spins().findOneByOrFail({ id: keepSpin.id })
    const dropSpin = await seedSpin(other.id)

    await mergeOtherInto(auth)

    expect(await spins().findBy({ customerId: me.id })).toEqual([keepBefore])
    const dropped = await spins().findOneByOrFail({ id: dropSpin.id })
    expect(dropped.customerId).toBeNull()
    expect(dropped.expiresAt.getTime()).toBeLessThanOrEqual(Date.now())
  })

  it.each(['keep', 'drop'] as const)(
    'слияние ждёт замок рулетки аккаунта (%s), пока его держит привязка спина',
    async (side) => {
      const repo = AppDataSource.getRepository(Customer)
      const keep = await repo.save(repo.create({ email: 'me@b.ru' }))
      const drop = await repo.save(repo.create({ email: 'other@b.ru' }))
      const held = side === 'keep' ? keep.id : drop.id

      let release!: () => void
      const gate = new Promise<void>((resolve) => (release = resolve))
      let locked!: () => void
      const lockTaken = new Promise<void>((resolve) => (locked = resolve))
      const holder = AppDataSource.transaction(async (em) => {
        await lockRouletteCustomer(em, held)
        locked()
        await gate
      })
      await lockTaken

      let mergeSettled = false
      const merge = AppDataSource.transaction((em) => mergeCustomers(em, keep.id, drop.id)).finally(
        () => (mergeSettled = true),
      )
      await waitForAdvisoryWaiter()
      expect(mergeSettled).toBe(false)
      release()
      await Promise.all([holder, merge])

      expect(await repo.findOneBy({ id: drop.id })).toBeNull()
    },
  )
})
