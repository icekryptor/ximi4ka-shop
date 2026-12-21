import 'reflect-metadata'
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest'
import request from 'supertest'
import { AppDataSource } from '../config/dataSource.js'
import { Product } from '../entities/Product.js'
import { ProductCategory } from '../entities/ProductCategory.js'
import { Order } from '../entities/Order.js'
import { OrderItem } from '../entities/OrderItem.js'
import { OrderNotification } from '../entities/OrderNotification.js'
import { Customer } from '../entities/Customer.js'
import { createApp } from '../app.js'
import { CdekError } from '../lib/cdek/client.js'
import { setCdekClientForTests } from '../lib/cdek/index.js'
import { clearCdekLocationCache } from '../lib/cdek/locations.js'
import { setMailerForTests } from '../lib/mail/mailer.js'
import { cashbackCoins } from '@ximi4ka-shop/shared/types/coins'
import {
  customerAuthFrom,
  customerHeaders,
  loginAsCustomer,
  resetAccountTables,
  setCoinsProgram,
} from './testUtils.js'

// TBankProvider (когда его строит getPaymentProvider()) по умолчанию ходит
// через tbankFetch (undici + доверие корню Минцифры), а не через глобальный
// fetch — подменяем модуль, чтобы тесты ниже управляли ответом банка, не
// трогая реальную сеть.
const tbankFetchMock = vi.hoisted(() => vi.fn())
vi.mock('../lib/payments/tbankTransport.js', () => ({ tbankFetch: tbankFetchMock }))

async function seedProduct(overrides: Partial<Product> = {}): Promise<Product> {
  const repo = AppDataSource.getRepository(Product)
  return repo.save(
    repo.create({
      slug: `kit-${Math.random().toString(36).slice(2, 10)}`,
      name: 'Набор юного химика',
      sku: 'XIM-001',
      priceRub: 1500,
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

function checkoutBody(items: Array<{ productId: string; quantity: number }>) {
  return {
    items,
    customer: { name: 'Иван Иванов', phone: '+79001234567', email: 'ivan@example.com' },
    delivery: {
      method: 'cdek_pvz',
      cityCode: 44,
      deliveryPointCode: 'MSK123',
      address: 'Москва, ул. Ленина, 1',
      comment: 'после 18:00',
    } as Record<string, unknown>,
  }
}

function cisBody(
  items: Array<{ productId: string; quantity: number }>,
  delivery: Record<string, unknown> = {},
) {
  const body = checkoutBody(items)
  body.customer = { name: 'Алесь Новик', phone: '+375291234567', email: 'ales@example.com' }
  body.delivery = {
    method: 'cdek_manual_cis',
    country: 'BY',
    city: 'Минск',
    address: 'ул. Ленина, 5, ПВЗ СДЭК',
    ...delivery,
  }
  return body
}

// Список пунктов города 44 так, как его отдаёт СДЭК (урезан). Калькулятор
// «не отвечает» — цена фиксированная, как в соседних тестах.
function stubCityPoints(codes: string[]) {
  const get = vi.fn()
  get.mockImplementation(async (path: string) =>
    path === '/deliverypoints'
      ? codes.map((code) => ({
          code,
          name: `${code}, Москва`,
          work_time: 'Пн-Пт 10:00-20:00',
          location: { address: 'ул. Ленина, 1', longitude: 37.6, latitude: 55.7 },
        }))
      : [{ code: 44, city: 'Москва', longitude: 37.6176, latitude: 55.7558 }],
  )
  setCdekClientForTests({
    get,
    post: vi.fn().mockRejectedValue(new Error('offline')),
    raw: vi.fn(),
  })
  return get
}

describe('POST /api/checkout', () => {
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
      'TRUNCATE orders, order_items, products, product_categories RESTART IDENTITY CASCADE',
    )
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    tbankFetchMock.mockReset()
    setCdekClientForTests(null)
    clearCdekLocationCache()
  })

  it('applies the wholesale kit discount: each kit is counted on its own', async () => {
    const big = await seedProduct({ slug: 'himichka-30', priceRub: 3099 })
    const electro = await seedProduct({ slug: 'elektrohimichka', priceRub: 3099, sku: 'EL-1' })
    const mini = await seedProduct({ slug: 'mini-himichka', priceRub: 1699, sku: 'MINI-1' })

    const res = await request(app)
      .post('/api/checkout')
      .send(
        checkoutBody([
          { productId: big.id, quantity: 5 },
          { productId: electro.id, quantity: 3 },
          { productId: mini.id, quantity: 5 },
        ]),
      )

    expect(res.status).toBe(201)
    const order = await AppDataSource.getRepository(Order).findOneOrFail({
      where: { orderNumber: res.body.data.orderNumber },
      relations: { items: true },
    })
    // 5 Химичек → −299 ₽ с каждой; 3 Электрохимички — ниже порога и с Химичкой не
    // складываются; 5 мини → −199 ₽ с каждой.
    expect(order.subtotalRub).toBe(5 * 3099 + 3 * 3099 + 5 * 1699)
    expect(order.discountRub).toBe(5 * 299 + 5 * 199)
    expect(order.shippingRub).toBe(0)
    expect(order.totalRub).toBe(order.subtotalRub - order.discountRub)
    const byProduct = new Map(order.items.map((i) => [i.productId, i]))
    expect(byProduct.get(big.id)!.unitPriceRub).toBe(2800)
    expect(byProduct.get(big.id)!.lineTotalRub).toBe(5 * 2800)
    expect(byProduct.get(big.id)!.productSnapshot.priceRub).toBe(3099)
    expect(byProduct.get(electro.id)!.unitPriceRub).toBe(3099)
    expect(byProduct.get(electro.id)!.lineTotalRub).toBe(3 * 3099)
    expect(byProduct.get(mini.id)!.unitPriceRub).toBe(1500)
    expect(byProduct.get(mini.id)!.lineTotalRub).toBe(5 * 1500)
  })

  it('applies the percent discount per reagent position and stores the line total', async () => {
    const reagent = await seedProduct({ slug: 'copper-sulfate', priceRub: 100, sku: 'CU-1' })
    const other = await seedProduct({ slug: 'soda', priceRub: 100, sku: 'NA-1' })
    await seedCategory('reagents', [reagent, other])

    const res = await request(app)
      .post('/api/checkout')
      .send(
        checkoutBody([
          { productId: reagent.id, quantity: 10 },
          { productId: other.id, quantity: 4 },
        ]),
      )

    expect(res.status).toBe(201)
    const order = await AppDataSource.getRepository(Order).findOneOrFail({
      where: { orderNumber: res.body.data.orderNumber },
      relations: { items: true },
    })
    // 10 шт → −20% (800 ₽), 4 шт — ниже порога (400 ₽): позиции не складываются.
    expect(order.subtotalRub).toBe(1400)
    expect(order.discountRub).toBe(200)
    expect(order.totalRub).toBe(order.subtotalRub - order.discountRub + order.shippingRub)
    const byProduct = new Map(order.items.map((i) => [i.productId, i]))
    expect(byProduct.get(reagent.id)!.lineTotalRub).toBe(800)
    expect(byProduct.get(reagent.id)!.unitPriceRub).toBe(80)
    expect(byProduct.get(other.id)!.lineTotalRub).toBe(400)
  })

  it('prices tubes by batch: 5 pcs cost 99 ₽ in total, not a whole ₽ per piece', async () => {
    const tube = await seedProduct({ slug: 'probirka', priceRub: 29, sku: 'T-1' })
    await seedCategory('equipment', [tube])

    const res = await request(app)
      .post('/api/checkout')
      .send(checkoutBody([{ productId: tube.id, quantity: 5 }]))

    expect(res.status).toBe(201)
    const order = await AppDataSource.getRepository(Order).findOneOrFail({
      where: { orderNumber: res.body.data.orderNumber },
      relations: { items: true },
    })
    expect(order.subtotalRub).toBe(145)
    expect(order.discountRub).toBe(46)
    expect(order.items[0].lineTotalRub).toBe(99)
    expect(order.items[0].unitPriceRub).toBe(20)
  })

  it('does not charge more than the regular price when the batch price is higher', async () => {
    const tube = await seedProduct({ slug: 'probirka', priceRub: 19, sku: 'T-2' })
    await seedCategory('equipment', [tube])

    const res = await request(app)
      .post('/api/checkout')
      .send(checkoutBody([{ productId: tube.id, quantity: 2 }]))

    expect(res.status).toBe(201)
    const order = await AppDataSource.getRepository(Order).findOneOrFail({
      where: { orderNumber: res.body.data.orderNumber },
      relations: { items: true },
    })
    expect(order.discountRub).toBe(0)
    expect(order.items[0].lineTotalRub).toBe(38)
  })

  it('creates a pending order with DB-recomputed prices and snapshots', async () => {
    const p1 = await seedProduct({ priceRub: 1000 })
    const p2 = await seedProduct({ priceRub: 450, sku: null, name: 'Реактивы' })

    const res = await request(app)
      .post('/api/checkout')
      .send(
        checkoutBody([
          { productId: p1.id, quantity: 2 },
          { productId: p2.id, quantity: 1 },
        ]),
      )

    expect(res.status).toBe(201)
    expect(res.body.data.orderNumber).toMatch(/^XM-\d{4}-\d{5}$/)
    expect(res.body.data.paymentUrl).toBeNull() // default provider = manual

    const order = await AppDataSource.getRepository(Order).findOneOrFail({
      where: { orderNumber: res.body.data.orderNumber },
      relations: { items: true },
    })
    expect(order.status).toBe('pending')
    expect(order.paymentProvider).toBe('manual')
    expect(order.subtotalRub).toBe(2450)
    // 2450 < 3000 → ПВЗ доставка 350 ₽
    expect(order.shippingRub).toBe(350)
    expect(order.totalRub).toBe(2800)
    expect(order.deliveryMethod).toBe('cdek_pvz')
    // Под тестами СДЭК «недоступен» — ставка фиксированная, и это видно в заказе.
    const { packages, ...address } = order.deliveryAddress
    expect(address).toEqual({
      address: 'Москва, ул. Ленина, 1',
      comment: 'после 18:00',
      cityCode: 44,
      deliveryPointCode: 'MSK123',
      postalCode: null,
      quote: {
        tariffCode: 136,
        cdekPriceRub: null,
        periodMin: null,
        periodMax: null,
        source: 'fallback',
      },
    })
    // Места, по которым считали цену, — по ним потом создаётся заказ в СДЭК.
    expect(packages).toHaveLength(1)
    expect(packages![0]).toMatchObject({ box: 'small', estimated: true })
    expect(packages![0].items).toEqual(expect.arrayContaining([{ productId: p1.id, quantity: 2 }]))
    expect(order.items).toHaveLength(2)
    const item1 = order.items.find((i) => i.productId === p1.id)!
    expect(item1.quantity).toBe(2)
    expect(item1.unitPriceRub).toBe(1000)
    expect(item1.productSnapshot).toEqual({
      name: 'Набор юного химика',
      sku: 'XIM-001',
      priceRub: 1000,
    })
  })

  it('Электрохимичка до поступления: в снимке позиции дата поступления для менеджера', async () => {
    // Подменяем только часы: 22 декабря 2026, полдень по Москве.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-22T09:00:00Z') })
    try {
      const electro = await seedProduct({ slug: 'elektrohimichka', name: 'Электрохимичка' })
      const other = await seedProduct({ priceRub: 450 })
      const res = await request(app)
        .post('/api/checkout')
        .send(
          checkoutBody([
            { productId: electro.id, quantity: 1 },
            { productId: other.id, quantity: 1 },
          ]),
        )
      expect(res.status).toBe(201)
      const order = await AppDataSource.getRepository(Order).findOneOrFail({
        where: { orderNumber: res.body.data.orderNumber },
        relations: { items: true },
      })
      const byProduct = new Map(order.items.map((i) => [i.productId, i]))
      expect(byProduct.get(electro.id)!.productSnapshot.restockOn).toBe('2026-12-24')
      expect(byProduct.get(other.id)!.productSnapshot).not.toHaveProperty('restockOn')
    } finally {
      vi.useRealTimers()
    }
  })

  it('gives free ПВЗ shipping from 3000 ₽', async () => {
    const p = await seedProduct({ priceRub: 3000 })
    const res = await request(app)
      .post('/api/checkout')
      .send(checkoutBody([{ productId: p.id, quantity: 1 }]))
    expect(res.status).toBe(201)
    const order = await AppDataSource.getRepository(Order).findOneByOrFail({
      orderNumber: res.body.data.orderNumber,
    })
    expect(order.shippingRub).toBe(0)
    expect(order.totalRub).toBe(3000)
  })

  it('charges 500 ₽ for courier below 5000 ₽', async () => {
    const p = await seedProduct({ priceRub: 4000 })
    const body = checkoutBody([{ productId: p.id, quantity: 1 }])
    body.delivery = { method: 'cdek_courier', address: 'Москва, ул. Тверская, 1, кв. 5' }
    const res = await request(app).post('/api/checkout').send(body)
    expect(res.status).toBe(201)
    const order = await AppDataSource.getRepository(Order).findOneByOrFail({
      orderNumber: res.body.data.orderNumber,
    })
    expect(order.shippingRub).toBe(500)
    expect(order.totalRub).toBe(4500)
  })

  describe('обещание кэшбека', () => {
    afterEach(async () => {
      await setCoinsProgram(false)
    })

    async function place(body: Record<string, unknown>): Promise<Order> {
      const res = await request(app).post('/api/checkout').send(body)
      expect(res.status).toBe(201)
      return AppDataSource.getRepository(Order).findOneByOrFail({
        orderNumber: res.body.data.orderNumber,
      })
    }

    it('товары за вычетом промокода; доставка в обещание не входит и совпадает с расчётом витрины', async () => {
      await setCoinsProgram(true, 10)
      const p = await seedProduct({ priceRub: 4000 })
      const body = checkoutBody([{ productId: p.id, quantity: 1 }])
      body.delivery = { method: 'cdek_courier', address: 'Москва, ул. Тверская, 1, кв. 5' }
      const order = await place({ ...body, promoCode: 'RENATA2026' })
      expect(order.promoDiscountRub).toBe(200)
      expect(order.shippingRub).toBe(500)
      expect(order.cashbackPromisedCoins).toBe(380)
      expect(order.cashbackPromisedCoins).toBe(cashbackCoins(4000 - 200, 10))
      expect(order.cashbackShortfallCoins).toBe(0)
    })

    it('оптовая скидка тоже вычитается', async () => {
      await setCoinsProgram(true, 10)
      const reagent = await seedProduct({ slug: 'copper-sulfate', priceRub: 100, sku: 'CU-9' })
      await seedCategory('reagents', [reagent])
      const order = await place(checkoutBody([{ productId: reagent.id, quantity: 10 }]))
      expect(order.discountRub).toBe(200)
      expect(order.cashbackPromisedCoins).toBe(80) // 10% от 1000 − 200
    })

    it('процент берётся из настроек', async () => {
      await setCoinsProgram(true, 5)
      const p = await seedProduct({ priceRub: 2000 })
      const order = await place(checkoutBody([{ productId: p.id, quantity: 1 }]))
      expect(order.cashbackPromisedCoins).toBe(100)
    })

    it('гостевой заказ тоже получает обещание', async () => {
      await setCoinsProgram(true, 10)
      const p = await seedProduct({ priceRub: 2000 })
      const order = await place(checkoutBody([{ productId: p.id, quantity: 1 }]))
      expect(order.customerId).toBeNull()
      expect(order.cashbackPromisedCoins).toBe(200)
    })

    it('программа выключена — обещание 0', async () => {
      await setCoinsProgram(false, 10)
      const p = await seedProduct({ priceRub: 2000 })
      const order = await place(checkoutBody([{ productId: p.id, quantity: 1 }]))
      expect(order.cashbackPromisedCoins).toBe(0)
    })
  })

  describe('промокод', () => {
    async function orderFor(res: request.Response): Promise<Order> {
      return AppDataSource.getRepository(Order).findOneByOrFail({
        orderNumber: res.body.data.orderNumber,
      })
    }

    it('RENATA2026: 5% с товаров, доставка по сумме до промокода остаётся бесплатной', async () => {
      const p = await seedProduct({ priceRub: 3099 })
      const res = await request(app)
        .post('/api/checkout')
        .send({ ...checkoutBody([{ productId: p.id, quantity: 1 }]), promoCode: 'RENATA2026' })
      expect(res.status).toBe(201)
      const order = await orderFor(res)
      expect(order.promoCode).toBe('RENATA2026')
      expect(order.promoDiscountRub).toBe(155)
      expect(order.subtotalRub).toBe(3099)
      expect(order.discountRub).toBe(0)
      expect(order.shippingRub).toBe(0) // 2944 ₽ после скидки, но порог — от 3099
      expect(order.totalRub).toBe(2944)
    })

    it('код принимается без учёта регистра и пробелов', async () => {
      const p = await seedProduct({ priceRub: 3000 })
      const res = await request(app)
        .post('/api/checkout')
        .send({ ...checkoutBody([{ productId: p.id, quantity: 1 }]), promoCode: ' renata2026 ' })
      expect(res.status).toBe(201)
      const order = await orderFor(res)
      expect(order.promoCode).toBe('RENATA2026')
      expect(order.promoDiscountRub).toBe(150)
    })

    it('ниже порога доставка платная, скидка её не уменьшает', async () => {
      const p = await seedProduct({ priceRub: 1000 })
      const res = await request(app)
        .post('/api/checkout')
        .send({ ...checkoutBody([{ productId: p.id, quantity: 1 }]), promoCode: 'RENATA2026' })
      expect(res.status).toBe(201)
      const order = await orderFor(res)
      expect(order.shippingRub).toBe(350)
      expect(order.totalRub).toBe(1000 - 50 + 350)
    })

    it('суммируется с оптовой скидкой: промо берётся с суммы после неё', async () => {
      // 10 реактивов со скидкой 20% = 800 ₽, из них промо 5% = 40 ₽.
      const reagent = await seedProduct({ slug: 'copper-sulfate', priceRub: 100, sku: 'CU-9' })
      await seedCategory('reagents', [reagent])
      const res = await request(app)
        .post('/api/checkout')
        .send({
          ...checkoutBody([{ productId: reagent.id, quantity: 10 }]),
          promoCode: 'RENATA2026',
        })
      expect(res.status).toBe(201)
      const order = await orderFor(res)
      expect(order.subtotalRub).toBe(1000)
      expect(order.discountRub).toBe(200)
      expect(order.promoDiscountRub).toBe(40)
      expect(order.totalRub).toBe(1000 - 200 - 40 + order.shippingRub)
    })

    it('для ЕАЭС порог тоже считается до промокода', async () => {
      const p = await seedProduct({ priceRub: 3100 })
      const res = await request(app)
        .post('/api/checkout')
        .send({ ...cisBody([{ productId: p.id, quantity: 1 }]), promoCode: 'RENATA2026' })
      expect(res.status).toBe(201)
      const order = await orderFor(res)
      expect(order.shippingRub).toBe(0) // Беларусь: бесплатно от 3000 ₽
      expect(order.totalRub).toBe(3100 - 155)
    })

    it('без промокода и с пустой строкой заказ как раньше', async () => {
      const p = await seedProduct({ priceRub: 3000 })
      for (const promoCode of [undefined, '', '  ']) {
        const res = await request(app)
          .post('/api/checkout')
          .send({ ...checkoutBody([{ productId: p.id, quantity: 1 }]), promoCode })
        expect(res.status).toBe(201)
        const order = await orderFor(res)
        expect(order.promoCode).toBeNull()
        expect(order.promoDiscountRub).toBe(0)
        expect(order.totalRub).toBe(3000)
      }
    })

    it('400 promo_invalid на неизвестный код, заказ не создаётся', async () => {
      const p = await seedProduct({ priceRub: 3000 })
      const res = await request(app)
        .post('/api/checkout')
        .send({ ...checkoutBody([{ productId: p.id, quantity: 1 }]), promoCode: 'WRONG' })
      expect(res.status).toBe(400)
      expect(res.body.error.code).toBe('promo_invalid')
      expect(await AppDataSource.getRepository(Order).count()).toBe(0)
    })

    describe('партнёрский код MARKOVC', () => {
      async function rewardOf(orderId: string): Promise<number> {
        const rows: Array<{ partner_reward_rub: number }> = await AppDataSource.query(
          'SELECT partner_reward_rub FROM orders WHERE id = $1',
          [orderId],
        )
        return rows[0]!.partner_reward_rub
      }

      it('скидка по слагу товара за каждую штуку; вознаграждение — 10% оплаченного за все товары', async () => {
        const kit = await seedProduct({ slug: 'himichka-30', sku: 'H30', priceRub: 2990 })
        const combo = await seedProduct({ slug: 'all-4-kits', sku: 'A4', priceRub: 8880 })
        const reagent = await seedProduct({ slug: 'reagent-a', sku: 'RA', priceRub: 290 })
        await seedCategory('kits', [kit])
        await seedCategory('reagents', [reagent])
        const res = await request(app)
          .post('/api/checkout')
          .send({
            ...checkoutBody([
              { productId: kit.id, quantity: 2 },
              { productId: combo.id, quantity: 1 },
              { productId: reagent.id, quantity: 1 },
            ]),
            promoCode: 'MarkovC',
          })
        expect(res.status).toBe(201)
        const order = await orderFor(res)
        expect(order.promoCode).toBe('MARKOVC')
        // 2 × 200 (Химичка 3.0) + 500 («Все четыре набора», вне категорий); реактив без скидки.
        expect(order.promoDiscountRub).toBe(900)
        const paidGoods = 2 * 2990 + 8880 + 290 - 900
        expect(order.totalRub).toBe(paidGoods + order.shippingRub)
        expect(await rewardOf(order.id)).toBe(Math.round(paidGoods * 0.1))
      })

      it('без товаров из списка скидки нет, но 10% партнёру начисляются', async () => {
        const reagent = await seedProduct({ slug: 'reagent-b', sku: 'RB', priceRub: 3000 })
        await seedCategory('reagents', [reagent])
        const res = await request(app)
          .post('/api/checkout')
          .send({
            ...checkoutBody([{ productId: reagent.id, quantity: 1 }]),
            promoCode: 'MARKOVC',
          })
        expect(res.status).toBe(201)
        const order = await orderFor(res)
        expect(order.promoDiscountRub).toBe(0)
        expect(await rewardOf(order.id)).toBe(300)
      })

      it('RENATA2026 вознаграждения не даёт', async () => {
        const p = await seedProduct({ priceRub: 3000 })
        const res = await request(app)
          .post('/api/checkout')
          .send({ ...checkoutBody([{ productId: p.id, quantity: 1 }]), promoCode: 'RENATA2026' })
        expect(res.status).toBe(201)
        expect(await rewardOf((await orderFor(res)).id)).toBe(0)
      })
    })
  })

  describe('доставка в страны ЕАЭС: адрес ПВЗ вручную', () => {
    function noCdek() {
      const get = vi.fn()
      setCdekClientForTests({ get, post: vi.fn(), raw: vi.fn() })
      return get
    }

    async function placeCis(price: number, delivery: Record<string, unknown> = {}) {
      const p = await seedProduct({ priceRub: price })
      const res = await request(app)
        .post('/api/checkout')
        .send(cisBody([{ productId: p.id, quantity: 1 }], delivery))
      return res
    }

    it('Беларусь: 700 ₽ ниже 3000 ₽, адрес с городом, без калькулятора СДЭК', async () => {
      const get = noCdek()
      const res = await placeCis(2000)
      expect(res.status).toBe(201)
      const order = await AppDataSource.getRepository(Order).findOneByOrFail({
        orderNumber: res.body.data.orderNumber,
      })
      expect(order.deliveryMethod).toBe('cdek_manual_cis')
      expect(order.shippingRub).toBe(700)
      expect(order.totalRub).toBe(2700)
      expect(order.deliveryAddress).toMatchObject({
        address: 'Минск, ул. Ленина, 5, ПВЗ СДЭК',
        country: 'BY',
        city: 'Минск',
        quote: null,
      })
      expect(get).not.toHaveBeenCalled()
    })

    it('Беларусь: бесплатно от 3000 ₽', async () => {
      noCdek()
      const res = await placeCis(3000)
      expect(res.status).toBe(201)
      const order = await AppDataSource.getRepository(Order).findOneByOrFail({
        orderNumber: res.body.data.orderNumber,
      })
      expect(order.shippingRub).toBe(0)
      expect(order.totalRub).toBe(3000)
    })

    it.each([
      ['KZ', 'Алматы', 900, '850101300500'],
      ['KG', 'Бишкек', 900, '21501199012345'],
      ['AM', 'Ереван', 1200, undefined],
    ])('%s: %i ₽ ниже 5000 ₽ и бесплатно от 5000 ₽', async (country, city, price, taxId) => {
      noCdek()
      const below = await placeCis(4000, { country, city, taxId })
      expect(below.status).toBe(201)
      const belowOrder = await AppDataSource.getRepository(Order).findOneByOrFail({
        orderNumber: below.body.data.orderNumber,
      })
      expect(belowOrder.shippingRub).toBe(price)

      const free = await placeCis(5000, { country, city, taxId })
      expect(free.status).toBe(201)
      const freeOrder = await AppDataSource.getRepository(Order).findOneByOrFail({
        orderNumber: free.body.data.orderNumber,
      })
      expect(freeOrder.shippingRub).toBe(0)
    })

    it('400 email_required: без email чек не выписать — заказ не создаётся', async () => {
      noCdek()
      const p = await seedProduct()
      const body = cisBody([{ productId: p.id, quantity: 1 }])
      body.customer = { name: 'Алесь', phone: '+375291234567' } as typeof body.customer
      const res = await request(app).post('/api/checkout').send(body)
      expect(res.status).toBe(400)
      expect(res.body.error.code).toBe('email_required')
      expect(await AppDataSource.getRepository(Order).count()).toBe(0)
    })

    it('400 email_required: email длиннее 64 символов — чек Т-Кассы его не примет', async () => {
      noCdek()
      const p = await seedProduct()
      const body = cisBody([{ productId: p.id, quantity: 1 }])
      body.customer.email = `${'a'.repeat(65 - '@example.com'.length)}@example.com`
      expect(body.customer.email.length).toBe(65)
      const res = await request(app).post('/api/checkout').send(body)
      expect(res.status).toBe(400)
      expect(res.body.error.code).toBe('email_required')
      expect(res.body.error.message).toBe('Укажите email до 64 символов — на него придёт чек')
      expect(await AppDataSource.getRepository(Order).count()).toBe(0)
    })

    it('email ровно 64 символа проходит', async () => {
      noCdek()
      const p = await seedProduct()
      const body = cisBody([{ productId: p.id, quantity: 1 }])
      body.customer.email = `${'a'.repeat(64 - '@example.com'.length)}@example.com`
      expect(body.customer.email.length).toBe(64)
      const res = await request(app).post('/api/checkout').send(body)
      expect(res.status).toBe(201)
    })

    it('400 delivery_city_unavailable: города нет в списке страны', async () => {
      noCdek()
      const res = await placeCis(2000, { city: 'Атлантида' })
      expect(res.status).toBe(400)
      expect(res.body.error.code).toBe('delivery_city_unavailable')
      expect(await AppDataSource.getRepository(Order).count()).toBe(0)
    })

    it('400 delivery_city_unavailable: город другой страны', async () => {
      noCdek()
      const res = await placeCis(2000, { country: 'KZ', city: 'Минск' })
      expect(res.status).toBe(400)
      expect(res.body.error.code).toBe('delivery_city_unavailable')
    })

    // Без ИИН (Казахстан) или ПИН (Киргизия) посылку не пропустит таможня.
    it('400 tax_id_invalid: Казахстан без ИИН — заказ не создаётся', async () => {
      noCdek()
      const res = await placeCis(2000, { country: 'KZ', city: 'Алматы' })
      expect(res.status).toBe(400)
      expect(res.body.error.code).toBe('tax_id_invalid')
      expect(res.body.error.message).toBe('Укажите ИИН — без него посылку не пропустит таможня')
      expect(await AppDataSource.getRepository(Order).count()).toBe(0)
    })

    it('400 tax_id_invalid: ИИН с опечаткой и ПИН не той длины', async () => {
      noCdek()
      const kz = await placeCis(2000, { country: 'KZ', city: 'Алматы', taxId: '850101300501' })
      expect(kz.status).toBe(400)
      expect(kz.body.error.code).toBe('tax_id_invalid')
      expect(kz.body.error.message).toBe('Проверьте ИИН — в номере опечатка')
      const kg = await placeCis(2000, { country: 'KG', city: 'Бишкек', taxId: '123' })
      expect(kg.status).toBe(400)
      expect(kg.body.error.message).toBe('ПИН — 14 цифр')
      expect(await AppDataSource.getRepository(Order).count()).toBe(0)
    })

    it('ИИН сохраняется в заказе без пробелов', async () => {
      noCdek()
      const res = await placeCis(2000, { country: 'KZ', city: 'Алматы', taxId: ' 850101 300500 ' })
      expect(res.status).toBe(201)
      const order = await AppDataSource.getRepository(Order).findOneByOrFail({
        orderNumber: res.body.data.orderNumber,
      })
      expect(order.deliveryAddress.taxId).toBe('850101300500')
    })

    it('Беларуси номер не нужен: присланный не сохраняется', async () => {
      noCdek()
      const res = await placeCis(2000, { taxId: '850101300500' })
      expect(res.status).toBe(201)
      const order = await AppDataSource.getRepository(Order).findOneByOrFail({
        orderNumber: res.body.data.orderNumber,
      })
      expect(order.deliveryAddress.taxId).toBeUndefined()
    })

    it('400: страна вне списка и пустой адрес не проходят схему', async () => {
      noCdek()
      const ru = await placeCis(2000, { country: 'RU' })
      expect(ru.status).toBe(400)
      const noAddress = await placeCis(2000, { address: '   ' })
      expect(noAddress.status).toBe(400)
      expect(await AppDataSource.getRepository(Order).count()).toBe(0)
    })
  })

  it('берёт цену доставки у калькулятора СДЭК ниже порога', async () => {
    const post = vi.fn().mockResolvedValue({ total_sum: 412.4, period_min: 2, period_max: 4 })
    setCdekClientForTests({ post, get: vi.fn(), raw: vi.fn() })
    const p = await seedProduct({ priceRub: 900, weightG: 50 })

    const res = await request(app)
      .post('/api/checkout')
      .send(checkoutBody([{ productId: p.id, quantity: 3 }]))

    expect(res.status).toBe(201)
    const order = await AppDataSource.getRepository(Order).findOneByOrFail({
      orderNumber: res.body.data.orderNumber,
    })
    expect(order.shippingRub).toBe(413)
    expect(order.totalRub).toBe(2700 + 413)
    expect(order.deliveryAddress.quote).toMatchObject({ cdekPriceRub: 413, source: 'cdek' })
    // Три флакона — малая коробка: 3×50 г + тара.
    const [, calc] = post.mock.calls[0]
    expect(calc.to_location).toEqual({ code: 44 })
    expect(calc.packages).toEqual([{ weight: 180, length: 10, width: 10, height: 4 }])
  })

  it('400 delivery_unavailable: СДЭК не везёт тарифом в город пункта — заказ не создаётся', async () => {
    setCdekClientForTests({
      post: vi
        .fn()
        .mockRejectedValue(
          new CdekError(
            400,
            'err_result_service_empty',
            'По данному направлению при заданных условиях выбранный тариф недоступен',
            [{ code: 'err_result_service_empty' }],
          ),
        ),
      get: vi.fn(),
      raw: vi.fn(),
    })
    const p = await seedProduct({ priceRub: 3000 })
    const res = await request(app)
      .post('/api/checkout')
      .send(checkoutBody([{ productId: p.id, quantity: 1 }]))
    expect(res.status).toBe(400)
    expect(res.body.error).toMatchObject({
      code: 'delivery_unavailable',
      message:
        'СДЭК не доставляет до пунктов выдачи в этот город — выберите доставку курьером или другой город',
    })
    expect(await AppDataSource.getRepository(Order).count()).toBe(0)
  })

  it('от порога доставка бесплатна, даже если СДЭК назвал цену', async () => {
    setCdekClientForTests({
      post: vi.fn().mockResolvedValue({ total_sum: 500 }),
      get: vi.fn(),
      raw: vi.fn(),
    })
    const p = await seedProduct({ priceRub: 3000 })
    const res = await request(app)
      .post('/api/checkout')
      .send(checkoutBody([{ productId: p.id, quantity: 1 }]))
    const order = await AppDataSource.getRepository(Order).findOneByOrFail({
      orderNumber: res.body.data.orderNumber,
    })
    expect(order.shippingRub).toBe(0)
    expect(order.deliveryAddress.quote).toMatchObject({ cdekPriceRub: 500 })
  })

  it('не принимает ПВЗ без кода пункта — без него не создать заказ в СДЭК', async () => {
    const p = await seedProduct()
    const body = checkoutBody([{ productId: p.id, quantity: 1 }])
    delete body.delivery.deliveryPointCode
    const res = await request(app).post('/api/checkout').send(body)
    expect(res.status).toBe(400)
  })

  it('сохраняет ник Telegram покупателя в едином виде', async () => {
    const p = await seedProduct()
    const base = checkoutBody([{ productId: p.id, quantity: 1 }])
    const body = { ...base, customer: { ...base.customer, telegram: 't.me/maria_ivanova' } }
    const res = await request(app).post('/api/checkout').send(body)
    expect(res.status).toBe(201)
    const order = await AppDataSource.getRepository(Order).findOneByOrFail({
      orderNumber: res.body.data.orderNumber,
    })
    expect(order.customerTelegram).toBe('@maria_ivanova')
  })

  it('ставит «создан» в очередь таблицы вместе с заказом', async () => {
    const p = await seedProduct()
    const res = await request(app)
      .post('/api/checkout')
      .send(checkoutBody([{ productId: p.id, quantity: 1 }]))
    const order = await AppDataSource.getRepository(Order).findOneByOrFail({
      orderNumber: res.body.data.orderNumber,
    })
    const events = await AppDataSource.getRepository(OrderNotification).find({
      where: { orderId: order.id },
      order: { channel: 'ASC' },
    })
    // В чат неоплаченный заказ не идёт — только в таблицу.
    expect(events.map((e) => [e.channel, e.eventKey])).toEqual([['sheets', 'created']])
  })

  it('без Telegram — поле пустое', async () => {
    const p = await seedProduct()
    const res = await request(app)
      .post('/api/checkout')
      .send(checkoutBody([{ productId: p.id, quantity: 1 }]))
    const order = await AppDataSource.getRepository(Order).findOneByOrFail({
      orderNumber: res.body.data.orderNumber,
    })
    expect(order.customerTelegram).toBeNull()
  })

  it('400 на ник, который не может быть ником Telegram', async () => {
    const p = await seedProduct()
    const base = checkoutBody([{ productId: p.id, quantity: 1 }])
    const res = await request(app)
      .post('/api/checkout')
      .send({ ...base, customer: { ...base.customer, telegram: 'мария' } })
    expect(res.status).toBe(400)
  })

  it('increments the order number sequence between orders', async () => {
    const p = await seedProduct()
    const first = await request(app)
      .post('/api/checkout')
      .send(checkoutBody([{ productId: p.id, quantity: 1 }]))
    const second = await request(app)
      .post('/api/checkout')
      .send(checkoutBody([{ productId: p.id, quantity: 1 }]))
    const seq = (n: string) => Number(n.split('-')[2])
    expect(seq(second.body.data.orderNumber)).toBe(seq(first.body.data.orderNumber) + 1)
  })

  it('merges duplicate product ids by summing quantities', async () => {
    const p = await seedProduct({ priceRub: 100 })
    const res = await request(app)
      .post('/api/checkout')
      .send(
        checkoutBody([
          { productId: p.id, quantity: 1 },
          { productId: p.id, quantity: 2 },
        ]),
      )
    expect(res.status).toBe(201)
    const items = await AppDataSource.getRepository(OrderItem).find()
    expect(items).toHaveLength(1)
    expect(items[0].quantity).toBe(3)
  })

  it('returns 409 with details for out-of-stock products', async () => {
    const ok = await seedProduct()
    const gone = await seedProduct({ stockStatus: 'out_of_stock', name: 'Распродано' })
    const res = await request(app)
      .post('/api/checkout')
      .send(
        checkoutBody([
          { productId: ok.id, quantity: 1 },
          { productId: gone.id, quantity: 1 },
        ]),
      )
    expect(res.status).toBe(409)
    expect(res.body.error.code).toBe('out_of_stock')
    expect(res.body.error.details.items).toEqual([{ productId: gone.id, name: 'Распродано' }])
    expect(await AppDataSource.getRepository(Order).count()).toBe(0)
  })

  it('returns 409 for unknown and unpublished products', async () => {
    const draft = await seedProduct({ isPublished: false })
    // zod v4 uuid() is strict about RFC version bits — use a well-formed v4.
    const missing = '11111111-1111-4111-8111-111111111111'
    const res = await request(app)
      .post('/api/checkout')
      .send(
        checkoutBody([
          { productId: draft.id, quantity: 1 },
          { productId: missing, quantity: 1 },
        ]),
      )
    expect(res.status).toBe(409)
    expect(res.body.error.code).toBe('products_unavailable')
    expect(res.body.error.details.productIds).toEqual(expect.arrayContaining([draft.id, missing]))
  })

  it('is idempotent by Idempotency-Key header', async () => {
    const p = await seedProduct()
    const body = checkoutBody([{ productId: p.id, quantity: 1 }])
    const first = await request(app)
      .post('/api/checkout')
      .set('Idempotency-Key', 'retry-123')
      .send(body)
    expect(first.status).toBe(201)
    const second = await request(app)
      .post('/api/checkout')
      .set('Idempotency-Key', 'retry-123')
      .send(body)
    expect(second.status).toBe(200)
    expect(second.body.data.orderNumber).toBe(first.body.data.orderNumber)
    expect(await AppDataSource.getRepository(Order).count()).toBe(1)
  })

  it('rejects invalid payloads with 400', async () => {
    const res = await request(app)
      .post('/api/checkout')
      .send({ items: [], customer: { name: '', phone: '' }, delivery: {} })
    expect(res.status).toBe(400)
    expect(res.body.error.code).toBe('validation_error')
  })

  it('creates a tbank payment when PAYMENT_PROVIDER=tbank', async () => {
    vi.stubEnv('PAYMENT_PROVIDER', 'tbank')
    vi.stubEnv('TBANK_TERMINAL_KEY', 'TestTerminal')
    vi.stubEnv('TBANK_PASSWORD', 'secret')
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        Success: true,
        PaymentId: 424242,
        PaymentURL: 'https://securepay.tinkoff.ru/pay/42',
      }),
    }))
    tbankFetchMock.mockImplementation(fetchMock)

    const p = await seedProduct({ priceRub: 2000 })
    const res = await request(app)
      .post('/api/checkout')
      .send(checkoutBody([{ productId: p.id, quantity: 1 }]))

    expect(res.status).toBe(201)
    expect(res.body.data.paymentUrl).toBe('https://securepay.tinkoff.ru/pay/42')

    const order = await AppDataSource.getRepository(Order).findOneByOrFail({
      orderNumber: res.body.data.orderNumber,
    })
    expect(order.paymentProvider).toBe('tbank')
    expect(order.paymentIntentId).toBe('424242')
    expect(order.paymentUrl).toBe('https://securepay.tinkoff.ru/pay/42')

    // Amount goes to the wire in kopecks.
    const sent = JSON.parse(
      (fetchMock.mock.calls[0] as unknown as [URL, RequestInit])[1].body as string,
    ) as Record<string, unknown>
    expect(sent.Amount).toBe(235000) // (2000 + 350 доставка) ₽ → копейки
    expect(sent.OrderId).toBe(order.orderNumber)

    // Чек по 54-ФЗ: товар и доставка, сумма позиций = Amount.
    const receipt = sent.Receipt as {
      Taxation: string
      Items: Array<{ Name: string; Amount: number; PaymentObject: string }>
    }
    expect(receipt.Taxation).toBe('usn_income')
    expect(receipt.Items.map((i) => i.PaymentObject)).toEqual(['commodity', 'service'])
    expect(receipt.Items.reduce((sum, i) => sum + i.Amount, 0)).toBe(sent.Amount)
  })

  it('sends a Receipt that adds up to Amount for a discounted order with an uneven batch', async () => {
    vi.stubEnv('PAYMENT_PROVIDER', 'tbank')
    vi.stubEnv('TBANK_TERMINAL_KEY', 'TestTerminal')
    vi.stubEnv('TBANK_PASSWORD', 'secret')
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        Success: true,
        PaymentId: 7,
        PaymentURL: 'https://securepay.tinkoff.ru/pay/7',
      }),
    }))
    tbankFetchMock.mockImplementation(fetchMock)

    // 21 пробирка по ценам партии = 313 ₽ (31300 коп. на 21 не делится) и
    // 10 реактивов со скидкой 20% = 800 ₽.
    const tube = await seedProduct({ slug: 'probirka', priceRub: 29, sku: 'T-9' })
    await seedCategory('equipment', [tube])
    const reagent = await seedProduct({ slug: 'copper-sulfate', priceRub: 100, sku: 'CU-9' })
    await seedCategory('reagents', [reagent])

    const res = await request(app)
      .post('/api/checkout')
      .send(
        checkoutBody([
          { productId: tube.id, quantity: 21 },
          { productId: reagent.id, quantity: 10 },
        ]),
      )

    expect(res.status).toBe(201)
    expect(res.body.data.paymentUrl).toBe('https://securepay.tinkoff.ru/pay/7')
    const sent = JSON.parse(
      (fetchMock.mock.calls[0] as unknown as [URL, RequestInit])[1].body as string,
    ) as {
      Amount: number
      Receipt: { Items: Array<{ Price: number; Quantity: number; Amount: number }> }
    }

    const { Items } = sent.Receipt
    expect(Items.reduce((sum, i) => sum + i.Amount, 0)).toBe(sent.Amount)
    for (const line of Items) expect(line.Price * line.Quantity).toBe(line.Amount)
    // Пробирки: 31300 коп. = 20 × 1490 + 1 × 1500, в чеке по-прежнему 21 штука.
    expect(Items).toContainEqual(
      expect.objectContaining({ Price: 1490, Quantity: 20, Amount: 29800 }),
    )
    expect(Items).toContainEqual(
      expect.objectContaining({ Price: 1500, Quantity: 1, Amount: 1500 }),
    )
    expect(Items).toContainEqual(
      expect.objectContaining({ Price: 8000, Quantity: 10, Amount: 80000 }),
    )
  })

  it('sends a Receipt that adds up to Amount when a promo code is applied', async () => {
    vi.stubEnv('PAYMENT_PROVIDER', 'tbank')
    vi.stubEnv('TBANK_TERMINAL_KEY', 'TestTerminal')
    vi.stubEnv('TBANK_PASSWORD', 'secret')
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        Success: true,
        PaymentId: 8,
        PaymentURL: 'https://securepay.tinkoff.ru/pay/8',
      }),
    }))
    tbankFetchMock.mockImplementation(fetchMock)

    // Товары 1000 + 333 ₽, промо 5% = 67 ₽ (66,65 округляется), доставка 350 ₽.
    const a = await seedProduct({ slug: 'a', priceRub: 1000, sku: 'A-1' })
    const b = await seedProduct({ slug: 'b', priceRub: 111, sku: 'B-1' })
    const res = await request(app)
      .post('/api/checkout')
      .send({
        ...checkoutBody([
          { productId: a.id, quantity: 1 },
          { productId: b.id, quantity: 3 },
        ]),
        promoCode: 'RENATA2026',
      })

    expect(res.status).toBe(201)
    expect(res.body.data.paymentUrl).toBe('https://securepay.tinkoff.ru/pay/8')
    const sent = JSON.parse(
      (fetchMock.mock.calls[0] as unknown as [URL, RequestInit])[1].body as string,
    ) as {
      Amount: number
      Receipt: {
        Items: Array<{ Name: string; Price: number; Quantity: number; Amount: number }>
      }
    }
    expect(sent.Amount).toBe((1333 - 67 + 350) * 100)
    const { Items } = sent.Receipt
    expect(Items.reduce((sum, i) => sum + i.Amount, 0)).toBe(sent.Amount)
    for (const line of Items) expect(line.Price * line.Quantity).toBe(line.Amount)
    // Доставка в чеке без скидки.
    expect(Items.find((i) => i.Name.startsWith('Доставка'))?.Amount).toBe(35000)
  })

  it('keeps the order pending when tbank Init fails', async () => {
    vi.stubEnv('PAYMENT_PROVIDER', 'tbank')
    vi.stubEnv('TBANK_TERMINAL_KEY', 'TestTerminal')
    vi.stubEnv('TBANK_PASSWORD', 'secret')
    tbankFetchMock.mockImplementation(async () => {
      throw new Error('acquiring down')
    })

    const p = await seedProduct()
    const res = await request(app)
      .post('/api/checkout')
      .send(checkoutBody([{ productId: p.id, quantity: 1 }]))

    expect(res.status).toBe(201)
    expect(res.body.data.paymentUrl).toBeNull()
    const order = await AppDataSource.getRepository(Order).findOneByOrFail({
      orderNumber: res.body.data.orderNumber,
    })
    expect(order.status).toBe('pending')
    expect(order.paymentIntentId).toBeNull()
  })

  it('400 delivery_point_unknown: пункта нет в списке города — заказ не создаётся', async () => {
    stubCityPoints(['MSK1', 'MSK65'])
    const p = await seedProduct()
    const res = await request(app)
      .post('/api/checkout')
      .send(checkoutBody([{ productId: p.id, quantity: 1 }]))
    expect(res.status).toBe(400)
    expect(res.body.error).toMatchObject({
      code: 'delivery_point_unknown',
      message: 'Пункт выдачи не найден — выберите другой',
    })
    expect(await AppDataSource.getRepository(Order).count()).toBe(0)
  })

  it('пункт из списка города — заказ создаётся', async () => {
    const get = stubCityPoints(['MSK123'])
    const p = await seedProduct()
    const res = await request(app)
      .post('/api/checkout')
      .send(checkoutBody([{ productId: p.id, quantity: 1 }]))
    expect(res.status).toBe(201)
    expect(get).toHaveBeenCalledWith('/deliverypoints', {
      city_code: 44,
      type: 'PVZ',
      is_handout: true,
    })
  })

  it('СДЭК не ответил на список пунктов — заказ принимаем: оформление важнее', async () => {
    setCdekClientForTests({
      get: vi.fn().mockRejectedValue(new Error('timeout')),
      post: vi.fn().mockRejectedValue(new Error('timeout')),
      raw: vi.fn(),
    })
    const p = await seedProduct()
    const res = await request(app)
      .post('/api/checkout')
      .send(checkoutBody([{ productId: p.id, quantity: 1 }]))
    expect(res.status).toBe(201)
  })

  it('СДЭК вернул пустой список пунктов — проверку пропускаем, заказ принимаем', async () => {
    // Покупатель выбрал пункт из списка, значит пункты в городе были: пустота —
    // скорее сбой СДЭК, и отвечать 400 на каждый заказ в этот город нельзя.
    stubCityPoints([])
    const p = await seedProduct()
    const res = await request(app)
      .post('/api/checkout')
      .send(checkoutBody([{ productId: p.id, quantity: 1 }]))
    expect(res.status).toBe(201)
  })

  it('курьеру список пунктов не нужен', async () => {
    const get = stubCityPoints([])
    const p = await seedProduct()
    const body = checkoutBody([{ productId: p.id, quantity: 1 }])
    body.delivery = { method: 'cdek_courier', cityCode: 44, address: 'Москва, Тверская ул., 1' }
    const res = await request(app).post('/api/checkout').send(body)
    expect(res.status).toBe(201)
    expect(get).not.toHaveBeenCalled()
  })
  describe('подарок: реактив на выбор от 3000 ₽', () => {
    const GIFT_SLUGS = [
      'iodat-kaliya',
      'gidroksid-natriya',
      'azotnaya-kislota-10',
      'sernaya-kislota',
    ]

    async function seedGift(overrides: Partial<Product> = {}): Promise<Product> {
      return seedProduct({ slug: 'iodat-kaliya', name: 'Йодат калия', priceRub: 249, ...overrides })
    }

    async function placeOrder(giftProductId: string | undefined, items: Product[], qty = 1) {
      const res = await request(app)
        .post('/api/checkout')
        .send({
          ...checkoutBody(items.map((p) => ({ productId: p.id, quantity: qty }))),
          ...(giftProductId === undefined ? {} : { giftProductId }),
        })
      const order =
        res.status === 201
          ? await AppDataSource.getRepository(Order).findOneOrFail({
              where: { orderNumber: res.body.data.orderNumber },
              relations: { items: true },
            })
          : null
      return { res, order }
    }

    it.each(GIFT_SLUGS)(
      'кладёт в заказ подарок %s строкой за 0 ₽ и не меняет итог',
      async (slug) => {
        const kit = await seedProduct({ priceRub: 3000 })
        const gift = await seedGift({ slug, priceRub: 199 })

        const { res, order } = await placeOrder(gift.id, [kit])

        expect(res.status).toBe(201)
        expect(order!.subtotalRub).toBe(3000)
        expect(order!.discountRub).toBe(0)
        expect(order!.totalRub).toBe(3000 + order!.shippingRub)
        expect(order!.items).toHaveLength(2)
        const giftItem = order!.items.find((i) => i.productId === gift.id)!
        expect(giftItem.isGift).toBe(true)
        expect(giftItem.quantity).toBe(1)
        expect(giftItem.unitPriceRub).toBe(0)
        expect(giftItem.lineTotalRub).toBe(0)
        expect(giftItem.productSnapshot.priceRub).toBe(199)
        expect(giftItem.giftSource).toBe('threshold')
        expect(order!.items.find((i) => i.productId === kit.id)!.giftSource).toBeNull()
        expect(order!.items.find((i) => i.productId === kit.id)!.isGift).toBe(false)
      },
    )

    it('без подарка в запросе строк с isGift нет', async () => {
      const kit = await seedProduct({ priceRub: 3000 })
      await seedGift()

      const { order } = await placeOrder(undefined, [kit])

      expect(order!.items.some((i) => i.isGift)).toBe(false)
    })

    it('не даёт подарок, если на товары меньше 3000 ₽', async () => {
      const kit = await seedProduct({ priceRub: 2999 })
      const gift = await seedGift()

      const { res, order } = await placeOrder(gift.id, [kit])

      expect(res.status).toBe(201)
      expect(order!.items).toHaveLength(1)
      expect(order!.items[0].isGift).toBe(false)
    })

    it('порог считается после оптовой скидки', async () => {
      const reagent = await seedProduct({ slug: 'copper-sulfate', priceRub: 300, sku: 'CU-1' })
      await seedCategory('reagents', [reagent])
      const gift = await seedGift()

      // 10 шт по 300 ₽ = 3000 ₽, но −20% даёт 2400 ₽.
      const { res, order } = await placeOrder(gift.id, [reagent], 10)

      expect(res.status).toBe(201)
      expect(order!.subtotalRub).toBe(3000)
      expect(order!.discountRub).toBe(600)
      expect(order!.items.some((i) => i.isGift)).toBe(false)
    })

    it('не даёт товар вне списка подарков, даже если он дешёвый', async () => {
      const kit = await seedProduct({ priceRub: 3000 })
      const other = await seedProduct({ slug: 'soda', priceRub: 50, sku: 'NA-1' })

      const { res, order } = await placeOrder(other.id, [kit])

      expect(res.status).toBe(201)
      expect(order!.items.some((i) => i.isGift)).toBe(false)
      expect(order!.items.some((i) => i.productId === other.id)).toBe(false)
    })

    it('закончившийся подарок не блокирует заказ — подарок просто не добавляется', async () => {
      const kit = await seedProduct({ priceRub: 3000 })
      const gift = await seedGift({ stockStatus: 'out_of_stock' })

      const { res, order } = await placeOrder(gift.id, [kit])

      expect(res.status).toBe(201)
      expect(order!.items.some((i) => i.isGift)).toBe(false)
    })

    it('неопубликованный подарок не добавляется', async () => {
      const kit = await seedProduct({ priceRub: 3000 })
      const gift = await seedGift({ isPublished: false })

      const { res, order } = await placeOrder(gift.id, [kit])

      expect(res.status).toBe(201)
      expect(order!.items.some((i) => i.isGift)).toBe(false)
    })

    it('тот же реактив в корзине и в подарок — две отдельные строки, платная не меняется', async () => {
      const kit = await seedProduct({ priceRub: 3000 })
      const gift = await seedGift({ slug: 'gidroksid-natriya', priceRub: 199 })

      const { res, order } = await placeOrder(gift.id, [kit, gift])

      expect(res.status).toBe(201)
      expect(order!.subtotalRub).toBe(3000 + 199)
      const lines = order!.items.filter((i) => i.productId === gift.id)
      expect(lines).toHaveLength(2)
      expect(lines.find((i) => i.isGift)!.lineTotalRub).toBe(0)
      expect(lines.find((i) => !i.isGift)!.lineTotalRub).toBe(199)
    })

    it('вес подарка не попадает в расчёт доставки для покупателя, но едет в местах для СДЭК', async () => {
      const post = vi.fn().mockResolvedValue({ total_sum: 413 })
      setCdekClientForTests({ post, get: vi.fn(), raw: vi.fn() })
      const kit = await seedProduct({ priceRub: 3000, weightG: 500 })
      const gift = await seedGift({ weightG: 100 })

      const { res, order } = await placeOrder(gift.id, [kit])

      expect(res.status).toBe(201)
      // Превью в чекауте считает без подарка — заказ не должен выйти дороже.
      const [, calc] = post.mock.calls[0]
      expect(calc.packages).toEqual([{ weight: 530, length: 10, width: 10, height: 4 }])
      const sent = order!.deliveryAddress.packages!.flatMap((p) => p.items.map((i) => i.productId))
      expect(sent).toEqual(expect.arrayContaining([kit.id, gift.id]))
    })

    it('если реактив в корзине и в подарок, в местах для СДЭК это одна позиция на все штуки', async () => {
      setCdekClientForTests({
        post: vi.fn().mockResolvedValue({ total_sum: 413 }),
        get: vi.fn(),
        raw: vi.fn(),
      })
      const kit = await seedProduct({ priceRub: 3000, weightG: 500 })
      const gift = await seedGift({ slug: 'gidroksid-natriya', priceRub: 199, weightG: 100 })

      const { order } = await placeOrder(gift.id, [kit, gift])

      const lines = order!.deliveryAddress.packages!.flatMap((p) => p.items)
      expect(lines.filter((l) => l.productId === gift.id)).toEqual([
        { productId: gift.id, quantity: 2 },
      ])
    })

    it('giftProductId не uuid — заказ принимается без подарка, а не падает', async () => {
      const kit = await seedProduct({ priceRub: 3000 })

      const { res, order } = await placeOrder('iodat-kaliya', [kit])

      expect(res.status).toBe(201)
      expect(order!.items.some((i) => i.isGift)).toBe(false)
    })
  })
})

describe('checkout и личный кабинет', () => {
  beforeAll(async () => {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize()
  })
  afterAll(async () => {
    if (AppDataSource.isInitialized) await AppDataSource.destroy()
  })
  beforeEach(async () => {
    await resetAccountTables()
    await AppDataSource.query('TRUNCATE products RESTART IDENTITY CASCADE')
    stubCityPoints(['MSK123'])
  })
  afterEach(() => {
    setMailerForTests(null)
    setCdekClientForTests(null)
    clearCdekLocationCache()
  })

  it('с сессией — заказ привязан, пустые имя и телефон профиля заполнены', async () => {
    const app = createApp()
    const auth = await loginAsCustomer(app, 'buyer@test.local')
    const product = await seedProduct()
    const res = await request(app)
      .post('/api/checkout')
      .set('Cookie', auth.cookie)
      .send(checkoutBody([{ productId: product.id, quantity: 1 }]))
    expect(res.status).toBe(201)
    const order = await AppDataSource.getRepository(Order).findOneByOrFail({
      orderNumber: res.body.data.orderNumber,
    })
    const c = await AppDataSource.getRepository(Customer).findOneByOrFail({
      email: 'buyer@test.local',
    })
    expect(order.customerId).toBe(c.id)
    expect(order.placedSignedIn).toBe(true)
    expect(c.name).toBe('Иван Иванов')
    expect(c.phone).toBe('+79001234567')
  })

  // Ruling (final-fix-brief item 1): гость может привязать неоплаченный заказ
  // к чужому подтверждённому email, просто угадав его — такой заказ не
  // должен считаться "оформленным вживую" владельцем аккаунта, иначе
  // lastDeliveryFor подставит жертве адрес атакующего при следующем чекауте.
  it('без сессии, но email совпадает с подтверждённым аккаунтом — привязан, но не placedSignedIn', async () => {
    const app = createApp()
    const c = await AppDataSource.getRepository(Customer).save({ email: 'ivan@example.com' })
    const product = await seedProduct()
    const body = checkoutBody([{ productId: product.id, quantity: 1 }])
    body.customer.email = 'IVAN@example.com'
    const res = await request(app).post('/api/checkout').send(body)
    const order = await AppDataSource.getRepository(Order).findOneByOrFail({
      orderNumber: res.body.data.orderNumber,
    })
    expect(order.customerId).toBe(c.id)
    expect(order.placedSignedIn).toBe(false)
  })

  describe('галочка «Создать личный кабинет»', () => {
    const emailVerifiedOf = async (id: string) =>
      (await AppDataSource.query('SELECT email_verified FROM customers WHERE id = $1', [id]))[0]
        .email_verified as boolean

    async function placeWithAccount(app: ReturnType<typeof createApp>, email = 'new@example.com') {
      const product = await seedProduct()
      const body = {
        ...checkoutBody([{ productId: product.id, quantity: 1 }]),
        createAccount: true,
      }
      body.customer.email = email
      return request(app).post('/api/checkout').send(body)
    }

    it('новая почта — аккаунт с неподтверждённой почтой, заказ в нём, браузер вошёл', async () => {
      const app = createApp()
      const res = await placeWithAccount(app, 'New@Example.com')
      expect(res.status).toBe(201)
      expect(res.body.data.account).toBe('created')
      const c = await AppDataSource.getRepository(Customer).findOneByOrFail({
        email: 'new@example.com',
      })
      expect(c.name).toBe('Иван Иванов')
      expect(await emailVerifiedOf(c.id)).toBe(false)
      const order = await AppDataSource.getRepository(Order).findOneByOrFail({
        orderNumber: res.body.data.orderNumber,
      })
      expect(order.customerId).toBe(c.id)
      expect(order.placedSignedIn).toBe(true)

      const auth = customerAuthFrom(res.headers['set-cookie'])
      const me = await request(app).get('/api/account/me').set(customerHeaders(auth))
      expect(me.status).toBe(200)
      expect(me.body.data).toMatchObject({ email: 'new@example.com', emailVerified: false })
      // Привязать Telegram до подтверждения почты нельзя.
      const tg = await request(app)
        .post('/api/account/link/telegram/start')
        .set(customerHeaders(auth))
      expect(tg.status).toBe(403)
      expect(tg.body.error.code).toBe('email_unverified')
    })

    it('почта уже занята — не входим, отвечаем exists', async () => {
      const app = createApp()
      await AppDataSource.getRepository(Customer).save({ email: 'ivan@example.com' })
      const res = await placeWithAccount(app, 'ivan@example.com')
      expect(res.body.data.account).toBe('exists')
      const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? [])
      expect(cookies.some((c) => c.startsWith('ximi4ka_customer_session='))).toBe(false)
      expect(await AppDataSource.getRepository(Customer).count()).toBe(1)
    })

    it('без галочки — как раньше: аккаунт не создаётся, поля account нет', async () => {
      const app = createApp()
      const product = await seedProduct()
      const body = checkoutBody([{ productId: product.id, quantity: 1 }])
      body.customer.email = 'new@example.com'
      const res = await request(app).post('/api/checkout').send(body)
      expect(res.body.data.account).toBeUndefined()
      expect(await AppDataSource.getRepository(Customer).count()).toBe(0)
    })

    // Чужой человек ввёл адрес жертвы с галочкой: следующие гостевые заказы на этот
    // адрес к его аккаунту не прилипают, а вход жертвы по коду выкидывает его.
    it('неподтверждённый аккаунт не забирает гостевые заказы; вход кодом гасит чужую сессию', async () => {
      const app = createApp()
      const placed = await placeWithAccount(app, 'victim@example.com')
      const intruder = customerAuthFrom(placed.headers['set-cookie'])
      const c = await AppDataSource.getRepository(Customer).findOneByOrFail({
        email: 'victim@example.com',
      })

      const product = await seedProduct()
      const guestBody = checkoutBody([{ productId: product.id, quantity: 1 }])
      guestBody.customer.email = 'victim@example.com'
      const guest = await request(app).post('/api/checkout').send(guestBody)
      const guestOrder = await AppDataSource.getRepository(Order).findOneByOrFail({
        orderNumber: guest.body.data.orderNumber,
      })
      expect(guestOrder.customerId).toBeNull()

      const owner = await loginAsCustomer(app, 'victim@example.com')
      expect(await emailVerifiedOf(c.id)).toBe(true)
      expect(
        (await request(app).get('/api/account/me').set(customerHeaders(intruder))).status,
      ).toBe(401)
      expect((await request(app).get('/api/account/me').set(customerHeaders(owner))).status).toBe(
        200,
      )
      // Гостевой заказ подтянулся к подтверждённому владельцу.
      const claimed = await AppDataSource.getRepository(Order).findOneByOrFail({
        id: guestOrder.id,
      })
      expect(claimed.customerId).toBe(c.id)
    })
  })

  it('без сессии и с незнакомым email — гостевой заказ, аккаунт не создаётся', async () => {
    const app = createApp()
    const product = await seedProduct()
    const res = await request(app)
      .post('/api/checkout')
      .send(checkoutBody([{ productId: product.id, quantity: 1 }]))
    const order = await AppDataSource.getRepository(Order).findOneByOrFail({
      orderNumber: res.body.data.orderNumber,
    })
    expect(order.customerId).toBeNull()
    expect(await AppDataSource.getRepository(Customer).count()).toBe(0)
  })

  it('с сессией: чужой не +7 телефон из заказа в страну ЕАЭС в профиль не попадает', async () => {
    const app = createApp()
    const auth = await loginAsCustomer(app, 'buyer@test.local')
    const product = await seedProduct()
    const res = await request(app)
      .post('/api/checkout')
      .set('Cookie', auth.cookie)
      .send(cisBody([{ productId: product.id, quantity: 1 }]))
    expect(res.status).toBe(201)
    const c = await AppDataSource.getRepository(Customer).findOneByOrFail({
      email: 'buyer@test.local',
    })
    expect(c.name).toBe('Алесь Новик')
    expect(c.phone).toBeNull()
  })

  it('с сессией профиль с уже заполненным именем не перетирается', async () => {
    const app = createApp()
    const auth = await loginAsCustomer(app, 'buyer@test.local')
    await AppDataSource.getRepository(Customer).update(
      { email: 'buyer@test.local' },
      { name: 'Пётр' },
    )
    const product = await seedProduct()
    await request(app)
      .post('/api/checkout')
      .set('Cookie', auth.cookie)
      .send(checkoutBody([{ productId: product.id, quantity: 1 }]))
    const c = await AppDataSource.getRepository(Customer).findOneByOrFail({
      email: 'buyer@test.local',
    })
    expect(c.name).toBe('Пётр')
  })
})
