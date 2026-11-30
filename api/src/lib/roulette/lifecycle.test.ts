import 'reflect-metadata'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import request from 'supertest'
import { createApp } from '../../app.js'
import { AppDataSource } from '../../config/dataSource.js'
import { CdekShipment } from '../../entities/CdekShipment.js'
import { MaterialGrant } from '../../entities/MaterialGrant.js'
import { MetrikaConversion } from '../../entities/MetrikaConversion.js'
import { Order } from '../../entities/Order.js'
import { OrderItem } from '../../entities/OrderItem.js'
import { OrderNotification } from '../../entities/OrderNotification.js'
import { OrderSpin } from '../../entities/OrderSpin.js'
import { Product } from '../../entities/Product.js'
import { SiteSettings } from '../../entities/SiteSettings.js'
import { authHeaders, loginAsAdmin, seedOrder } from '../../routes/testUtils.js'
import { giftThresholdBaseRub, GIFT_THRESHOLD_RUB } from '../gift.js'
import { resetMaterialTables, seedMaterial, seedProduct } from '../materials/testUtils.js'
import { saveOrderWithStatusEvent } from '../notifications/outbox.js'
import { createPendingSpinIfEligible, releaseHeldOrder } from './spins.js'

const PAID_AT = new Date()

async function setRoulette(enabled: boolean): Promise<void> {
  await AppDataSource.getRepository(SiteSettings).save({ id: 'default', rouletteEnabled: enabled })
}

interface LineOpts {
  quantity?: number
  unitPriceRub?: number
  lineTotalRub?: number | null
  isGift?: boolean
}

async function line(orderId: string, product: Product, opts: LineOpts = {}): Promise<void> {
  const unitPriceRub = opts.unitPriceRub ?? product.priceRub
  await AppDataSource.getRepository(OrderItem).save({
    orderId,
    productId: product.id,
    productSnapshot: { name: product.name, sku: null, priceRub: unitPriceRub },
    quantity: opts.quantity ?? 1,
    unitPriceRub,
    lineTotalRub: opts.lineTotalRub ?? null,
    isGift: opts.isGift ?? false,
    giftSource: opts.isGift ? 'threshold' : null,
  })
}

/** Заказ СДЭК с рекламным кликом: Метрика ставит конверсию (R8). */
function placeOrder(overrides: Partial<Order> = {}): Promise<Order> {
  return seedOrder({
    subtotalRub: 2900,
    totalRub: 2900,
    attribution: {
      last: { at: new Date(PAID_AT.getTime() - 60_000).toISOString(), landing: '/', yclid: '123' },
    },
    ...overrides,
  })
}

async function pay(order: Order, previous: Order['status'] = 'pending'): Promise<void> {
  order.status = 'paid'
  order.paidAt = PAID_AT
  await saveOrderWithStatusEvent(order, previous)
}

const spins = (orderId: string) => AppDataSource.getRepository(OrderSpin).findBy({ orderId })
const shipments = (orderId: string) => AppDataSource.getRepository(CdekShipment).findBy({ orderId })
const paidEvents = (orderId: string) =>
  AppDataSource.getRepository(OrderNotification)
    .find({ where: { orderId, eventKey: 'status:paid' }, order: { channel: 'ASC' } })
    .then((rows) => rows.map((r) => r.channel))
const conversions = (orderId: string) =>
  AppDataSource.getRepository(MetrikaConversion).findBy({ orderId })
const grants = (orderId: string) => AppDataSource.getRepository(MaterialGrant).findBy({ orderId })

describe('спин при оплате придерживает СДЭК и status:paid', () => {
  let kit: Product

  beforeAll(async () => {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize()
  })
  afterAll(async () => {
    if (AppDataSource.isInitialized) await AppDataSource.destroy()
  })
  beforeEach(async () => {
    await AppDataSource.query('TRUNCATE orders RESTART IDENTITY CASCADE')
    await resetMaterialTables()
    vi.stubEnv('CDEK_ORDERS_ENABLED', 'true')
    vi.stubEnv('METRIKA_OFFLINE_ENABLED', 'true')
    await setRoulette(true)
    kit = await seedProduct('himichka-30', 2900)
    await seedMaterial({ title: 'Химичка', products: [kit] })
  })
  afterEach(async () => {
    vi.unstubAllEnvs()
    await setRoulette(false)
  })

  it('порог в рублях берётся из gift.ts', () => {
    expect(GIFT_THRESHOLD_RUB).toBe(2900)
  })

  it('ровно 2900 ₽ за товары — спин pending, СДЭК и карточка придержаны, Метрика и материалы — нет', async () => {
    const order = await placeOrder()
    await line(order.id, kit)

    await pay(order)

    expect(await spins(order.id)).toMatchObject([{ status: 'pending', tier: null }])
    expect(await shipments(order.id)).toHaveLength(0)
    expect(await paidEvents(order.id)).toEqual([])
    expect(await conversions(order.id)).toHaveLength(1)
    expect(await grants(order.id)).toHaveLength(1)
    const saved = await AppDataSource.getRepository(Order).findOneByOrFail({ id: order.id })
    expect(saved.status).toBe('paid')
  })

  it('2899 ₽ — спина нет, СДЭК и status:paid в оба канала, как раньше', async () => {
    const order = await placeOrder({ subtotalRub: 2899, totalRub: 2899 })
    await line(order.id, kit, { unitPriceRub: 2899 })

    await pay(order)

    expect(await spins(order.id)).toHaveLength(0)
    expect(await shipments(order.id)).toMatchObject([{ state: 'queued' }])
    expect(await paidEvents(order.id)).toEqual(['sheets', 'telegram'])
    expect(await conversions(order.id)).toHaveLength(1)
    expect(await grants(order.id)).toHaveLength(1)
  })

  it('2850 ₽ товаров + добавка 200 ₽ — спина нет: добавки и подарок в базу не входят', async () => {
    const addon = await seedProduct('gift-wrap', 200)
    await AppDataSource.getRepository(Product).update(addon.id, { isAddon: true })
    const gift = await seedProduct('iodat-kaliya', 300)
    const order = await placeOrder({ subtotalRub: 3050, totalRub: 3050 })
    await line(order.id, kit, { unitPriceRub: 2850 })
    await line(order.id, addon)
    // Строка подарка с ненулевой суммой: даже так в базу не идёт.
    await line(order.id, gift, { unitPriceRub: 300, isGift: true })

    expect(await giftThresholdBaseRub(AppDataSource.manager, order.id)).toBe(2850)
    await pay(order)

    expect(await spins(order.id)).toHaveLength(0)
    expect(await shipments(order.id)).toHaveLength(1)
    expect(await paidEvents(order.id)).toEqual(['sheets', 'telegram'])
  })

  it('3000 ₽ после оптовой скидки при subtotalRub 3300 — база 3000 (lineTotalRub)', async () => {
    const reagent = await seedProduct('azotnaya-kislota-10', 1100)
    const order = await placeOrder({ subtotalRub: 3300, discountRub: 300, totalRub: 3000 })
    await line(order.id, reagent, { quantity: 3, lineTotalRub: 3000 })

    expect(await giftThresholdBaseRub(AppDataSource.manager, order.id)).toBe(3000)
    await pay(order)

    expect(await spins(order.id)).toMatchObject([{ status: 'pending' }])
  })

  it('строки без lineTotalRub считаются как цена × количество', async () => {
    const reagent = await seedProduct('gidroksid-natriya', 1000)
    const order = await placeOrder()
    await line(order.id, reagent, { quantity: 2 })
    await line(order.id, kit, { unitPriceRub: 950, lineTotalRub: 900 })

    expect(await giftThresholdBaseRub(AppDataSource.manager, order.id)).toBe(2900)
  })

  it('подарок не выбран, 3500 ₽ — спин есть', async () => {
    const order = await placeOrder({ subtotalRub: 3500, totalRub: 3500 })
    await line(order.id, kit, { unitPriceRub: 3500 })

    await pay(order)

    expect(await spins(order.id)).toMatchObject([{ status: 'pending' }])
    expect(await shipments(order.id)).toHaveLength(0)
    expect(await paidEvents(order.id)).toEqual([])
  })

  it('рулетка выключена — спина нет, всё ставится как раньше', async () => {
    await setRoulette(false)
    const order = await placeOrder()
    await line(order.id, kit)

    await pay(order)

    expect(await spins(order.id)).toHaveLength(0)
    expect(await shipments(order.id)).toHaveLength(1)
    expect(await paidEvents(order.id)).toEqual(['sheets', 'telegram'])
  })

  it('нет строки настроек — рулетка считается выключенной', async () => {
    await AppDataSource.query(`DELETE FROM site_settings`)
    const order = await placeOrder()
    await line(order.id, kit)

    await pay(order)

    expect(await spins(order.id)).toHaveLength(0)
    expect(await paidEvents(order.id)).toEqual(['sheets', 'telegram'])
  })

  it('заказ из Яндекса (source ycp) — спина нет', async () => {
    const order = await placeOrder({ source: 'ycp' })
    await line(order.id, kit)

    await pay(order)

    expect(await spins(order.id)).toHaveLength(0)
    expect(await shipments(order.id)).toHaveLength(1)
    expect(await paidEvents(order.id)).toEqual(['sheets', 'telegram'])
  })

  it('повторный paid → paid — no-op: второй строки нет, ничего не ставится', async () => {
    const order = await placeOrder()
    await line(order.id, kit)
    await pay(order)

    await pay(order, 'paid')

    expect(await spins(order.id)).toHaveLength(1)
    expect(await shipments(order.id)).toHaveLength(0)
    expect(await paidEvents(order.id)).toEqual([])
  })

  it('вебхук и сверка одновременно отметили оплату — один спин, ничего не поставлено', async () => {
    const order = await placeOrder()
    await line(order.id, kit)
    order.status = 'paid'
    order.paidAt = PAID_AT

    await Promise.all([
      saveOrderWithStatusEvent(order, 'pending'),
      saveOrderWithStatusEvent(order, 'pending'),
    ])

    expect(await spins(order.id)).toMatchObject([{ status: 'pending' }])
    expect(await shipments(order.id)).toHaveLength(0)
    expect(await paidEvents(order.id)).toEqual([])
  })

  it('оплата пришла после отмены (cancelled → paid) — спин есть', async () => {
    const order = await placeOrder({ status: 'cancelled' })
    await line(order.id, kit)

    await pay(order, 'cancelled')

    expect(await spins(order.id)).toMatchObject([{ status: 'pending' }])
    expect(await shipments(order.id)).toHaveLength(0)
    expect(await paidEvents(order.id)).toEqual([])
  })

  it('спин уже прокручен, снова оплата после отмены — false, события ставятся как обычно', async () => {
    const order = await placeOrder({ status: 'cancelled' })
    await line(order.id, kit)
    await AppDataSource.getRepository(OrderSpin).save({
      orderId: order.id,
      status: 'spun',
      tier: 'common',
      spunBy: 'customer',
      spunAt: new Date(),
    })

    order.status = 'paid'
    expect(await createPendingSpinIfEligible(AppDataSource.manager, order)).toBe(false)

    await pay(order, 'cancelled')

    expect(await spins(order.id)).toMatchObject([{ status: 'spun' }])
    expect(await shipments(order.id)).toHaveLength(1)
    expect(await paidEvents(order.id)).toEqual(['sheets', 'telegram'])
  })

  it('заказ уже заведён в СДЭК (оплата после отмены отправленного) — спина нет, события как обычно', async () => {
    const order = await placeOrder({ status: 'cancelled' })
    await line(order.id, kit)
    await AppDataSource.getRepository(CdekShipment).save({ orderId: order.id, state: 'created' })

    order.status = 'paid'
    expect(await createPendingSpinIfEligible(AppDataSource.manager, order)).toBe(false)
    await pay(order, 'cancelled')

    expect(await spins(order.id)).toHaveLength(0)
    expect(await shipments(order.id)).toMatchObject([{ state: 'created' }])
    expect(await paidEvents(order.id)).toEqual(['sheets', 'telegram'])
  })

  it('ручная отметка оплаты в админке тоже выдаёт спин и придерживает СДЭК и карточку', async () => {
    const app = createApp()
    const auth = await loginAsAdmin(app)
    const order = await placeOrder()
    await line(order.id, kit)

    const res = await request(app)
      .patch(`/api/admin/orders/${order.id}/status`)
      .set(authHeaders(auth))
      .send({ status: 'paid', comment: 'Оплата по счёту' })

    expect(res.status).toBe(200)
    expect(res.body.data.status).toBe('paid')
    expect(await spins(order.id)).toMatchObject([{ status: 'pending' }])
    expect(await shipments(order.id)).toHaveLength(0)
    expect(await paidEvents(order.id)).toEqual([])
    expect(await grants(order.id)).toHaveLength(1)
  })

  it('releaseHeldOrder ставит придержанные СДЭК и status:paid, повтор — no-op', async () => {
    const order = await placeOrder()
    await line(order.id, kit)
    await pay(order)
    expect(await shipments(order.id)).toHaveLength(0)

    await AppDataSource.transaction((em) => releaseHeldOrder(em, order))
    await AppDataSource.transaction((em) => releaseHeldOrder(em, order))

    expect(await shipments(order.id)).toMatchObject([{ state: 'queued' }])
    expect(await paidEvents(order.id)).toEqual(['sheets', 'telegram'])
  })

  it('releaseHeldOrder при выключенном автосоздании СДЭК — только status:paid', async () => {
    const order = await placeOrder()
    await line(order.id, kit)
    await pay(order)
    vi.stubEnv('CDEK_ORDERS_ENABLED', '')

    await AppDataSource.transaction((em) => releaseHeldOrder(em, order))

    expect(await shipments(order.id)).toHaveLength(0)
    expect(await paidEvents(order.id)).toEqual(['sheets', 'telegram'])
  })

  it('releaseHeldOrder для доставки в ЕАЭС вручную — только status:paid', async () => {
    const order = await placeOrder({ deliveryMethod: 'cdek_manual_cis' })
    await line(order.id, kit)
    await pay(order)
    expect(await spins(order.id)).toMatchObject([{ status: 'pending' }])

    await AppDataSource.transaction((em) => releaseHeldOrder(em, order))

    expect(await shipments(order.id)).toHaveLength(0)
    expect(await paidEvents(order.id)).toEqual(['sheets', 'telegram'])
  })
})
