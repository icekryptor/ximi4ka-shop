import 'reflect-metadata'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppDataSource } from '../../config/dataSource.js'
import { CdekShipment } from '../../entities/CdekShipment.js'
import { Order } from '../../entities/Order.js'
import { OrderItem } from '../../entities/OrderItem.js'
import { OrderNotification } from '../../entities/OrderNotification.js'
import { OrderSpin } from '../../entities/OrderSpin.js'
import { Product } from '../../entities/Product.js'
import { ProductCategory } from '../../entities/ProductCategory.js'
import { SiteSettings } from '../../entities/SiteSettings.js'
import { seedOrder } from '../../routes/testUtils.js'
import { resetMaterialTables, seedProduct } from '../materials/testUtils.js'
import { saveOrderWithStatusEvent } from '../notifications/outbox.js'
import {
  autoSpinDueOrders,
  ROULETTE_AUTOSPIN_INTERVAL_MS,
  startRouletteAutoSpinJob,
} from './autoSpin.js'
import type { performSpin } from './spins.js'

async function seedReagent(): Promise<Product> {
  const p = await seedProduct('khlorid-natriya', 100)
  await AppDataSource.getRepository(Product).update(p.id, { weightG: 150 })
  const repo = AppDataSource.getRepository(ProductCategory)
  const reagents =
    (await repo.findOne({ where: { slug: 'reagents' } })) ??
    (await repo.save(repo.create({ slug: 'reagents', name: 'reagents' })))
  await AppDataSource.query(
    'INSERT INTO product_category_links (product_id, category_id) VALUES ($1, $2)',
    [p.id, reagents.id],
  )
  return AppDataSource.getRepository(Product).findOneByOrFail({ id: p.id })
}

/** Оплаченный заказ на 2900 ₽ с pending-спином, возраст спина — minutes минут назад. */
async function paidOrderWithSpin(reagent: Product, minutes: number): Promise<Order> {
  const order = await seedOrder({ subtotalRub: 2900, totalRub: 2900 })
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
  order.status = 'paid'
  order.paidAt = new Date()
  await saveOrderWithStatusEvent(order, 'pending')
  await AppDataSource.query(
    `UPDATE order_spins SET created_at = now() - ($2::int * interval '1 minute') WHERE order_id = $1`,
    [order.id, minutes],
  )
  return order
}

const spinRow = (orderId: string) =>
  AppDataSource.getRepository(OrderSpin).findOneByOrFail({ orderId })
const events = (orderId: string, eventKey: string) =>
  AppDataSource.getRepository(OrderNotification)
    .find({ where: { orderId, eventKey: eventKey as never }, order: { channel: 'ASC' } })
    .then((rows) => rows.map((r) => r.channel))
const shipments = (orderId: string) => AppDataSource.getRepository(CdekShipment).findBy({ orderId })
const prizeLines = (orderId: string) =>
  AppDataSource.getRepository(OrderItem).findBy({ orderId, giftSource: 'roulette' })
/** performSpin, который всегда падает, — «ядовитая» строка. */
const broken = () =>
  vi.fn(async () => {
    throw new Error('boom')
  }) as unknown as typeof performSpin

describe('autoSpinDueOrders', () => {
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
    await AppDataSource.getRepository(SiteSettings).save({ id: 'default', rouletteEnabled: true })
    reagent = await seedReagent()
  })
  afterEach(async () => {
    await AppDataSource.getRepository(SiteSettings).save({ id: 'default', rouletteEnabled: false })
  })

  it('pending старше 15 минут крутится автоспином', async () => {
    const order = await paidOrderWithSpin(reagent, 16)
    expect(await autoSpinDueOrders()).toEqual({ spun: 1, failed: 0 })
    expect(await spinRow(order.id)).toMatchObject({ status: 'spun', spunBy: 'auto' })
  })

  it('pending моложе 15 минут остаётся pending', async () => {
    const order = await paidOrderWithSpin(reagent, 14)
    expect(await autoSpinDueOrders()).toEqual({ spun: 0, failed: 0 })
    expect(await spinRow(order.id)).toMatchObject({ status: 'pending', spunBy: null })
  })

  it('spun и skipped не трогаются', async () => {
    const a = await paidOrderWithSpin(reagent, 30)
    const b = await paidOrderWithSpin(reagent, 30)
    await AppDataSource.getRepository(OrderSpin).update(a.id, {
      status: 'spun',
      spunBy: 'customer',
    })
    await AppDataSource.getRepository(OrderSpin).update(b.id, { status: 'skipped', spunBy: 'auto' })
    const spy = vi.fn()
    expect(await autoSpinDueOrders(spy as unknown as typeof performSpin)).toEqual({
      spun: 0,
      failed: 0,
    })
    expect(spy).not.toHaveBeenCalled()
    expect(await spinRow(a.id)).toMatchObject({ status: 'spun', spunBy: 'customer' })
    expect(await spinRow(b.id)).toMatchObject({ status: 'skipped', spunBy: 'auto' })
  })

  it('падение на первом заказе не мешает второму', async () => {
    const first = await paidOrderWithSpin(reagent, 40)
    const second = await paidOrderWithSpin(reagent, 20)
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { performSpin: real } = await import('./spins.js')
    const flaky = vi.fn(async (...args: Parameters<typeof performSpin>) => {
      if (args[0] === first.id) throw new Error('boom')
      return real(...args)
    })

    expect(await autoSpinDueOrders(flaky as unknown as typeof performSpin)).toEqual({
      spun: 1,
      failed: 1,
    })
    expect(flaky).toHaveBeenCalledTimes(2)
    expect(flaky).toHaveBeenCalledWith(first.id, 'auto')
    expect(errSpy).toHaveBeenCalledWith(expect.stringContaining(first.id), expect.any(Error))
    expect(await spinRow(first.id)).toMatchObject({ status: 'pending' })
    expect(await spinRow(second.id)).toMatchObject({ status: 'spun', spunBy: 'auto' })
    errSpy.mockRestore()
  })

  describe('спин не проходит', () => {
    let errSpy: ReturnType<typeof vi.spyOn>
    beforeEach(() => {
      vi.stubEnv('CDEK_ORDERS_ENABLED', 'true')
      errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    })
    afterEach(() => {
      vi.unstubAllEnvs()
      errSpy.mockRestore()
    })

    it('падение — сигнал менеджеру roulette:stuck, один раз на заказ', async () => {
      const order = await paidOrderWithSpin(reagent, 20)
      const spin = broken()
      expect(await autoSpinDueOrders(spin)).toEqual({ spun: 0, failed: 1 })
      expect(await autoSpinDueOrders(spin)).toEqual({ spun: 0, failed: 1 })
      expect(spin).toHaveBeenCalledTimes(2)
      expect(await events(order.id, 'roulette:stuck')).toEqual(['telegram'])
    })

    it('моложе 60 минут — остаётся pending, СДЭК и status:paid придержаны', async () => {
      const order = await paidOrderWithSpin(reagent, 59)
      await autoSpinDueOrders(broken())
      expect(await spinRow(order.id)).toMatchObject({ status: 'pending', spunBy: null })
      expect(await events(order.id, 'status:paid')).toEqual([])
      expect(await shipments(order.id)).toHaveLength(0)
    })

    it('старше 60 минут и снова падает — skipped (auto), заказ уходит без приза: status:paid и СДЭК', async () => {
      const order = await paidOrderWithSpin(reagent, 61)
      expect(await autoSpinDueOrders(broken())).toEqual({ spun: 0, failed: 1 })
      expect(await spinRow(order.id)).toMatchObject({ status: 'skipped', spunBy: 'auto' })
      expect((await spinRow(order.id)).spunAt).toBeInstanceOf(Date)
      expect(await events(order.id, 'status:paid')).toEqual(['sheets', 'telegram'])
      expect(await shipments(order.id)).toMatchObject([{ state: 'queued' }])
      expect(await prizeLines(order.id)).toHaveLength(0)
      expect(await events(order.id, 'roulette:stuck')).toEqual(['telegram'])
      // второй проход строку уже не видит
      const spy = broken()
      await autoSpinDueOrders(spy)
      expect(spy).not.toHaveBeenCalled()
    })

    it('старше 60 минут, но заказ уже не оплачен — skipped, СДЭК и status:paid не ставятся', async () => {
      const order = await paidOrderWithSpin(reagent, 61)
      await AppDataSource.getRepository(Order).update(order.id, { status: 'cancelled' })
      await autoSpinDueOrders(broken())
      expect(await spinRow(order.id)).toMatchObject({ status: 'skipped', spunBy: 'auto' })
      expect(await events(order.id, 'status:paid')).toEqual([])
      expect(await shipments(order.id)).toHaveLength(0)
    })

    it('ядовитая старая строка уходит из pending и не мешает младшей', async () => {
      const poison = await paidOrderWithSpin(reagent, 90)
      const young = await paidOrderWithSpin(reagent, 20)
      const { performSpin: real } = await import('./spins.js')
      const flaky = vi.fn(async (...args: Parameters<typeof performSpin>) => {
        if (args[0] === poison.id) throw new Error('boom')
        return real(...args)
      })
      expect(await autoSpinDueOrders(flaky as unknown as typeof performSpin)).toEqual({
        spun: 1,
        failed: 1,
      })
      expect(await spinRow(poison.id)).toMatchObject({ status: 'skipped', spunBy: 'auto' })
      expect(await spinRow(young.id)).toMatchObject({ status: 'spun', spunBy: 'auto' })
    })
  })

  it('startRouletteAutoSpinJob отдаёт останавливаемый таймер', () => {
    const timer = startRouletteAutoSpinJob()
    expect(ROULETTE_AUTOSPIN_INTERVAL_MS).toBe(60_000)
    expect(timer.hasRef()).toBe(false)
    clearInterval(timer)
  })
})
