import 'reflect-metadata'
import request from 'supertest'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { ROULETTE_REEL_LENGTH, ROULETTE_WIN_INDEX } from '@ximi4ka-shop/shared/types/roulette'
import { createApp } from '../../app.js'
import { AppDataSource } from '../../config/dataSource.js'
import { Order } from '../../entities/Order.js'
import { OrderItem } from '../../entities/OrderItem.js'
import { OrderSpin } from '../../entities/OrderSpin.js'
import { Product } from '../../entities/Product.js'
import { ProductCategory } from '../../entities/ProductCategory.js'
import { resetMaterialTables, seedProduct } from '../../lib/materials/testUtils.js'
import { seedOrder } from '../testUtils.js'

describe('спин на публичной странице заказа', () => {
  const app = createApp()
  let reagent: Product

  beforeAll(async () => {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize()
  })
  afterAll(async () => {
    if (AppDataSource.isInitialized) await AppDataSource.destroy()
  })
  beforeEach(async () => {
    await AppDataSource.query('TRUNCATE orders RESTART IDENTITY CASCADE')
    await resetMaterialTables()
    const repo = AppDataSource.getRepository(ProductCategory)
    const reagents =
      (await repo.findOne({ where: { slug: 'reagents' } })) ??
      (await repo.save(repo.create({ slug: 'reagents', name: 'reagents' })))
    reagent = await seedProduct('khlorid-natriya', 100)
    await AppDataSource.getRepository(Product).update(reagent.id, { weightG: 150 })
    await AppDataSource.query(
      'INSERT INTO product_category_links (product_id, category_id) VALUES ($1, $2)',
      [reagent.id, reagents.id],
    )
  })

  // Оплаченный заказ; withSpin — со строкой спина в pending.
  async function paidOrder(withSpin: boolean): Promise<Order> {
    const order = await seedOrder({
      status: 'paid',
      paymentProvider: 'tbank',
      subtotalRub: 2900,
      totalRub: 2900,
    })
    await AppDataSource.getRepository(OrderItem).save({
      orderId: order.id,
      productId: reagent.id,
      productSnapshot: { name: reagent.name, sku: null, priceRub: reagent.priceRub },
      quantity: 1,
      unitPriceRub: 2900,
      lineTotalRub: 2900,
      isGift: false,
      giftSource: null,
    })
    if (withSpin) {
      await AppDataSource.getRepository(OrderSpin).insert({ orderId: order.id, status: 'pending' })
    }
    return order
  }

  const spin = (number: string, t?: string) =>
    request(app)
      .post(`/api/public/orders/${number}/spin`)
      .query(t === undefined ? {} : { t })
  const status = (number: string, t?: string) =>
    request(app)
      .get(`/api/public/orders/${number}/status`)
      .query(t === undefined ? {} : { t })
  const spinStatus = async (orderId: string) =>
    (await AppDataSource.getRepository(OrderSpin).findOneByOrFail({ orderId })).status

  describe('POST /:number/spin', () => {
    it('без t, с чужим t, с t другой длины и многобайтным — 404, спин остаётся pending', async () => {
      const order = await paidOrder(true)
      const len = order.publicToken.length
      for (const t of [undefined, 'x'.repeat(len), 'x', 'я'.repeat(len)]) {
        const res = await spin(order.orderNumber, t)
        expect(res.status).toBe(404)
        expect(res.body.error.code).toBe('order_not_found')
      }
      expect(await spinStatus(order.id)).toBe('pending')
    })

    it('несуществующий заказ — 404', async () => {
      const res = await spin('XM-NOPE', 'abc')
      expect(res.status).toBe(404)
    })

    it('заказ без спина — 404 spin_not_found', async () => {
      const order = await paidOrder(false)
      const res = await spin(order.orderNumber, order.publicToken)
      expect(res.status).toBe(404)
      expect(res.body.error.code).toBe('spin_not_found')
    })

    it('с верным t крутит: лента, выигрыш на 44-й, spunBy customer; повтор — то же тело', async () => {
      const order = await paidOrder(true)
      const res = await spin(order.orderNumber, order.publicToken)

      expect(res.status).toBe(200)
      expect(res.body.data.status).toBe('spun')
      expect(res.body.data.spunBy).toBe('customer')
      expect(res.body.data.reel).toHaveLength(ROULETTE_REEL_LENGTH)
      expect(res.body.data.winIndex).toBe(ROULETTE_WIN_INDEX)
      expect(res.body.data.prize.tier).toBeTruthy()
      expect(JSON.stringify(res.body)).not.toMatch(/priceRub|sku/)
      expect(await spinStatus(order.id)).toBe('spun')

      const again = await spin(order.orderNumber, order.publicToken)
      expect(again.status).toBe(200)
      expect(again.body).toEqual(res.body)
    })
  })

  describe('GET /:number/status', () => {
    it('с верным t до спина — pending, после — spun с призом', async () => {
      const order = await paidOrder(true)
      const before = await status(order.orderNumber, order.publicToken)
      expect(before.body.data.spin).toEqual({ status: 'pending' })

      await spin(order.orderNumber, order.publicToken)
      const after = await status(order.orderNumber, order.publicToken)
      expect(after.body.data.spin.status).toBe('spun')
      expect(after.body.data.spin.prize.tier).toBeTruthy()
    })

    it('без t и с чужим t поля spin нет', async () => {
      const order = await paidOrder(true)
      const bare = await status(order.orderNumber)
      expect(bare.body.data).not.toHaveProperty('spin')
      const wrong = await status(order.orderNumber, 'x'.repeat(order.publicToken.length))
      expect(wrong.body.data).not.toHaveProperty('spin')
    })

    it('заказ без спина (в том числе неоплаченный) с t — spin: null', async () => {
      const unpaid = await seedOrder({ status: 'pending', paymentProvider: 'tbank' })
      const res = await status(unpaid.orderNumber, unpaid.publicToken)
      expect(res.status).toBe(200)
      expect(res.body.data.spin).toBeNull()
    })
  })
})
