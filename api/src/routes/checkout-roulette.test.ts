import 'reflect-metadata'
import { randomBytes } from 'node:crypto'
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest'
import request from 'supertest'
import { GIFT_CARD_SLUG, GIFT_WRAP_SLUG } from '@ximi4ka-shop/shared/types/giftAddons'
import type { OrderStatus } from '@ximi4ka-shop/shared'
import type { RouletteTier } from '@ximi4ka-shop/shared/types/roulette'
import { AppDataSource } from '../config/dataSource.js'
import { createApp } from '../app.js'
import { Customer } from '../entities/Customer.js'
import { Order } from '../entities/Order.js'
import { OrderNotification } from '../entities/OrderNotification.js'
import { Product } from '../entities/Product.js'
import { ProductCategory } from '../entities/ProductCategory.js'
import { RouletteSpin } from '../entities/RouletteSpin.js'
import { setCdekClientForTests } from '../lib/cdek/index.js'
import { clearCdekLocationCache } from '../lib/cdek/locations.js'
import { setMailerForTests } from '../lib/mail/mailer.js'
import { saveOrderWithStatusEvent } from '../lib/notifications/outbox.js'
import { applyPaymentStatus } from '../lib/payments/orderStatus.js'
import { phoneKey, phoneKeySql } from '../lib/roulette/claim.js'
import { setCdekWorkerStatusForTests } from '../lib/cdek/worker.js'
import { lockRouletteCustomer } from '../lib/roulette/visitorSpins.js'
import {
  customerHeaders,
  authHeaders,
  loginAsAdmin,
  loginAsCustomer,
  resetAccountTables,
  seedOrder,
  type CustomerAuth,
} from './testUtils.js'

// Приз рулетки в заказе вошедшего покупателя: товары от 3000 ₽ (после оптовых скидок,
// без добавок), спин не истёк и не использован, товар в наличии, один приз на номер
// телефона; две параллельные оплаты — приз в одном заказе. Неоплаченный заказ, который
// не оплатился или отменён, приз возвращает (V1/R1, R2); поздняя оплата такого заказа
// забирает приз снова или зовёт менеджера (R3).

const tbankFetchMock = vi.hoisted(() => vi.fn())
vi.mock('../lib/payments/tbankTransport.js', () => ({ tbankFetch: tbankFetchMock }))

const PHONE = '+79991234567'

/** Один номер в разной записи (M1): 10 цифр, 8 и 007 вместо +7, добавочный, BY. */
const PHONE_SPELLINGS: Array<[string, string]> = [
  ['9123456789', '79123456789'],
  ['+7 912 345 67 89', '79123456789'],
  ['8 (912) 345-67-89', '79123456789'],
  ['007 912 345 67 89', '79123456789'],
  ['+7 912 345-67-89 доб. 1', '79123456789'],
  ['+7 912 345-67-89 ДОБ 12', '79123456789'],
  ['+7 912 345 67 89 ext. 5', '79123456789'],
  ['+7 912 345 67 89 #5', '79123456789'],
  ['+375 29 123-45-67', '375291234567'],
  ['00375 29 123 45 67', '375291234567'],
  ['+375 (29) 123-45-67 доб. 4', '375291234567'],
  ['8 029 123', '8029123'],
]

async function seedProduct(overrides: Partial<Product> = {}): Promise<Product> {
  const repo = AppDataSource.getRepository(Product)
  return repo.save(
    repo.create({
      slug: `kit-${Math.random().toString(36).slice(2, 10)}`,
      name: 'Набор химика',
      sku: 'XIM-001',
      priceRub: 3000,
      weightG: 500,
      stockStatus: 'in_stock',
      isPublished: true,
      longDescriptionBlocks: [],
      translations: {},
      ...overrides,
    }),
  )
}

async function seedCategory(slug: string, products: Product[]): Promise<ProductCategory> {
  const repo = AppDataSource.getRepository(ProductCategory)
  return repo.save(repo.create({ slug, name: slug, translations: {}, products }))
}

const customerIdOf = async (email: string) =>
  (await AppDataSource.getRepository(Customer).findOneByOrFail({ email })).id

/** Спин аккаунта: выпал prize, живёт 7 дней (или expiresSql). */
async function seedSpin(
  customerId: string | null,
  prize: Product | null,
  opts: { tier?: RouletteTier; expiresSql?: string; claimedOrderId?: string } = {},
): Promise<RouletteSpin> {
  const tier = opts.tier ?? 'rare'
  const [{ id }] = (await AppDataSource.query(
    `INSERT INTO roulette_spins
       (visitor_token_hash, customer_id, ip_hash, tier, prize_product_id, reel, win_index,
        expires_at, claimed_order_id, claimed_at)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, 0, ${opts.expiresSql ?? "now() + interval '7 days'"},
             $7, CASE WHEN $7::uuid IS NULL THEN NULL ELSE now() END)
     RETURNING id`,
    [
      randomBytes(32).toString('hex'),
      customerId,
      randomBytes(32).toString('hex'),
      tier,
      prize?.id ?? null,
      JSON.stringify([
        { slug: prize?.slug ?? 'x', name: prize?.name ?? 'x', imageUrl: null, tier },
      ]),
      opts.claimedOrderId ?? null,
    ],
  )) as { id: string }[]
  return spinById(id)
}

const spinById = (id: string) => AppDataSource.getRepository(RouletteSpin).findOneByOrFail({ id })

function body(
  lines: Array<[Product, number]>,
  extra: { phone?: string; email?: string; courier?: boolean } = {},
) {
  return {
    items: lines.map(([p, quantity]) => ({ productId: p.id, quantity })),
    customer: {
      name: 'Иван Иванов',
      phone: extra.phone ?? PHONE,
      email: extra.email ?? 'ivan@example.com',
    },
    delivery: extra.courier
      ? { method: 'cdek_courier', address: 'Москва, ул. Тверская, 1, кв. 5' }
      : {
          method: 'cdek_pvz',
          cityCode: 44,
          deliveryPointCode: 'MSK123',
          address: 'Москва, ул. Ленина, 1',
        },
  }
}

function loadOrder(orderNumber: string): Promise<Order> {
  return AppDataSource.getRepository(Order).findOneOrFail({
    where: { orderNumber },
    relations: { items: true },
  })
}

const prizeLines = (order: Order) => order.items.filter((i) => i.giftSource === 'roulette')

async function prizeLinesCount(): Promise<number> {
  const [{ n }] = (await AppDataSource.query(
    `SELECT count(*)::int AS n FROM order_items WHERE gift_source = 'roulette'`,
  )) as { n: number }[]
  return n
}

const alerts = (orderId: string) =>
  AppDataSource.getRepository(OrderNotification).findBy({
    orderId,
    eventKey: 'roulette:double_prize',
  })

/** Ждёт, пока n чужих pg_advisory_xact_lock этой базы встанут в очередь за занятым замком. */
async function waitForAdvisoryWaiters(n: number): Promise<void> {
  for (let i = 0; i < 400; i++) {
    const [{ waiting }] = (await AppDataSource.query(
      `SELECT count(*)::int AS waiting FROM pg_locks
        WHERE locktype = 'advisory' AND NOT granted
          AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`,
    )) as { waiting: number }[]
    if (waiting >= n) return
    await new Promise((r) => setTimeout(r, 10))
  }
  throw new Error(`waitForAdvisoryWaiters: не дождались ${n} ожидающих`)
}

/** Смена статуса тем же путём, что вебхук/админка: writeOrderStatusEvent в транзакции. */
async function moveOrder(orderId: string, to: OrderStatus): Promise<Order> {
  const order = await AppDataSource.getRepository(Order).findOneByOrFail({ id: orderId })
  const from = order.status
  if (to === 'paid' || to === 'failed') {
    expect(applyPaymentStatus(order, to, 'tbank')).toBe(true)
  } else {
    order.status = to
  }
  return saveOrderWithStatusEvent(order, from)
}

// Список пунктов города 44 для проверки ПВЗ; калькулятор «не отвечает» — цена фиксированная.
function stubCdek(post = vi.fn().mockRejectedValue(new Error('offline'))) {
  setCdekClientForTests({
    get: vi.fn(async (path: string) =>
      path === '/deliverypoints'
        ? [
            {
              code: 'MSK123',
              name: 'MSK123, Москва',
              work_time: 'Пн-Пт 10:00-20:00',
              location: { address: 'ул. Ленина, 1', longitude: 37.6, latitude: 55.7 },
            },
          ]
        : [{ code: 44, city: 'Москва', longitude: 37.6176, latitude: 55.7558 }],
    ),
    post,
    raw: vi.fn(),
  })
  return post
}

describe('phoneKey', () => {
  it('phoneKey: «+7 (999) 123-45-67», «89991234567», «+79991234567» → 79991234567', () => {
    expect(phoneKey('+7 (999) 123-45-67')).toBe('79991234567')
    expect(phoneKey('89991234567')).toBe('79991234567')
    expect(phoneKey('+79991234567')).toBe('79991234567')
  })

  it('восьмёрку меняет только у 11 цифр; чужие номера — просто цифры', () => {
    expect(phoneKey('+375 (29) 123-45-67')).toBe('375291234567')
    expect(phoneKey('8 029 123')).toBe('8029123')
  })

  it.each(PHONE_SPELLINGS)('«%s» → %s', (raw, key) => {
    expect(phoneKey(raw)).toBe(key)
  })
})

describe('POST /api/checkout: приз рулетки', () => {
  let app: ReturnType<typeof createApp>
  let auth: CustomerAuth
  let customerId: string
  let kit: Product
  let prize: Product

  beforeAll(async () => {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize()
  })
  afterAll(async () => {
    if (AppDataSource.isInitialized) await AppDataSource.destroy()
  })
  beforeEach(async () => {
    // Все запросы — с 127.0.0.1: спины прошлых тестов чистим явно (R12).
    await AppDataSource.query('TRUNCATE roulette_spins')
    await resetAccountTables()
    await AppDataSource.query('TRUNCATE products, product_categories RESTART IDENTITY CASCADE')
    stubCdek()
    // Свежее приложение: лимит заказов и входов живёт в его памяти.
    app = createApp()
    auth = await loginAsCustomer(app, 'buyer@test.local')
    customerId = await customerIdOf('buyer@test.local')
    kit = await seedProduct({ priceRub: 3000, weightG: 500 })
    prize = await seedProduct({
      slug: 'tri-kisloti',
      name: 'Три кислоты',
      sku: 'TRI-1',
      priceRub: 590,
      weightG: 300,
    })
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    tbankFetchMock.mockReset()
    setMailerForTests(null)
    setCdekClientForTests(null)
    clearCdekLocationCache()
  })

  const checkout = (
    who: CustomerAuth | null,
    lines: Array<[Product, number]> = [[kit, 1]],
    extra: Parameters<typeof body>[1] = {},
  ) => {
    const req = request(app).post('/api/checkout')
    if (who) req.set(customerHeaders(who))
    return req.send(body(lines, extra))
  }

  it('вошедший, спин активен, товары 3000 ₽ — строка приза 0 ₽ с rouletteTier, спин claimed этим заказом, roulette=applied', async () => {
    const spin = await seedSpin(customerId, prize, { tier: 'rare' })

    const res = await checkout(auth)

    expect(res.status).toBe(201)
    expect(res.body.data.roulette).toBe('applied')
    // имя приза — из снимка строки заказа, для строки на странице заказа
    expect(res.body.data.rouletteName).toBe('Три кислоты')
    const order = await loadOrder(res.body.data.orderNumber)
    const [prizeLine] = prizeLines(order)
    expect(prizeLines(order)).toHaveLength(1)
    expect(prizeLine).toMatchObject({
      productId: prize.id,
      isGift: true,
      giftSource: 'roulette',
      unitPriceRub: 0,
      lineTotalRub: 0,
      quantity: 1,
    })
    expect(prizeLine.productSnapshot).toEqual({
      name: 'Три кислоты',
      sku: 'TRI-1',
      priceRub: 590,
      rouletteTier: 'rare',
    })
    expect(prizeLine.productSnapshot.rouletteTier).toBe(spin.tier)
    const spinAfter = await spinById(spin.id)
    expect(spinAfter.claimedOrderId).toBe(order.id)
    expect(spinAfter.claimedAt).toBeInstanceOf(Date)
    expect(order.deliveryAddress.packages!.flatMap((p) => p.items)).toContainEqual({
      productId: prize.id,
      quantity: 1,
    })
  })

  // С 10.12.2026 к заказу — что-то одно: приз рулетки или реактив на выбор.
  describe('приз рулетки или подарок на выбор — одно из двух', () => {
    const seedGift = () =>
      seedProduct({ slug: 'iodat-kaliya', name: 'Йодат калия', priceRub: 249, weightG: 100 })
    const giftLines = (order: Order) => order.items.filter((i) => i.giftSource === 'threshold')
    const sentIds = (order: Order) =>
      order.deliveryAddress.packages!.flatMap((p) => p.items.map((i) => i.productId))

    it('выбор не передан — приз в заказе, подарок не кладётся', async () => {
      const gift = await seedGift()
      const spin = await seedSpin(customerId, prize)

      const res = await request(app)
        .post('/api/checkout')
        .set(customerHeaders(auth))
        .send({ ...body([[kit, 1]]), giftProductId: gift.id })

      expect(res.status).toBe(201)
      expect(res.body.data.roulette).toBe('applied')
      const order = await loadOrder(res.body.data.orderNumber)
      expect(prizeLines(order)).toHaveLength(1)
      expect(giftLines(order)).toEqual([])
      expect(sentIds(order)).toContain(prize.id)
      expect(sentIds(order)).not.toContain(gift.id)
      expect((await spinById(spin.id)).claimedOrderId).toBe(order.id)
    })

    it('giftChoice=roulette — то же: приз, без подарка', async () => {
      const gift = await seedGift()
      await seedSpin(customerId, prize)

      const res = await request(app)
        .post('/api/checkout')
        .set(customerHeaders(auth))
        .send({ ...body([[kit, 1]]), giftProductId: gift.id, giftChoice: 'roulette' })

      expect(res.status).toBe(201)
      const order = await loadOrder(res.body.data.orderNumber)
      expect(prizeLines(order)).toHaveLength(1)
      expect(giftLines(order)).toEqual([])
    })

    it('giftChoice=gift — подарок в заказе, приза нет, спин свободен до своего срока', async () => {
      const gift = await seedGift()
      const spin = await seedSpin(customerId, prize)

      const res = await request(app)
        .post('/api/checkout')
        .set(customerHeaders(auth))
        .send({ ...body([[kit, 1]]), giftProductId: gift.id, giftChoice: 'gift' })

      expect(res.status).toBe(201)
      expect(res.body.data).not.toHaveProperty('roulette')
      const order = await loadOrder(res.body.data.orderNumber)
      expect(prizeLines(order)).toEqual([])
      expect(giftLines(order).map((i) => i.productId)).toEqual([gift.id])
      expect(sentIds(order)).toContain(gift.id)
      expect(sentIds(order)).not.toContain(prize.id)
      expect((await spinById(spin.id)).claimedOrderId).toBeNull()

      // Следующий заказ того же покупателя забирает сохранённый приз.
      const next = await checkout(auth)
      expect(next.body.data.roulette).toBe('applied')
    })

    it('giftChoice=gift, но подарок недоступен (не из списка) — приз всё равно в заказе', async () => {
      await seedSpin(customerId, prize)

      const res = await request(app)
        .post('/api/checkout')
        .set(customerHeaders(auth))
        .send({ ...body([[kit, 1]]), giftProductId: kit.id, giftChoice: 'gift' })

      expect(res.status).toBe(201)
      expect(res.body.data.roulette).toBe('applied')
      const order = await loadOrder(res.body.data.orderNumber)
      expect(prizeLines(order)).toHaveLength(1)
      expect(giftLines(order)).toEqual([])
    })

    it('приз не достался заказу (phone_used) — остаётся подарок', async () => {
      const gift = await seedGift()
      const other = await AppDataSource.getRepository(Customer).save({ email: 'other@test.local' })
      const otherOrder = await seedOrder({ customerId: other.id, customerPhone: '89991234567' })
      await seedSpin(other.id, prize, { claimedOrderId: otherOrder.id })
      await seedSpin(customerId, prize)

      const res = await request(app)
        .post('/api/checkout')
        .set(customerHeaders(auth))
        .send({ ...body([[kit, 1]], { phone: '+79991234567' }), giftProductId: gift.id })

      expect(res.status).toBe(201)
      expect(res.body.data.roulette).toBe('phone_used')
      const order = await loadOrder(res.body.data.orderNumber)
      expect(prizeLines(order)).toEqual([])
      expect(giftLines(order).map((i) => i.productId)).toEqual([gift.id])
      expect(sentIds(order)).toContain(gift.id)
    })

    it('без спина подарок кладётся и с giftChoice=roulette', async () => {
      const gift = await seedGift()

      const res = await request(app)
        .post('/api/checkout')
        .set(customerHeaders(auth))
        .send({ ...body([[kit, 1]]), giftProductId: gift.id, giftChoice: 'roulette' })

      expect(res.status).toBe(201)
      const order = await loadOrder(res.body.data.orderNumber)
      expect(giftLines(order).map((i) => i.productId)).toEqual([gift.id])
    })

    it('битое значение giftChoice — как «не передан»', async () => {
      const gift = await seedGift()
      await seedSpin(customerId, prize)

      const res = await request(app)
        .post('/api/checkout')
        .set(customerHeaders(auth))
        .send({ ...body([[kit, 1]]), giftProductId: gift.id, giftChoice: 'both' })

      expect(res.status).toBe(201)
      const order = await loadOrder(res.body.data.orderNumber)
      expect(prizeLines(order)).toHaveLength(1)
      expect(giftLines(order)).toEqual([])
    })
  })

  it('приз не меняет сумму заказа и доставку (totalRub и shippingRub как без спина)', async () => {
    // Курьер ниже 5000 ₽ — цену считает калькулятор: видно, с каким весом его спросили.
    const post = stubCdek(vi.fn().mockResolvedValue({ total_sum: 413 }))
    const plain = await checkout(auth, [[kit, 1]], { courier: true })
    expect(plain.status).toBe(201)
    expect(plain.body.data).not.toHaveProperty('roulette')
    const withoutSpin = await loadOrder(plain.body.data.orderNumber)

    await seedSpin(customerId, prize)
    const res = await checkout(auth, [[kit, 1]], { courier: true })
    expect(res.status).toBe(201)
    expect(res.body.data.roulette).toBe('applied')
    const withPrize = await loadOrder(res.body.data.orderNumber)

    expect(withPrize.shippingRub).toBe(413)
    expect(withPrize.shippingRub).toBe(withoutSpin.shippingRub)
    expect(withPrize.totalRub).toBe(withoutSpin.totalRub)
    expect(withPrize.subtotalRub).toBe(withoutSpin.subtotalRub)
    // Калькулятор оба раза спросили про одну и ту же посылку — без веса приза.
    expect(post.mock.calls).toHaveLength(2)
    expect(post.mock.calls[1][1].packages).toEqual(post.mock.calls[0][1].packages)
    // А в местах для СДЭК приз есть.
    const sentWeight = (o: Order) => o.deliveryAddress.packages!.reduce((s, p) => s + p.weightG, 0)
    expect(sentWeight(withPrize)).toBeGreaterThan(sentWeight(withoutSpin))
  })

  it('месяц платформы: неопубликованный приз применяется, в снимке digital, в местах для СДЭК его нет', async () => {
    const learn = await seedProduct({
      slug: 'learn-platform-month',
      name: 'Месяц полного доступа к обучающей платформе',
      sku: 'LEARN1M',
      priceRub: 990,
      weightG: 0,
      looseUnits: 0,
      isPublished: false,
    })
    const plain = await checkout(auth)
    expect(plain.status).toBe(201)
    const withoutPrize = await loadOrder(plain.body.data.orderNumber)
    await seedSpin(customerId, learn, { tier: 'rare' })

    const res = await checkout(auth)

    expect(res.status).toBe(201)
    expect(res.body.data.roulette).toBe('applied')
    const order = await loadOrder(res.body.data.orderNumber)
    const [prizeLine] = prizeLines(order)
    expect(prizeLine).toMatchObject({ productId: learn.id, unitPriceRub: 0, isGift: true })
    expect(prizeLine.productSnapshot).toEqual({
      name: 'Месяц полного доступа к обучающей платформе',
      sku: 'LEARN1M',
      priceRub: 990,
      rouletteTier: 'rare',
      digital: true,
    })
    const sent = order.deliveryAddress.packages!.flatMap((p) => p.items.map((i) => i.productId))
    expect(sent).not.toContain(learn.id)
    expect(order.deliveryAddress.packages).toEqual(withoutPrize.deliveryAddress.packages)
    expect(order.totalRub).toBe(withoutPrize.totalRub)
  })

  it('неопубликованный физический товар приза — out_of_stock', async () => {
    const spin = await seedSpin(customerId, prize)
    await AppDataSource.getRepository(Product).update(prize.id, { isPublished: false })

    const res = await checkout(auth)

    expect(res.body.data.roulette).toBe('out_of_stock')
    expect((await spinById(spin.id)).claimedOrderId).toBeNull()
  })

  it('товары 2999 ₽ — без приза, below_threshold, спин не использован', async () => {
    const cheap = await seedProduct({ priceRub: 2999 })
    const spin = await seedSpin(customerId, prize)

    const res = await checkout(auth, [[cheap, 1]])

    expect(res.status).toBe(201)
    expect(res.body.data.roulette).toBe('below_threshold')
    expect(res.body.data).not.toHaveProperty('rouletteName')
    const order = await loadOrder(res.body.data.orderNumber)
    expect(prizeLines(order)).toEqual([])
    expect((await spinById(spin.id)).claimedOrderId).toBeNull()
    expect(order.deliveryAddress.packages!.flatMap((p) => p.items)).not.toContainEqual(
      expect.objectContaining({ productId: prize.id }),
    )
  })

  it('порог считается после оптовой скидки', async () => {
    const reagent = await seedProduct({ slug: 'copper-sulfate', priceRub: 300, sku: 'CU-1' })
    await seedCategory('reagents', [reagent])
    const spin = await seedSpin(customerId, prize)

    // 10 × 300 ₽ = 3000 ₽ до скидки, −20% оптом = 2400 ₽ — ниже порога.
    const res = await checkout(auth, [[reagent, 10]])

    expect(res.status).toBe(201)
    expect(res.body.data.roulette).toBe('below_threshold')
    const order = await loadOrder(res.body.data.orderNumber)
    expect(order.subtotalRub).toBe(3000)
    expect(order.discountRub).toBe(600)
    expect(prizeLines(order)).toEqual([])
    expect((await spinById(spin.id)).claimedOrderId).toBeNull()
  })

  it('добавки в порог не входят: товары 2800 ₽ + открытка и упаковка 250 ₽ — без приза', async () => {
    const goods = await seedProduct({ priceRub: 2800 })
    const card = await seedProduct({
      slug: GIFT_CARD_SLUG,
      name: 'Открытка',
      sku: 'CARD26',
      priceRub: 50,
      isAddon: true,
    })
    const wrap = await seedProduct({
      slug: GIFT_WRAP_SLUG,
      name: 'Упаковка',
      sku: 'WRAP26',
      priceRub: 200,
      isAddon: true,
    })
    const spin = await seedSpin(customerId, prize)

    // Сумма строк 3050 ₽ — выше порога, но товаров только на 2800 ₽.
    const res = await checkout(auth, [
      [goods, 1],
      [card, 1],
      [wrap, 1],
    ])

    expect(res.status).toBe(201)
    expect(res.body.data.roulette).toBe('below_threshold')
    const order = await loadOrder(res.body.data.orderNumber)
    expect(order.subtotalRub).toBe(2800 + 250)
    expect(order.discountRub).toBe(0)
    expect(prizeLines(order)).toEqual([])
    expect((await spinById(spin.id)).claimedOrderId).toBeNull()
  })

  it('промокод порог не двигает: 3000 ₽ после оптовой скидки — приз есть', async () => {
    await seedSpin(customerId, prize)
    const res = await request(app)
      .post('/api/checkout')
      .set(customerHeaders(auth))
      .send({ ...body([[kit, 1]]), promoCode: 'RENATA2026' })
    expect(res.status).toBe(201)
    expect(res.body.data.roulette).toBe('applied')
  })

  it('гость с почтой аккаунта — без приза и без поля roulette', async () => {
    const spin = await seedSpin(customerId, prize)

    const res = await checkout(null, [[kit, 1]], { email: 'buyer@test.local' })

    expect(res.status).toBe(201)
    expect(res.body.data).not.toHaveProperty('roulette')
    const order = await loadOrder(res.body.data.orderNumber)
    expect(order.customerId).toBe(customerId)
    expect(prizeLines(order)).toEqual([])
    expect((await spinById(spin.id)).claimedOrderId).toBeNull()
  })

  it('вошедший без спина — поля roulette нет', async () => {
    const res = await checkout(auth)
    expect(res.status).toBe(201)
    expect(res.body.data).not.toHaveProperty('roulette')
    expect(await prizeLinesCount()).toBe(0)
  })

  it('спин истёк (expires_at = now() - 1 мин) — expired', async () => {
    const spin = await seedSpin(customerId, prize, { expiresSql: "now() - interval '1 minute'" })

    const res = await checkout(auth)

    expect(res.status).toBe(201)
    expect(res.body.data.roulette).toBe('expired')
    expect(prizeLines(await loadOrder(res.body.data.orderNumber))).toEqual([])
    expect((await spinById(spin.id)).claimedOrderId).toBeNull()
  })

  it('спин истёк, а товары ниже порога — сначала срок: expired', async () => {
    const cheap = await seedProduct({ priceRub: 100 })
    await seedSpin(customerId, prize, { expiresSql: "now() - interval '1 minute'" })
    const res = await checkout(auth, [[cheap, 1]])
    expect(res.body.data.roulette).toBe('expired')
  })

  it.each<[string, Partial<Product>]>([
    ['снят с наличия', { stockStatus: 'out_of_stock' }],
    ['снят с публикации', { isPublished: false }],
    ['стал добавкой', { isAddon: true }],
  ])('товар приза %s — out_of_stock, спин не использован', async (_, change) => {
    await AppDataSource.getRepository(Product).update({ id: prize.id }, change)
    const spin = await seedSpin(customerId, prize)

    const res = await checkout(auth)

    expect(res.status).toBe(201)
    expect(res.body.data.roulette).toBe('out_of_stock')
    expect(prizeLines(await loadOrder(res.body.data.orderNumber))).toEqual([])
    expect((await spinById(spin.id)).claimedOrderId).toBeNull()
  })

  it('товар приза удалён — out_of_stock', async () => {
    const spin = await seedSpin(customerId, prize)
    await AppDataSource.getRepository(Product).softDelete({ id: prize.id })

    const res = await checkout(auth)

    expect(res.body.data.roulette).toBe('out_of_stock')
    expect((await spinById(spin.id)).claimedOrderId).toBeNull()
  })

  it('тот же телефон в другой записи уже получал приз — phone_used, спин не использован', async () => {
    const other = await AppDataSource.getRepository(Customer).save({ email: 'other@test.local' })
    const otherOrder = await seedOrder({ customerId: other.id, customerPhone: '89991234567' })
    await seedSpin(other.id, prize, { claimedOrderId: otherOrder.id })
    const spin = await seedSpin(customerId, prize)

    const res = await checkout(auth, [[kit, 1]], { phone: '+7 (999) 123-45-67' })

    expect(res.status).toBe(201)
    expect(res.body.data.roulette).toBe('phone_used')
    expect(prizeLines(await loadOrder(res.body.data.orderNumber))).toEqual([])
    expect((await spinById(spin.id)).claimedOrderId).toBeNull()
  })

  it('номер в заказе записан 10 цифрами с добавочным — тот же телефон: phone_used', async () => {
    const other = await AppDataSource.getRepository(Customer).save({ email: 'other@test.local' })
    const otherOrder = await seedOrder({
      customerId: other.id,
      customerPhone: '999 123-45-67 доб. 7',
    })
    await seedSpin(other.id, prize, { claimedOrderId: otherOrder.id })
    const spin = await seedSpin(customerId, prize)

    const res = await checkout(auth, [[kit, 1]], { phone: '+7 (999) 123-45-67' })

    expect(res.body.data.roulette).toBe('phone_used')
    expect((await spinById(spin.id)).claimedOrderId).toBeNull()
  })

  it('ключ телефона в SQL совпадает с phoneKey для всех записей номера', async () => {
    for (const [raw] of PHONE_SPELLINGS) {
      const [{ k }] = (await AppDataSource.query(`SELECT ${phoneKeySql('$1::text')} AS k`, [
        raw,
      ])) as { k: string }[]
      expect(k, raw).toBe(phoneKey(raw))
    }
  })

  it('другой номер — приз применяется, хотя у соседа приз уже есть', async () => {
    const other = await AppDataSource.getRepository(Customer).save({ email: 'other@test.local' })
    const otherOrder = await seedOrder({ customerId: other.id, customerPhone: '89990000000' })
    await seedSpin(other.id, prize, { claimedOrderId: otherOrder.id })
    await seedSpin(customerId, prize)

    const res = await checkout(auth)

    expect(res.body.data.roulette).toBe('applied')
  })

  it('повтор с тем же Idempotency-Key отвечает как первый: applied, без второй строки', async () => {
    await seedSpin(customerId, prize)
    const send = () =>
      request(app)
        .post('/api/checkout')
        .set(customerHeaders(auth))
        .set('Idempotency-Key', 'roulette-retry-1')
        .send(body([[kit, 1]]))

    const first = await send()
    const retry = await send()

    expect(first.status).toBe(201)
    expect(retry.status).toBe(200)
    expect(retry.body.data.orderNumber).toBe(first.body.data.orderNumber)
    expect(first.body.data.roulette).toBe('applied')
    expect(retry.body.data.roulette).toBe('applied')
    // имя приза в повторе — из строки приза заказа, даже если товар переименовали
    await AppDataSource.getRepository(Product).update(prize.id, { name: 'Новое имя' })
    const again = await send()
    expect(first.body.data.rouletteName).toBe('Три кислоты')
    expect(retry.body.data.rouletteName).toBe('Три кислоты')
    expect(again.body.data.rouletteName).toBe('Три кислоты')
    expect(await prizeLinesCount()).toBe(1)
  })

  it('повтор заказа без приза — поля roulette нет', async () => {
    const cheap = await seedProduct({ priceRub: 100 })
    await seedSpin(customerId, prize)
    const send = () =>
      request(app)
        .post('/api/checkout')
        .set(customerHeaders(auth))
        .set('Idempotency-Key', 'roulette-retry-2')
        .send(body([[cheap, 1]]))

    expect((await send()).body.data.roulette).toBe('below_threshold')
    const retry = await send()
    expect(retry.status).toBe(200)
    expect(retry.body.data).not.toHaveProperty('roulette')
  })

  it('второй заказ после применённого — приза нет, поля roulette нет', async () => {
    await seedSpin(customerId, prize)
    const first = await checkout(auth)
    expect(first.body.data.roulette).toBe('applied')

    const second = await checkout(auth)

    expect(second.status).toBe(201)
    expect(second.body.data).not.toHaveProperty('roulette')
    expect(prizeLines(await loadOrder(second.body.data.orderNumber))).toEqual([])
    expect(await prizeLinesCount()).toBe(1)
  })

  it('две параллельные оплаты — приз в одном заказе', async () => {
    const spin = await seedSpin(customerId, prize)

    const [a, b] = await Promise.all([checkout(auth), checkout(auth)]) // без Idempotency-Key

    expect([a.status, b.status]).toEqual([201, 201])
    expect(await prizeLinesCount()).toBe(1)
    const outcomes = [a.body.data.roulette, b.body.data.roulette]
    expect(outcomes.filter((o) => o === 'applied')).toHaveLength(1)
    const winner = a.body.data.roulette === 'applied' ? a : b
    const winnerOrder = await loadOrder(winner.body.data.orderNumber)
    expect((await spinById(spin.id)).claimedOrderId).toBe(winnerOrder.id)
    expect(prizeLines(winnerOrder)).toHaveLength(1)
  })

  it('оба чекаута прошли проверку до транзакции — второй получает claimed', async () => {
    const spin = await seedSpin(customerId, prize)
    // Держим замок аккаунта: оба запроса уже нашли свободный спин и ждут его в транзакции.
    const holder = AppDataSource.createQueryRunner()
    await holder.connect()
    await holder.startTransaction()
    let both!: Promise<request.Response[]>
    try {
      await lockRouletteCustomer(holder.manager, customerId)
      both = Promise.all([checkout(auth), checkout(auth)])
      await waitForAdvisoryWaiters(2)
    } finally {
      await holder.commitTransaction()
      await holder.release()
    }
    const [a, b] = await both

    expect([a.status, b.status]).toEqual([201, 201])
    expect([a.body.data.roulette, b.body.data.roulette].sort()).toEqual(['applied', 'claimed'])
    expect(await prizeLinesCount()).toBe(1)
    const winner = a.body.data.roulette === 'applied' ? a : b
    expect((await spinById(spin.id)).claimedOrderId).toBe(
      (await loadOrder(winner.body.data.orderNumber)).id,
    )
  })

  it('чек Т-Кассы сходится с суммой заказа при строке приза', async () => {
    vi.stubEnv('PAYMENT_PROVIDER', 'tbank')
    vi.stubEnv('TBANK_TERMINAL_KEY', 'TestTerminal')
    vi.stubEnv('TBANK_PASSWORD', 'secret')
    tbankFetchMock.mockImplementation(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ Success: true, PaymentId: 77, PaymentURL: 'https://pay/77' }),
    }))
    await seedSpin(customerId, prize)

    const res = await checkout(auth)

    expect(res.status).toBe(201)
    expect(res.body.data.roulette).toBe('applied')
    const order = await loadOrder(res.body.data.orderNumber)
    expect(prizeLines(order)).toHaveLength(1)
    const sent = JSON.parse(
      (tbankFetchMock.mock.calls[0] as unknown as [URL, RequestInit])[1].body as string,
    ) as { Amount: number; Receipt: { Items: Array<{ Name: string; Amount: number }> } }
    expect(sent.Amount).toBe(order.totalRub * 100)
    expect(sent.Receipt.Items.reduce((s, i) => s + i.Amount, 0)).toBe(sent.Amount)
    expect(sent.Receipt.Items.map((i) => i.Name)).not.toContain('Три кислоты')
  })

  describe('возврат приза неоплаченным заказом (V1, R1, R2, R4)', () => {
    async function placeWithPrize(): Promise<{ order: Order; spin: RouletteSpin }> {
      const spin = await seedSpin(customerId, prize)
      const res = await checkout(auth)
      expect(res.body.data.roulette).toBe('applied')
      return { order: await loadOrder(res.body.data.orderNumber), spin }
    }

    it.each<OrderStatus>(['failed', 'cancelled'])(
      'pending → %s: приз освобождается, следующий заказ на тот же телефон снова его получает',
      async (status) => {
        const { order, spin } = await placeWithPrize()

        await moveOrder(order.id, status)

        const released = await spinById(spin.id)
        expect(released.claimedOrderId).toBeNull()
        expect(released.claimedAt).toBeNull()
        expect(released.expiresAt.getTime()).toBe(spin.expiresAt.getTime())
        // Строка приза в отменённом заказе остаётся — телефон она не занимает (R4).
        expect(prizeLines(await loadOrder(order.orderNumber))).toHaveLength(1)

        const again = await checkout(auth)
        expect(again.body.data.roulette).toBe('applied')
        const next = await loadOrder(again.body.data.orderNumber)
        expect((await spinById(spin.id)).claimedOrderId).toBe(next.id)
      },
    )

    it.each<OrderStatus>(['paid', 'shipped', 'delivered'])(
      '%s → cancelled: приз не возвращается — он мог уехать в посылке (R2)',
      async (paidStatus) => {
        const { order, spin } = await placeWithPrize()
        await AppDataSource.getRepository(Order).update(
          { id: order.id },
          { status: paidStatus, paidAt: new Date() },
        )

        await moveOrder(order.id, 'cancelled')

        expect((await spinById(spin.id)).claimedOrderId).toBe(order.id)
        const again = await checkout(auth)
        expect(again.body.data).not.toHaveProperty('roulette')
      },
    )

    it('pending → paid приз не трогает', async () => {
      const { order, spin } = await placeWithPrize()
      await moveOrder(order.id, 'paid')
      expect((await spinById(spin.id)).claimedOrderId).toBe(order.id)
      expect(await alerts(order.id)).toEqual([])
    })

    it('спин без аккаунта (проигравший при слиянии) не возвращается, а гаснет', async () => {
      const order = await seedOrder({ customerPhone: PHONE })
      const spin = await seedSpin(null, prize, { claimedOrderId: order.id })

      await moveOrder(order.id, 'failed')

      const after = await spinById(spin.id)
      expect(after.claimedOrderId).toBeNull()
      expect(after.customerId).toBeNull()
      expect(after.expiresAt.getTime()).toBeLessThanOrEqual(Date.now())
    })
  })

  describe('поздняя оплата заказа, вернувшего приз (R3)', () => {
    async function releasedOrder(): Promise<{ order: Order; spin: RouletteSpin }> {
      const spin = await seedSpin(customerId, prize)
      const res = await checkout(auth)
      expect(res.body.data.roulette).toBe('applied')
      const order = await loadOrder(res.body.data.orderNumber)
      await moveOrder(order.id, 'failed')
      expect((await spinById(spin.id)).claimedOrderId).toBeNull()
      return { order, spin }
    }

    it.each<OrderStatus>(['failed', 'cancelled'])(
      'из %s спин свободен и жив — заказ забирает приз снова, сигнала нет',
      async (status) => {
        const spin = await seedSpin(customerId, prize)
        const res = await checkout(auth)
        const order = await loadOrder(res.body.data.orderNumber)
        await moveOrder(order.id, status)

        await moveOrder(order.id, 'paid')

        expect((await spinById(spin.id)).claimedOrderId).toBe(order.id)
        expect(await alerts(order.id)).toEqual([])
      },
    )

    const shipmentsOf = (orderId: string) =>
      AppDataSource.query(`SELECT state FROM cdek_shipments WHERE order_id = $1`, [
        orderId,
      ]) as Promise<{ state: string }[]>

    it('второй приз (M3): заказ не уходит в СДЭК сам, карточка status:paid уходит; «Создать в СДЭК» в админке ставит его в очередь', async () => {
      vi.stubEnv('CDEK_ORDERS_ENABLED', 'true')
      const { order } = await releasedOrder()
      expect((await checkout(auth)).body.data.roulette).toBe('applied')

      await moveOrder(order.id, 'paid')

      expect((await alerts(order.id)).map((a) => a.channel)).toEqual(['telegram'])
      expect(await shipmentsOf(order.id)).toEqual([])
      const paidCard = await AppDataSource.getRepository(OrderNotification).findBy({
        orderId: order.id,
        eventKey: 'status:paid',
      })
      expect(paidCard.map((n) => n.channel).sort()).toEqual(['sheets', 'telegram'])

      setCdekWorkerStatusForTests({ running: true, problem: null })
      try {
        const admin = await loginAsAdmin(app)
        const res = await request(app)
          .post(`/api/admin/orders/${order.id}/cdek/retry`)
          .set(authHeaders(admin))
        expect(res.status).toBe(200)
        expect(await shipmentsOf(order.id)).toEqual([{ state: 'queued' }])
      } finally {
        setCdekWorkerStatusForTests({ running: false, problem: null })
      }
    })

    it('приз забран снова без второго приза — заказ уходит в СДЭК как обычно', async () => {
      vi.stubEnv('CDEK_ORDERS_ENABLED', 'true')
      const { order } = await releasedOrder()

      await moveOrder(order.id, 'paid')

      expect(await alerts(order.id)).toEqual([])
      expect(await shipmentsOf(order.id)).toEqual([{ state: 'queued' }])
    })

    it('приз уже ушёл в другой заказ — сигнал менеджеру roulette:double_prize, строка приза остаётся', async () => {
      const { order, spin } = await releasedOrder()
      const again = await checkout(auth)
      expect(again.body.data.roulette).toBe('applied')
      const next = await loadOrder(again.body.data.orderNumber)

      await moveOrder(order.id, 'paid')

      expect((await spinById(spin.id)).claimedOrderId).toBe(next.id)
      expect((await alerts(order.id)).map((a) => a.channel)).toEqual(['telegram'])
      expect(prizeLines(await loadOrder(order.orderNumber))).toHaveLength(1)
    })

    it('номер тем временем получил приз в чужом аккаунте — заказ всё равно забирает свой спин и зовёт менеджера', async () => {
      // A (телефон P): O1 с призом не оплатился — приз вернулся.
      const { order, spin } = await releasedOrder()
      // B с тем же P забирает свой приз: заказ A приз больше не держит (R4).
      const authB = await loginAsCustomer(app, 'b@test.local')
      const spinB = await seedSpin(await customerIdOf('b@test.local'), prize)
      const orderB = await checkout(authB)
      expect(orderB.body.data.roulette).toBe('applied')

      // O1 всё же оплачен: спин A свободен и жив — O1 его забирает, а номер занят — сигнал.
      await moveOrder(order.id, 'paid')

      expect((await spinById(spin.id)).claimedOrderId).toBe(order.id)
      expect((await spinById(spinB.id)).claimedOrderId).toBe(
        (await loadOrder(orderB.body.data.orderNumber)).id,
      )
      expect((await alerts(order.id)).map((a) => a.channel)).toEqual(['telegram'])
      expect(prizeLines(await loadOrder(order.orderNumber))).toHaveLength(1)

      // У A свободного спина больше нет: заказ на другой номер — без второго приза.
      const o3 = await checkout(auth, [[kit, 1]], { phone: '+79990000000' })
      expect(o3.status).toBe(201)
      expect(o3.body.data).not.toHaveProperty('roulette')
      expect(prizeLines(await loadOrder(o3.body.data.orderNumber))).toEqual([])
      expect(await prizeLinesCount()).toBe(2) // O1 и заказ B
    })

    it('приз истёк, пока заказ был неоплачен — сигнал менеджеру', async () => {
      const { order, spin } = await releasedOrder()
      await AppDataSource.query(
        `UPDATE roulette_spins SET expires_at = now() - interval '1 minute' WHERE id = $1`,
        [spin.id],
      )

      await moveOrder(order.id, 'paid')

      expect((await spinById(spin.id)).claimedOrderId).toBeNull()
      expect((await alerts(order.id)).map((a) => a.channel)).toEqual(['telegram'])
    })

    it('заказ без строки приза — оплата после отказа ничего не трогает', async () => {
      const spin = await seedSpin(customerId, prize)
      const order = await seedOrder({ customerId, customerPhone: PHONE })
      await moveOrder(order.id, 'failed')

      await moveOrder(order.id, 'paid')

      expect((await spinById(spin.id)).claimedOrderId).toBeNull()
      expect(await alerts(order.id)).toEqual([])
    })
  })
})
