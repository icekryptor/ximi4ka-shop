import 'reflect-metadata'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Express } from 'express'
import cookieParser from 'cookie-parser'
import express from 'express'
import request from 'supertest'
import { createApp } from '../../app.js'
import { AppDataSource } from '../../config/dataSource.js'
import { Customer } from '../../entities/Customer.js'
import { Product } from '../../entities/Product.js'
import { ProductCategory } from '../../entities/ProductCategory.js'
import { RouletteSpin } from '../../entities/RouletteSpin.js'
import { resetMaterialTables, seedProduct } from '../../lib/materials/testUtils.js'
import { ROULETTE_VISITOR_COOKIE } from '../../lib/roulette/visitor.js'
import { errorHandler } from '../errors.js'
import { customerHeaders, loginAsCustomer, resetAccountTables } from '../testUtils.js'
import { createPublicRouletteRouter } from './roulette.js'

const SPIN = '/api/public/roulette/spin'
const ME = '/api/public/roulette/me'
const ATTACH = '/api/account/roulette/attach'

/** POST /spin так, как его шлёт витрина: с заголовком X-Roulette: 1 (L1). */
const postSpin = (a: Express) => request(a).post(SPIN).set('X-Roulette', '1')

const spins = () => AppDataSource.getRepository(RouletteSpin)

let app: Express
let reagent: Product

async function setRoulette(enabled: boolean): Promise<void> {
  await AppDataSource.query(`UPDATE site_settings SET roulette_enabled = $1 WHERE id = 'default'`, [
    enabled,
  ])
}

/** Пул: один реактив категории reagents — любой спин выдаёт его. */
async function seedPools(): Promise<Product> {
  const categories = AppDataSource.getRepository(ProductCategory)
  const category =
    (await categories.findOne({ where: { slug: 'reagents' } })) ??
    (await categories.save(categories.create({ slug: 'reagents', name: 'reagents' })))
  const product = await seedProduct('sulfat-medi', 100)
  await AppDataSource.query('UPDATE products SET sku = $2 WHERE id = $1', [
    product.id,
    'SKU-SECRET',
  ])
  await AppDataSource.query(
    'INSERT INTO product_category_links (product_id, category_id) VALUES ($1, $2)',
    [product.id, category.id],
  )
  return product
}

const setCookiesOf = (res: request.Response): string[] =>
  ([] as string[]).concat(res.headers['set-cookie'] ?? [])

const visitorCookieLine = (res: request.Response): string | undefined =>
  setCookiesOf(res).find((c) => c.startsWith(`${ROULETTE_VISITOR_COOKIE}=`))

/** «roulette_vid=…» из Set-Cookie ответа — для следующих запросов того же браузера. */
function browserCookie(res: request.Response): string {
  const line = visitorCookieLine(res)
  if (!line) throw new Error('в ответе нет roulette_vid')
  return line.split(';')[0]
}

describe('публичная рулетка: /spin и /me, привязка /attach', () => {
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
    reagent = await seedPools()
    await setRoulette(true)
    app = createApp()
  })
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('первый спин ставит roulette_vid: HttpOnly, SameSite=Lax, Path=/, Max-Age=2592000, без Secure вне production', async () => {
    const res = await postSpin(app)

    expect(res.status).toBe(200)
    const line = visitorCookieLine(res)!
    expect(line).toMatch(/^roulette_vid=[A-Za-z0-9_-]{43};/)
    expect(line).toMatch(/HttpOnly/)
    expect(line).toMatch(/SameSite=Lax/)
    expect(line).toMatch(/Path=\//)
    expect(line).toMatch(/Max-Age=2592000/)
    expect(line).not.toMatch(/Secure/)
  })

  it('в production cookie Secure', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    const res = await postSpin(app)

    expect(res.status).toBe(200)
    expect(visitorCookieLine(res)).toMatch(/Secure/)
  })

  it('ответ: ключи reel, winIndex, prize, expiresAt, claimed, attachedToAccount, available; без цен, SKU и id товара', async () => {
    const res = await postSpin(app)

    expect(res.status).toBe(200)
    expect(Object.keys(res.body.data).sort()).toEqual(
      [
        'attachedToAccount',
        'available',
        'claimed',
        'expiresAt',
        'prize',
        'reel',
        'winIndex',
      ].sort(),
    )
    const spin = res.body.data
    expect(spin.reel).toHaveLength(50)
    expect(spin.winIndex).toBe(44)
    expect(spin.prize).toEqual(spin.reel[44])
    expect(spin.prize.slug).toBe('sulfat-medi')
    expect(spin.claimed).toBe(false)
    expect(spin.attachedToAccount).toBe(false)
    expect(spin.available).toBe(true)
    expect(Date.parse(spin.expiresAt)).toBeGreaterThan(Date.now() + 6 * 24 * 3600_000)
    for (const card of spin.reel) {
      expect(
        Object.keys(card).every((k) => ['slug', 'name', 'imageUrl', 'tier', 'collage'].includes(k)),
      ).toBe(true)
    }
    const text = JSON.stringify(res.body)
    expect(text).not.toMatch(/priceRub|price_rub|sku/i)
    expect(text).not.toContain('SKU-SECRET')
    expect(text).not.toContain(reagent.id)
  })

  it('повтор с cookie — тот же ответ, Set-Cookie нет, строк 1', async () => {
    const first = await postSpin(app)
    const again = await postSpin(app).set('Cookie', browserCookie(first))

    expect(again.status).toBe(200)
    expect(again.body).toEqual(first.body)
    expect(visitorCookieLine(again)).toBeUndefined()
    expect(await spins().count()).toBe(1)
  })

  it('порченая cookie заменяется новой, спин создаётся', async () => {
    const res = await postSpin(app).set('Cookie', `${ROULETTE_VISITOR_COOKIE}=garbage`)

    expect(res.status).toBe(200)
    expect(visitorCookieLine(res)).toMatch(/^roulette_vid=[A-Za-z0-9_-]{43};/)
    expect(await spins().count()).toBe(1)
  })

  it('с 4-го браузера за сутки — 429 roulette_ip_limit, cookie не ставится', async () => {
    for (let i = 0; i < 3; i++) expect((await postSpin(app)).status).toBe(200)

    const res = await postSpin(app)

    expect(res.status).toBe(429)
    expect(res.body.error).toEqual({
      code: 'roulette_ip_limit',
      message: 'С этого адреса сегодня уже крутили рулетку трижды — попробуйте завтра',
    })
    expect(visitorCookieLine(res)).toBeUndefined()
    expect(res.headers['cache-control']).toBe('no-store')
    expect(await spins().count()).toBe(3)
  })

  it('выключатель выключен — POST 404 roulette_disabled; GET /me — rouletteEnabled false и уже выпавший спин', async () => {
    const first = await postSpin(app)
    const cookie = browserCookie(first)
    await setRoulette(false)

    const again = await postSpin(app).set('Cookie', cookie)
    const fresh = await postSpin(app)
    const me = await request(app).get(ME).set('Cookie', cookie)

    expect(again.status).toBe(404)
    expect(again.body.error.code).toBe('roulette_disabled')
    expect(fresh.status).toBe(404)
    expect(visitorCookieLine(fresh)).toBeUndefined()
    expect(await spins().count()).toBe(1)
    expect(me.status).toBe(200)
    expect(me.body.data.rouletteEnabled).toBe(false)
    expect(me.body.data.spin).toEqual(first.body.data)
  })

  it('GET /me: Cache-Control no-store; без cookie — spin null и rouletteEnabled; cookie не ставит', async () => {
    const res = await request(app).get(ME)

    expect(res.status).toBe(200)
    expect(res.headers['cache-control']).toBe('no-store')
    expect(res.body).toEqual({ data: { rouletteEnabled: true, spin: null } })
    expect(setCookiesOf(res)).toEqual([])
  })

  it('GET /me с cookie — спин браузера; no-store и на POST /spin', async () => {
    const first = await postSpin(app)
    const me = await request(app).get(ME).set('Cookie', browserCookie(first))

    expect(first.headers['cache-control']).toBe('no-store')
    expect(me.headers['cache-control']).toBe('no-store')
    expect(me.body.data).toEqual({ rouletteEnabled: true, spin: first.body.data })
    expect(setCookiesOf(me)).toEqual([])
  })

  it('вошедший крутит — attachedToAccount true, спин лежит на аккаунте; /me по сессии без cookie отдаёт его', async () => {
    const auth = await loginAsCustomer(app, 'buyer@test.local')

    const res = await postSpin(app).set(customerHeaders(auth))

    expect(res.status).toBe(200)
    expect(res.body.data.attachedToAccount).toBe(true)
    const [row] = await spins().find()
    const customer = await AppDataSource.getRepository(Customer).findOneByOrFail({
      email: 'buyer@test.local',
    })
    expect(row.customerId).toBe(customer.id)
    const me = await request(app).get(ME).set('Cookie', auth.cookie)
    expect(me.body.data.spin).toEqual(res.body.data)
  })

  it('чужой аккаунт в браузере со спином другого аккаунта — 409 roulette_browser_used; /me ему — спин null', async () => {
    const a = await loginAsCustomer(app, 'a@test.local')
    const spun = await postSpin(app).set(customerHeaders(a))
    const vid = browserCookie(spun)
    const b = await loginAsCustomer(app, 'b@test.local')

    const res = await postSpin(app).set({ ...customerHeaders(b), Cookie: `${b.cookie}; ${vid}` })
    const me = await request(app).get(ME).set('Cookie', `${b.cookie}; ${vid}`)

    expect(res.status).toBe(409)
    expect(res.body.error).toEqual({
      code: 'roulette_browser_used',
      message: 'В этом браузере рулетку уже крутили',
    })
    expect(me.body.data.spin).toBeNull()
    expect(await spins().count()).toBe(1)
  })

  it('пулы пусты — 503 roulette_unavailable, строки нет, cookie не ставится', async () => {
    await resetMaterialTables()

    const res = await postSpin(app)

    expect(res.status).toBe(503)
    expect(res.body.error).toEqual({
      code: 'roulette_unavailable',
      message: 'Призы закончились — загляните позже',
    })
    expect(visitorCookieLine(res)).toBeUndefined()
    expect(await spins().count()).toBe(0)
  })

  // Лимиты частоты проверяем на отдельном приложении с крошечными лимитами: сотня
  // запросов подряд под нагрузкой полного прогона упиралась в таймаут теста.
  function tinyLimitsApp(): Express {
    const mini = express()
    mini.use(cookieParser())
    mini.use(
      '/api/public/roulette',
      createPublicRouletteRouter({ spinRateLimit: 2, meRateLimit: 3 }),
    )
    mini.use(errorHandler)
    return mini
  }

  it('лимит частоты POST /spin: сверх лимита за минуту — 429 rate_limited', async () => {
    const mini = tinyLimitsApp()
    const first = await postSpin(mini)
    expect(first.status).toBe(200)
    const cookie = browserCookie(first)
    expect((await postSpin(mini).set('Cookie', cookie)).status).toBe(200)

    const res = await postSpin(mini).set('Cookie', cookie)

    expect(res.status).toBe(429)
    expect(res.body.error.code).toBe('rate_limited')
  })

  it('лимит частоты GET /me: сверх лимита за минуту — 429 rate_limited', async () => {
    const mini = tinyLimitsApp()
    for (let i = 0; i < 3; i++) expect((await request(mini).get(ME)).status).toBe(200)

    const res = await request(mini).get(ME)

    expect(res.status).toBe(429)
    expect(res.body.error.code).toBe('rate_limited')
  })

  describe('POST /spin: только с витрины (L1)', () => {
    it('без заголовка X-Roulette — 403 roulette_forbidden, спина и cookie нет', async () => {
      const res = await request(app).post(SPIN)

      expect(res.status).toBe(403)
      expect(res.body.error.code).toBe('roulette_forbidden')
      expect(visitorCookieLine(res)).toBeUndefined()
      expect(await spins().count()).toBe(0)
    })

    it.each(['cross-site', 'none'])(
      'Sec-Fetch-Site: %s — 403 roulette_forbidden, спина нет',
      async (site) => {
        const res = await postSpin(app).set('Sec-Fetch-Site', site)

        expect(res.status).toBe(403)
        expect(res.body.error.code).toBe('roulette_forbidden')
        expect(visitorCookieLine(res)).toBeUndefined()
        expect(await spins().count()).toBe(0)
      },
    )

    it.each(['same-origin', 'same-site'])('Sec-Fetch-Site: %s — спин проходит', async (site) => {
      const res = await postSpin(app).set('Sec-Fetch-Site', site)

      expect(res.status).toBe(200)
      expect(await spins().count()).toBe(1)
    })

    it('X-Roulette с другим значением — 403', async () => {
      const res = await request(app).post(SPIN).set('X-Roulette', 'yes')

      expect(res.status).toBe(403)
      expect(await spins().count()).toBe(0)
    })
  })

  it('вошедший без cookie получает спин аккаунта из другого браузера — roulette_vid не ставится', async () => {
    const auth = await loginAsCustomer(app, 'buyer@test.local')
    const spun = await postSpin(app).set(customerHeaders(auth))
    expect(visitorCookieLine(spun)).toBeDefined()

    // другой браузер того же аккаунта: cookie roulette_vid нет
    const other = await postSpin(app).set(customerHeaders(auth))

    expect(other.status).toBe(200)
    expect(other.body.data).toEqual(spun.body.data)
    expect(visitorCookieLine(other)).toBeUndefined()
    expect(await spins().count()).toBe(1)
  })

  describe('POST /api/account/roulette/attach', () => {
    it('без сессии — 401', async () => {
      const res = await request(app).post(ATTACH)
      expect(res.status).toBe(401)
    })

    it('с сессией, но без X-CSRF-Token — 403', async () => {
      const auth = await loginAsCustomer(app, 'buyer@test.local')

      const res = await request(app).post(ATTACH).set('Cookie', auth.cookie)

      expect(res.status).toBe(403)
    })

    it('с сессией и CSRF — спин браузера привязан к аккаунту, в ответе attachedToAccount true', async () => {
      const anon = await postSpin(app)
      const vid = browserCookie(anon)
      expect(anon.body.data.attachedToAccount).toBe(false)
      const auth = await loginAsCustomer(app, 'buyer@test.local')

      const res = await request(app)
        .post(ATTACH)
        .set({ ...customerHeaders(auth), Cookie: `${auth.cookie}; ${vid}` })

      expect(res.status).toBe(200)
      expect(res.headers['cache-control']).toBe('no-store')
      expect(res.body.data).toEqual({ ...anon.body.data, attachedToAccount: true })
      const customer = await AppDataSource.getRepository(Customer).findOneByOrFail({
        email: 'buyer@test.local',
      })
      expect((await spins().findOneByOrFail({})).customerId).toBe(customer.id)
    })

    it('без cookie браузера и без спина — data null; со спином аккаунта — он', async () => {
      const auth = await loginAsCustomer(app, 'buyer@test.local')
      const none = await request(app).post(ATTACH).set(customerHeaders(auth))
      expect(none.status).toBe(200)
      expect(none.body).toEqual({ data: null })

      const spun = await postSpin(app).set(customerHeaders(auth))
      const own = await request(app).post(ATTACH).set(customerHeaders(auth))
      expect(own.body.data).toEqual(spun.body.data)
    })

    it('у аккаунта уже есть спин — привязывается он, спин cookie остаётся анонимным', async () => {
      const auth = await loginAsCustomer(app, 'buyer@test.local')
      const own = await postSpin(app).set(customerHeaders(auth))
      const anon = await postSpin(app)

      const res = await request(app)
        .post(ATTACH)
        .set({ ...customerHeaders(auth), Cookie: `${auth.cookie}; ${browserCookie(anon)}` })

      expect(res.body.data).toEqual(own.body.data)
      const rows = await spins().find()
      expect(rows.filter((r) => r.customerId === null)).toHaveLength(1)
    })

    it('истёкший спин браузера не привязывается — data null', async () => {
      const anon = await postSpin(app)
      await AppDataSource.query(
        `UPDATE roulette_spins SET expires_at = now() - interval '1 minute'`,
      )
      const auth = await loginAsCustomer(app, 'buyer@test.local')

      const res = await request(app)
        .post(ATTACH)
        .set({ ...customerHeaders(auth), Cookie: `${auth.cookie}; ${browserCookie(anon)}` })

      expect(res.status).toBe(200)
      expect(res.body.data).toBeNull()
      expect((await spins().findOneByOrFail({})).customerId).toBeNull()
    })

    it('спин браузера принадлежит другому аккаунту — чужой не привязывается', async () => {
      const a = await loginAsCustomer(app, 'a@test.local')
      const spun = await postSpin(app).set(customerHeaders(a))
      const b = await loginAsCustomer(app, 'b@test.local')

      const res = await request(app)
        .post(ATTACH)
        .set({ ...customerHeaders(b), Cookie: `${b.cookie}; ${browserCookie(spun)}` })

      expect(res.status).toBe(200)
      expect(res.body.data).toBeNull()
    })
  })
})
