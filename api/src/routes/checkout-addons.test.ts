import 'reflect-metadata'
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest'
import request from 'supertest'
import { GIFT_CARD_SLUG, GIFT_WRAP_SLUG } from '@ximi4ka-shop/shared/types/giftAddons'
import { AppDataSource } from '../config/dataSource.js'
import { createApp } from '../app.js'
import { Order } from '../entities/Order.js'
import type { OrderItem } from '../entities/OrderItem.js'
import { Product } from '../entities/Product.js'
import { SiteSettings } from '../entities/SiteSettings.js'
import { setCdekClientForTests } from '../lib/cdek/index.js'
import { clearCdekLocationCache } from '../lib/cdek/locations.js'
import { setCoinsProgram } from './testUtils.js'

// Открытка (50 ₽) и подарочная упаковка (200 ₽) в заказе: строки и суммы заказа их
// включают, а порог подарка, бесплатная доставка, промокод и кэшбек считаются только
// по товарам. Вес добавок едет в местах заказа, но цену доставки не меняет.

const tbankFetchMock = vi.hoisted(() => vi.fn())
vi.mock('../lib/payments/tbankTransport.js', () => ({ tbankFetch: tbankFetchMock }))

type FetchFn = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>

async function seedProduct(overrides: Partial<Product> = {}): Promise<Product> {
  const repo = AppDataSource.getRepository(Product)
  return repo.save(
    repo.create({
      slug: `kit-${Math.random().toString(36).slice(2, 10)}`,
      name: 'Набор юного химика',
      sku: 'XIM-001',
      priceRub: 1000,
      stockStatus: 'in_stock',
      isPublished: true,
      longDescriptionBlocks: [],
      translations: {},
      ...overrides,
    }),
  )
}

const seedCard = (overrides: Partial<Product> = {}) =>
  seedProduct({
    slug: GIFT_CARD_SLUG,
    name: 'Открытка',
    sku: 'CARD26',
    priceRub: 50,
    isAddon: true,
    weightG: 20,
    shipBoxes: [],
    looseUnits: 1,
    ...overrides,
  })

const seedWrap = (overrides: Partial<Product> = {}) =>
  seedProduct({
    slug: GIFT_WRAP_SLUG,
    name: 'Подарочная упаковка',
    sku: 'WRAP26',
    priceRub: 200,
    isAddon: true,
    weightG: 150,
    shipBoxes: [],
    looseUnits: 1,
    ...overrides,
  })

function checkoutBody(lines: Array<[Product, number]>, extra: Record<string, unknown> = {}) {
  return {
    items: lines.map(([product, quantity]) => ({ productId: product.id, quantity })),
    customer: { name: 'Иван Иванов', phone: '+79001234567', email: 'ivan@example.com' },
    delivery: {
      method: 'cdek_pvz',
      cityCode: 44,
      deliveryPointCode: 'MSK123',
      address: 'Москва, ул. Ленина, 1',
    },
    ...extra,
  }
}

function cisBody(lines: Array<[Product, number]>, extra: Record<string, unknown> = {}) {
  return checkoutBody(lines, {
    customer: { name: 'Алесь Новик', phone: '+375291234567', email: 'ales@example.com' },
    delivery: {
      method: 'cdek_manual_cis',
      country: 'BY',
      city: 'Минск',
      address: 'ул. Ленина, 5, ПВЗ СДЭК',
    },
    ...extra,
  })
}

const items = (order: Order): OrderItem[] => order.items

const addonRows = (order: Order) => items(order).filter((i) => i.productSnapshot.isAddon)

const totalWeightG = (order: Order) =>
  (order.deliveryAddress.packages ?? []).reduce((sum, p) => sum + p.weightG, 0)

const setCloud = (over: Partial<SiteSettings> = {}) =>
  AppDataSource.getRepository(SiteSettings).save({
    id: 'default',
    cloudpaymentsEnabled: true,
    cloudpaymentsMode: 'live',
    cloudpaymentsSurchargePercent: 8,
    ...over,
  })

describe('POST /api/checkout: открытка и подарочная упаковка', () => {
  let app: ReturnType<typeof createApp>
  let p: Product
  let card: Product
  let wrap: Product

  beforeAll(async () => {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize()
  })
  afterAll(async () => {
    if (AppDataSource.isInitialized) await AppDataSource.destroy()
  })
  beforeEach(async () => {
    // Свежее приложение на каждый тест: лимит заказов считается в его памяти.
    app = createApp()
    await AppDataSource.query(
      'TRUNCATE orders, order_items, products, product_categories RESTART IDENTITY CASCADE',
    )
    p = await seedProduct({ priceRub: 1000, weightG: 50 })
    card = await seedCard()
    wrap = await seedWrap()
  })
  afterEach(async () => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    tbankFetchMock.mockReset()
    setCdekClientForTests(null)
    clearCdekLocationCache()
    await setCoinsProgram(false)
  })

  async function send(body: Record<string, unknown>) {
    return request(app).post('/api/checkout').send(body)
  }

  async function findOrder(orderNumber: string): Promise<Order> {
    return AppDataSource.getRepository(Order).findOneOrFail({
      where: { orderNumber },
      relations: { items: true },
    })
  }

  // Заказ по ПВЗ в Москве (СДЭК в тестах «не отвечает» — ставка 350 ₽ до порога).
  async function place(
    lines: Array<[Product, number]>,
    extra: Record<string, unknown> = {},
  ): Promise<Order> {
    const res = await send(checkoutBody(lines, extra))
    expect(res.status).toBe(201)
    return findOrder(res.body.data.orderNumber)
  }

  it('строки и суммы: товар 1000 + открытка 50 + упаковка 200', async () => {
    const o = await place([
      [p, 1],
      [card, 1],
      [wrap, 1],
    ])
    expect(o.subtotalRub).toBe(1250)
    expect(o.discountRub).toBe(0)
    expect(o.shippingRub).toBe(350)
    expect(o.totalRub).toBe(1250 + o.shippingRub)
    expect(
      addonRows(o)
        .sort((a, b) => a.unitPriceRub - b.unitPriceRub)
        .map((i) => [i.unitPriceRub, i.lineTotalRub, i.isGift]),
    ).toEqual([
      [50, 50, false],
      [200, 200, false],
    ])
    const cardRow = items(o).find((i) => i.productId === card.id)!
    expect(cardRow.quantity).toBe(1)
    expect(cardRow.productSnapshot).toEqual({
      name: 'Открытка',
      sku: 'CARD26',
      priceRub: 50,
      isAddon: true,
    })
    // У товара метки добавки нет.
    const goodsRow = items(o).find((i) => i.productId === p.id)!
    expect(goodsRow.productSnapshot.isAddon).toBeUndefined()
    expect(goodsRow.lineTotalRub).toBe(1000)
  })

  it('2800 + упаковка: подарка нет, доставка платная', async () => {
    const p2800 = await seedProduct({ priceRub: 2800 })
    const giftReagent = await seedProduct({
      slug: 'iodat-kaliya',
      name: 'Йодат калия',
      priceRub: 249,
    })
    const o = await place(
      [
        [p2800, 1],
        [wrap, 1],
      ],
      { giftProductId: giftReagent.id },
    )
    expect(items(o).some((i) => i.isGift)).toBe(false)
    expect(o.shippingRub).toBeGreaterThan(0)
    expect(o.shippingRub).toBe(350)
    expect(o.subtotalRub).toBe(3000)
    expect(o.totalRub).toBe(3000 + 350)
  })

  it('3000 товаров + упаковка: подарок есть, доставка бесплатная — добавка не мешает', async () => {
    const p3000 = await seedProduct({ priceRub: 3000 })
    const giftReagent = await seedProduct({
      slug: 'iodat-kaliya',
      name: 'Йодат калия',
      priceRub: 249,
    })
    const o = await place(
      [
        [p3000, 1],
        [wrap, 1],
      ],
      { giftProductId: giftReagent.id },
    )
    expect(
      items(o)
        .filter((i) => i.isGift)
        .map((i) => i.productId),
    ).toEqual([giftReagent.id])
    expect(o.shippingRub).toBe(0)
    expect(o.totalRub).toBe(3200)
  })

  it('промокод с 3000 ₽ товаров, не с 3050', async () => {
    const p3000 = await seedProduct({ priceRub: 3000 })
    const o = await place(
      [
        [p3000, 1],
        [card, 1],
      ],
      { promoCode: 'RENATA2026' },
    )
    // 5% от 3000 = 150; от 3050 было бы 153.
    expect(o.promoDiscountRub).toBe(150)
    expect(o.subtotalRub).toBe(3050)
    expect(o.shippingRub).toBe(0)
    expect(o.totalRub).toBe(3050 - 150)
  })

  it('кэшбек как без добавок', async () => {
    await setCoinsProgram(true, 10)
    const p4000 = await seedProduct({ priceRub: 4000 })
    const o = await place([
      [p4000, 1],
      [wrap, 1],
    ])
    expect(o.subtotalRub).toBe(4200)
    // 10% от 4000, а не от 4200.
    expect(o.cashbackPromisedCoins).toBe(400)
  })

  it('вес добавок в местах заказа, цена доставки — по местам без них', async () => {
    const post = vi.fn().mockResolvedValue({ total_sum: 412.4, period_min: 2, period_max: 4 })
    setCdekClientForTests({ post, get: vi.fn().mockResolvedValue([]), raw: vi.fn() })

    const without = await place([[p, 1]])
    const withAddons = await place([
      [p, 1],
      [card, 1],
      [wrap, 1],
    ])

    // Флакон 50 г + малая коробка 30 г; три предмета — коробка та же.
    expect(totalWeightG(without)).toBe(80)
    expect(totalWeightG(withAddons)).toBe(totalWeightG(without) + 170)
    expect(withAddons.deliveryAddress.packages).toEqual([
      expect.objectContaining({
        box: 'small',
        weightG: 250,
        items: expect.arrayContaining([
          { productId: p.id, quantity: 1 },
          { productId: card.id, quantity: 1 },
          { productId: wrap.id, quantity: 1 },
        ]),
      }),
    ])
    // Калькулятор СДЭК оба раза получил одни и те же места — без добавок.
    expect(post).toHaveBeenCalledTimes(2)
    const [, first] = post.mock.calls[0]
    const [, second] = post.mock.calls[1]
    expect(second.packages).toEqual(first.packages)
    expect(second.packages).toEqual([{ weight: 80, length: 10, width: 10, height: 4 }])
    expect(withAddons.shippingRub).toBe(without.shippingRub)
  })

  it('подарок и добавки вместе: все едут в местах заказа', async () => {
    const p3000 = await seedProduct({ priceRub: 3000, weightG: 100 })
    const giftReagent = await seedProduct({
      slug: 'iodat-kaliya',
      name: 'Йодат калия',
      priceRub: 249,
      weightG: 40,
    })
    const o = await place(
      [
        [p3000, 1],
        [card, 1],
      ],
      { giftProductId: giftReagent.id },
    )
    // 100 + 40 + 20 г + малая коробка 30 г.
    expect(totalWeightG(o)).toBe(190)
    expect(o.deliveryAddress.packages?.[0].items).toEqual(
      expect.arrayContaining([
        { productId: p3000.id, quantity: 1 },
        { productId: giftReagent.id, quantity: 1 },
        { productId: card.id, quantity: 1 },
      ]),
    )
  })

  it.each([
    ['  <b>С Новым годом!</b>  ', 'С Новым годом!'],
    ['', null],
    ['   ', null],
    ['Строка 1\nСтрока 2', 'Строка 1\nСтрока 2'],
    ['я'.repeat(400), 'я'.repeat(300)],
  ])('giftMessage %j при открытке → %j', async (sent, saved) => {
    const o = await place(
      [
        [p, 1],
        [card, 1],
      ],
      { giftMessage: sent },
    )
    expect(o.giftMessage).toBe(saved)
  })

  it('открытка без текста — giftMessage null', async () => {
    const o = await place([
      [p, 1],
      [card, 1],
    ])
    expect(o.giftMessage).toBeNull()
  })

  it('без открытки текст не сохраняется', async () => {
    const o = await place(
      [
        [p, 1],
        [wrap, 1],
      ],
      { giftMessage: 'Привет' },
    )
    expect(o.giftMessage).toBeNull()
  })

  it('400 на текст длиннее 2000 символов — заказ не создаётся', async () => {
    const res = await send(
      checkoutBody(
        [
          [p, 1],
          [card, 1],
        ],
        { giftMessage: 'я'.repeat(2001) },
      ),
    )
    expect(res.status).toBe(400)
    expect(await AppDataSource.getRepository(Order).count()).toBe(0)
  })

  it('400 addon_invalid и addons_only — заказ не создаётся', async () => {
    const twoCards = await send(
      checkoutBody([
        [p, 1],
        [card, 2],
      ]),
    )
    expect(twoCards.status).toBe(400)
    expect(twoCards.body.error.code).toBe('addon_invalid')

    // Две строки одной открытки после слияния — тоже 2 штуки.
    const duplicated = await send(
      checkoutBody([
        [p, 1],
        [card, 1],
        [card, 1],
      ]),
    )
    expect(duplicated.status).toBe(400)
    expect(duplicated.body.error.code).toBe('addon_invalid')

    const onlyAddons = await send(
      checkoutBody([
        [card, 1],
        [wrap, 1],
      ]),
    )
    expect(onlyAddons.status).toBe(400)
    expect(onlyAddons.body.error.code).toBe('addons_only')

    expect(await AppDataSource.getRepository(Order).count()).toBe(0)
  })

  it('ЕАЭС: тариф доставки по товарам, добавки в сумме заказа', async () => {
    const p2800 = await seedProduct({ priceRub: 2800 })
    const res = await send(
      cisBody([
        [p2800, 1],
        [wrap, 1],
      ]),
    )
    expect(res.status).toBe(201)
    const o = await findOrder(res.body.data.orderNumber)
    // BY: 700 ₽ до 2900 ₽ товаров — 2800 + 200 упаковки порог не переходят.
    expect(o.shippingRub).toBe(700)
    expect(o.subtotalRub).toBe(3000)
    expect(o.totalRub).toBe(3700)
  })

  it('надбавка CloudPayments — от суммы с добавками', async () => {
    vi.stubEnv('PAYMENT_PROVIDER', 'tbank')
    vi.stubEnv('CLOUDPAYMENTS_PUBLIC_ID', 'pk_test')
    vi.stubEnv('CLOUDPAYMENTS_API_SECRET', 'secret_test')
    vi.stubEnv('WEB_ORIGIN', 'https://ximi4ka.ru')
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await setCloud()
    try {
      const fetchMock = vi.fn<FetchFn>(
        async () =>
          new Response(
            JSON.stringify({
              Success: true,
              Model: { Id: 'gASGZ', Url: 'https://orders.cloudpayments.ru/d/gASGZ' },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          ),
      )
      vi.stubGlobal('fetch', fetchMock)
      const p2000 = await seedProduct({ priceRub: 2000 })
      const res = await send(
        cisBody(
          [
            [p2000, 1],
            [wrap, 1],
          ],
          { paymentMethod: 'cloudpayments' },
        ),
      )
      expect(res.status).toBe(201)
      const o = await findOrder(res.body.data.orderNumber)
      // База 2000 + 200 + 700 доставки = 2900, надбавка 8% = 232.
      expect(o.shippingRub).toBe(700)
      expect(o.paymentSurchargeRub).toBe(232)
      expect(o.totalRub).toBe(3132)
    } finally {
      await setCloud({
        cloudpaymentsEnabled: false,
        cloudpaymentsMode: 'test',
        cloudpaymentsSurchargePercent: 0,
      })
    }
  })

  it('Т-Касса: Receipt сходится с Amount при промокоде и добавках', async () => {
    vi.stubEnv('PAYMENT_PROVIDER', 'tbank')
    vi.stubEnv('TBANK_TERMINAL_KEY', 'TestTerminal')
    vi.stubEnv('TBANK_PASSWORD', 'secret')
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        Success: true,
        PaymentId: 9,
        PaymentURL: 'https://securepay.tinkoff.ru/pay/9',
      }),
    }))
    tbankFetchMock.mockImplementation(fetchMock)

    // Товары 1000 + 3 × 111 = 1333 ₽, промо 5% = 67 ₽ (66,65 округляется) только с товаров,
    // добавки 250 ₽ без скидки, доставка 350 ₽ (1333 < 2900).
    const a = await seedProduct({ slug: 'a', priceRub: 1000, sku: 'A-1' })
    const b = await seedProduct({ slug: 'b', priceRub: 111, sku: 'B-1' })
    const res = await send(
      checkoutBody(
        [
          [a, 1],
          [b, 3],
          [card, 1],
          [wrap, 1],
        ],
        { promoCode: 'RENATA2026', giftMessage: 'С праздником!' },
      ),
    )

    expect(res.status).toBe(201)
    expect(res.body.data.paymentUrl).toBe('https://securepay.tinkoff.ru/pay/9')
    const o = await findOrder(res.body.data.orderNumber)
    expect(o.promoDiscountRub).toBe(67)
    expect(o.shippingRub).toBe(350)
    expect(o.totalRub).toBe(1333 - 67 + 250 + 350)
    expect(o.paymentIntentId).toBe('9')

    const sent = JSON.parse(
      (fetchMock.mock.calls[0] as unknown as [URL, RequestInit])[1].body as string,
    ) as {
      Amount: number
      Receipt: {
        Items: Array<{ Name: string; Price: number; Quantity: number; Amount: number }>
      }
    }
    expect(sent.Amount).toBe(o.totalRub * 100)
    const { Items } = sent.Receipt
    expect(Items.reduce((sum, i) => sum + i.Amount, 0)).toBe(sent.Amount)
    for (const line of Items) expect(line.Price * line.Quantity).toBe(line.Amount)
    // Добавки в чеке по полной цене, промокод на них не распределён.
    expect(Items.find((i) => i.Name === 'Открытка')).toMatchObject({
      Price: 5000,
      Quantity: 1,
      Amount: 5000,
    })
    expect(Items.find((i) => i.Name === 'Подарочная упаковка')).toMatchObject({
      Price: 20000,
      Quantity: 1,
      Amount: 20000,
    })
    expect(Items.find((i) => i.Name.startsWith('Доставка'))?.Amount).toBe(35000)
  })
})
