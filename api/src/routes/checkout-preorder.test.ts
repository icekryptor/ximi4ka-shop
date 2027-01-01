import 'reflect-metadata'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import request from 'supertest'
import { AppDataSource } from '../config/dataSource.js'
import { Order } from '../entities/Order.js'
import { Product } from '../entities/Product.js'
import { ProductCategory } from '../entities/ProductCategory.js'
import { createApp } from '../app.js'
import { CdekError } from '../lib/cdek/client.js'
import { setCdekClientForTests } from '../lib/cdek/index.js'
import { clearCdekLocationCache } from '../lib/cdek/locations.js'
import { loadYcpLines } from '../lib/ycp/pricing.js'

const app = createApp()

async function seed(slug: string, priceRub: number, categories: string[] = []): Promise<Product> {
  const repo = AppDataSource.getRepository(Product)
  const product = await repo.save(
    repo.create({
      slug,
      name: slug,
      sku: slug,
      priceRub,
      stockStatus: 'in_stock',
      isPublished: true,
      ycpEnabled: true,
      longDescriptionBlocks: [],
      translations: {},
    }),
  )
  const catRepo = AppDataSource.getRepository(ProductCategory)
  for (const c of categories) {
    await catRepo.save(catRepo.create({ slug: c, name: c, translations: {}, products: [product] }))
  }
  return product
}

const body = (productId: string, quantity: number, extra: Record<string, unknown> = {}) => ({
  items: [{ productId, quantity }],
  customer: { name: 'Иван Иванов', phone: '+79001234567', email: 'ivan@example.com' },
  delivery: { method: 'cdek_courier', address: 'Москва, ул. Тверская, 1' },
  preorderAccepted: true,
  ...extra,
})

const checkout = (b: object) => request(app).post('/api/checkout').send(b)

async function orderByNumber(orderNumber: string): Promise<Order> {
  return AppDataSource.getRepository(Order).findOneOrFail({
    where: { orderNumber },
    relations: { items: true },
  })
}

beforeAll(async () => {
  if (!AppDataSource.isInitialized) await AppDataSource.initialize()
})
afterAll(async () => {
  setCdekClientForTests(null)
  if (AppDataSource.isInitialized) await AppDataSource.destroy()
})
beforeEach(async () => {
  await AppDataSource.query(
    'TRUNCATE order_items, orders, products, product_categories RESTART IDENTITY CASCADE',
  )
  clearCdekLocationCache()
  const down = async () => {
    throw new CdekError(503, 'down', 'СДЭК недоступен')
  }
  setCdekClientForTests({ get: down, post: down } as never)
  vi.stubEnv('PREORDER', '')
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-31T09:00:00Z') })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

describe('предзаказ', () => {
  it('каталог, товар, категория и поиск отдают одну цену со скидкой и цену «до»', async () => {
    await seed('all-4-kits', 8880, ['kits'])
    const price = { priceRub: 7992, compareAtPriceRub: 8880 }
    const list = await request(app).get('/api/public/products')
    expect(list.body.data[0]).toMatchObject(price)
    const one = await request(app).get('/api/public/products/all-4-kits')
    expect(one.body.data).toMatchObject(price)
    const category = await request(app).get('/api/public/categories/kits/products')
    expect(category.body.data[0]).toMatchObject(price)
    const search = await request(app).get('/api/public/search').query({ q: 'all-4' })
    expect(search.body.data.products[0].priceRub).toBe(7992)
    // В базе цена прежняя — возвращать после предзаказа нечего.
    const row = await AppDataSource.getRepository(Product).findOneByOrFail({ slug: 'all-4-kits' })
    expect(row.priceRub).toBe(8880)
  })

  it('заказ: скидка складывается с партнёрским промокодом, дата отправки — в снимке и статусе', async () => {
    const p = await seed('all-4-kits', 8880)
    const res = await checkout(body(p.id, 1, { promoCode: 'MarkovC', goodsTotalRub: 7992 }))
    expect(res.status).toBe(201)
    const order = await orderByNumber(res.body.data.orderNumber)
    expect(order.subtotalRub).toBe(7992)
    expect(order.promoDiscountRub).toBe(500)
    expect(order.totalRub).toBe(7492)
    expect(order.items[0]!.productSnapshot.preorderShipOn).toBe('2027-01-14')
    const status = await request(app)
      .get(`/api/public/orders/${order.orderNumber}/status`)
      .query({ t: order.publicToken })
    expect(status.body.data.preorderShipOn).toBe('2027-01-14')
    const anonymous = await request(app).get(`/api/public/orders/${order.orderNumber}/status`)
    expect(anonymous.body.data).not.toHaveProperty('preorderShipOn')
  })

  it('оптовая скидка считается поверх цены предзаказа', async () => {
    const p = await seed('soda', 100, ['reagents'])
    const res = await checkout(body(p.id, 50))
    const order = await orderByNumber(res.body.data.orderNumber)
    expect(order.subtotalRub).toBe(4500)
    expect(order.discountRub).toBe(1350) // 30% от 4500
  })

  it('партия пробирок тоже дешевле на скидку предзаказа', async () => {
    const p = await seed('probirka', 25)
    const res = await checkout(body(p.id, 5))
    const order = await orderByNumber(res.body.data.orderNumber)
    // Партия из 5 стоит 99 ₽, минус 10% — 89 ₽.
    expect(order.subtotalRub - order.discountRub).toBe(89)
  })

  it('без согласия с датой отправки заказ не создаётся', async () => {
    const p = await seed('kit', 5000)
    const res = await checkout(body(p.id, 1, { preorderAccepted: undefined }))
    expect(res.status).toBe(409)
    expect(res.body.error.code).toBe('preorder_not_accepted')
    expect(res.body.error.message).toContain('14 января')
    expect(res.body.error.details).toEqual({ percent: 10, shipOn: '2027-01-14' })
    expect(await AppDataSource.getRepository(Order).count()).toBe(0)
  })

  it('с 7 января скидка 5%: сумма со старыми 10% — 409, с новой заказ проходит', async () => {
    vi.setSystemTime(new Date('2027-01-06T21:00:00Z'))
    const p = await seed('kit', 6000)
    const stale = await checkout(body(p.id, 1, { goodsTotalRub: 5400 }))
    expect(stale.status).toBe(409)
    expect(stale.body.error.code).toBe('price_changed')
    const res = await checkout(body(p.id, 1, { goodsTotalRub: 5700 }))
    expect(res.status).toBe(201)
    const order = await orderByNumber(res.body.data.orderNumber)
    expect(order.totalRub).toBe(5700)
    expect(order.items[0]!.productSnapshot.preorderShipOn).toBe('2027-01-14')
  })

  it('14 января: обычная цена, согласие не нужно; старая сумма на экране — 409', async () => {
    vi.setSystemTime(new Date('2027-01-13T21:00:00Z'))
    const p = await seed('kit', 6000)
    const stale = await checkout(body(p.id, 1, { goodsTotalRub: 5400 }))
    expect(stale.status).toBe(409)
    expect(stale.body.error.code).toBe('price_changed')
    const res = await checkout(body(p.id, 1, { goodsTotalRub: 6000, preorderAccepted: undefined }))
    expect(res.status).toBe(201)
    const order = await orderByNumber(res.body.data.orderNumber)
    expect(order.totalRub).toBe(6000)
    expect(order.items[0]!.productSnapshot).not.toHaveProperty('preorderShipOn')
  })

  it('«Купить в 1 клик»: та же цена, обычная остаётся для зачёркивания', async () => {
    const p = await seed('kit', 5900)
    const line = (await loadYcpLines([{ id: p.id, quantity: 1 }])).get(p.id)!
    expect(line.finalPriceRub).toBe(5310)
    expect(line.regularPriceRub).toBe(5900)
  })
})
