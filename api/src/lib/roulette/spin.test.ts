import 'reflect-metadata'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ShippingPackage } from '@ximi4ka-shop/shared'
import { ROULETTE_REEL_LENGTH, ROULETTE_WIN_INDEX } from '@ximi4ka-shop/shared/types/roulette'
import { AppDataSource } from '../../config/dataSource.js'
import { CdekShipment } from '../../entities/CdekShipment.js'
import { MaterialGrant } from '../../entities/MaterialGrant.js'
import { Order } from '../../entities/Order.js'
import { OrderItem } from '../../entities/OrderItem.js'
import { OrderNotification } from '../../entities/OrderNotification.js'
import { OrderSpin } from '../../entities/OrderSpin.js'
import { Product } from '../../entities/Product.js'
import { ProductCategory } from '../../entities/ProductCategory.js'
import { SiteSettings } from '../../entities/SiteSettings.js'
import { seedOrder } from '../../routes/testUtils.js'
import { loadShipmentInput } from '../cdek/orderInput.js'
import { resetMaterialTables, seedMaterial, seedProduct } from '../materials/testUtils.js'
import { saveOrderWithStatusEvent } from '../notifications/outbox.js'
import type { Rng } from './pick.js'
import { performSpin, toPublicSpin } from './spins.js'

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Сначала отдаёт заданные значения (редкость, индекс в пуле), дальше — детерминированный ГСЧ. */
function seeded(first: number[] = [], seed = 20261130): Rng {
  const queue = [...first]
  const next = mulberry32(seed)
  return (n) => {
    const v = queue.shift()
    return v !== undefined ? v : Math.floor(next() * n)
  }
}
// rollTier: r < 600 — серый, r ≥ 995 — золотой; второй вызов — индекс в пуле.
const COMMON_FIRST = () => seeded([0, 0])
const LEGENDARY_FIRST = () => seeded([999, 0])

const REAGENT_WEIGHT_G = 150
const KIT_WEIGHT_G = 1200

async function setRoulette(enabled: boolean): Promise<void> {
  await AppDataSource.getRepository(SiteSettings).save({ id: 'default', rouletteEnabled: enabled })
}

async function ensureCategory(slug: string): Promise<ProductCategory> {
  const repo = AppDataSource.getRepository(ProductCategory)
  return (await repo.findOne({ where: { slug } })) ?? repo.save(repo.create({ slug, name: slug }))
}

const products = () => AppDataSource.getRepository(Product)

/** Реактив серого пула: категория reagents, ≤ 119 ₽, вес известен. */
async function seedReagent(slug: string, priceRub: number): Promise<Product> {
  const p = await seedProduct(slug, priceRub)
  await products().update(p.id, { weightG: REAGENT_WEIGHT_G })
  const reagents = await ensureCategory('reagents')
  await AppDataSource.query(
    'INSERT INTO product_category_links (product_id, category_id) VALUES ($1, $2)',
    [p.id, reagents.id],
  )
  return products().findOneByOrFail({ id: p.id })
}

/** Золотой пул: набор в своей коробке. */
async function seedKit(slug: string, priceRub: number): Promise<Product> {
  const p = await seedProduct(slug, priceRub)
  await products().update(p.id, {
    weightG: KIT_WEIGHT_G,
    shipBoxes: ['medium'],
    sku: 'XIM-30',
  })
  return products().findOneByOrFail({ id: p.id })
}

/** Место на чекауте: один реактив в малой коробке. */
const CHECKOUT_PACKAGES = (reagent: Product): ShippingPackage[] => [
  {
    box: 'small',
    weightG: REAGENT_WEIGHT_G + 30,
    lengthCm: 10,
    widthCm: 10,
    heightCm: 4,
    estimated: false,
    items: [{ productId: reagent.id, quantity: 1 }],
  },
]

/** Оплаченный заказ на 2900 ₽ (один реактив по оптовой цене строки) с pending-спином. */
async function paidOrderWithSpin(reagent: Product, overrides: Partial<Order> = {}): Promise<Order> {
  const order = await seedOrder({
    subtotalRub: 2900,
    totalRub: 2900,
    deliveryAddress: {
      address: 'Москва, ул. Ленина, 1',
      comment: null,
      cityCode: 44,
      deliveryPointCode: 'MSK123',
      packages: CHECKOUT_PACKAGES(reagent),
    },
    ...overrides,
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
  order.status = 'paid'
  order.paidAt = new Date()
  await saveOrderWithStatusEvent(order, 'pending')
  return order
}

const spinRow = (orderId: string) =>
  AppDataSource.getRepository(OrderSpin).findOneByOrFail({ orderId })
const items = (orderId: string) => AppDataSource.getRepository(OrderItem).findBy({ orderId })
const prizeLines = (orderId: string) =>
  AppDataSource.getRepository(OrderItem).findBy({ orderId, giftSource: 'roulette' })
const shipments = (orderId: string) => AppDataSource.getRepository(CdekShipment).findBy({ orderId })
const paidEvents = (orderId: string) =>
  AppDataSource.getRepository(OrderNotification)
    .find({ where: { orderId, eventKey: 'status:paid' }, order: { channel: 'ASC' } })
    .then((rows) => rows.map((r) => r.channel))
const grants = (orderId: string) => AppDataSource.getRepository(MaterialGrant).findBy({ orderId })
const reload = (orderId: string) =>
  AppDataSource.getRepository(Order).findOneByOrFail({ id: orderId })

describe('performSpin', () => {
  let reagent: Product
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
    await setRoulette(true)
    reagent = await seedReagent('khlorid-natriya', 100)
    await seedReagent('sulfat-medi', 300)
    kit = await seedKit('himichka-30', 8400)
  })
  afterEach(async () => {
    vi.unstubAllEnvs()
    await setRoulette(false)
  })

  it('чужая блокировка заказа не держит спин дольше lock_timeout (5 с)', async () => {
    const order = await paidOrderWithSpin(reagent)
    const runner = AppDataSource.createQueryRunner()
    await runner.connect()
    // Без lock_timeout спин ждал бы вечно; держатель сам отпустит блокировку через 10 с,
    // чтобы и без исправления тест падал, а не вешал прогон.
    await runner.query(`SET idle_in_transaction_session_timeout = '10s'`)
    await runner.startTransaction()
    try {
      await runner.query('SELECT id FROM orders WHERE id = $1 FOR UPDATE', [order.id])
      const started = Date.now()
      await expect(performSpin(order.id, 'auto', COMMON_FIRST())).rejects.toThrow(/lock timeout/i)
      const elapsed = Date.now() - started
      expect(elapsed).toBeGreaterThanOrEqual(4500)
      expect(elapsed).toBeLessThan(9000)
    } finally {
      await runner.rollbackTransaction().catch(() => {})
      await runner.release()
    }
    expect(await spinRow(order.id)).toMatchObject({ status: 'pending' })
  }, 20_000)

  it('спина нет — null', async () => {
    const order = await seedOrder()
    expect(await performSpin(order.id, 'customer', seeded())).toBeNull()
    expect(await performSpin('00000000-0000-4000-8000-0000000000ff', 'auto')).toBeNull()
  })

  it('pending → spun: редкость, приз, лента 50 карточек, выигрыш на 44-й', async () => {
    const order = await paidOrderWithSpin(reagent)
    expect(await spinRow(order.id)).toMatchObject({ status: 'pending' })

    const res = await performSpin(order.id, 'customer', LEGENDARY_FIRST())

    const spin = await spinRow(order.id)
    expect(spin).toMatchObject({
      status: 'spun',
      spunBy: 'customer',
      tier: 'legendary',
      prizeProductId: kit.id,
      winIndex: 44,
    })
    expect(spin.spunAt).toBeInstanceOf(Date)
    expect(spin.reel).toHaveLength(ROULETTE_REEL_LENGTH)
    expect(spin.reel![ROULETTE_WIN_INDEX].slug).toBe('himichka-30')
    expect(res).toEqual({
      status: 'spun',
      reel: spin.reel,
      winIndex: ROULETTE_WIN_INDEX,
      prize: spin.reel![ROULETTE_WIN_INDEX],
      spunBy: 'customer',
    })
    expect(res!.prize).toMatchObject({ slug: 'himichka-30', tier: 'legendary' })
  })

  it('строка приза: подарок рулетки за 0 ₽ с текущей ценой и редкостью в снимке; сумма заказа не меняется', async () => {
    const order = await paidOrderWithSpin(reagent)
    // Цена поменялась между оплатой и спином — в снимок идёт текущая.
    await products().update(kit.id, { priceRub: 8900 })

    await performSpin(order.id, 'auto', LEGENDARY_FIRST())

    const prize = await prizeLines(order.id)
    expect(prize).toHaveLength(1)
    expect(prize[0]).toMatchObject({
      productId: kit.id,
      isGift: true,
      giftSource: 'roulette',
      quantity: 1,
      unitPriceRub: 0,
      lineTotalRub: 0,
      productSnapshot: {
        name: 'himichka-30',
        sku: 'XIM-30',
        priceRub: 8900,
        rouletteTier: 'legendary',
      },
    })
    const saved = await reload(order.id)
    expect(saved.totalRub).toBe(2900)
    expect(saved.subtotalRub).toBe(2900)
  })

  it('после спина — заказ в очереди СДЭК и status:paid в таблицу и чат', async () => {
    const order = await paidOrderWithSpin(reagent)
    expect(await shipments(order.id)).toHaveLength(0)
    expect(await paidEvents(order.id)).toEqual([])

    await performSpin(order.id, 'customer', COMMON_FIRST())

    expect(await shipments(order.id)).toMatchObject([{ state: 'queued' }])
    expect(await paidEvents(order.id)).toEqual(['sheets', 'telegram'])
  })

  it('доставка в ЕАЭС вручную (cdek_manual_cis) — только status:paid, СДЭК не ставится', async () => {
    const order = await paidOrderWithSpin(reagent, { deliveryMethod: 'cdek_manual_cis' })

    await performSpin(order.id, 'customer', COMMON_FIRST())

    expect(await spinRow(order.id)).toMatchObject({ status: 'spun' })
    expect(await shipments(order.id)).toHaveLength(0)
    expect(await paidEvents(order.id)).toEqual(['sheets', 'telegram'])
  })

  it('приз-набор в своей коробке — места пересчитаны: коробка набора, вес набора и реактива', async () => {
    const order = await paidOrderWithSpin(reagent)

    await performSpin(order.id, 'customer', LEGENDARY_FIRST())

    const saved = await reload(order.id)
    expect(saved.deliveryAddress.packages).toEqual([
      {
        box: 'medium',
        weightG: KIT_WEIGHT_G + REAGENT_WEIGHT_G,
        lengthCm: 17,
        widthCm: 15,
        heightCm: 12,
        estimated: false,
        items: [
          { productId: kit.id, quantity: 1 },
          { productId: reagent.id, quantity: 1 },
        ],
      },
    ])
    // Остальные поля адреса не тронуты.
    expect(saved.deliveryAddress).toMatchObject({ deliveryPointCode: 'MSK123', cityCode: 44 })
    // СДЭК берёт сохранённые места.
    const input = await loadShipmentInput({ ...saved, items: await items(order.id) } as Order)
    expect(input.packages).toEqual(saved.deliveryAddress.packages)
  })

  it('приз совпал с купленным реактивом — в местах один productId с quantity + 1, строки СДЭК слиты', async () => {
    const order = await paidOrderWithSpin(reagent)

    const res = await performSpin(order.id, 'customer', COMMON_FIRST())

    expect(res!.prize).toMatchObject({ slug: 'khlorid-natriya', tier: 'common' })
    expect(await items(order.id)).toHaveLength(2)
    const saved = await reload(order.id)
    expect(saved.deliveryAddress.packages).toEqual([
      {
        box: 'small',
        weightG: 2 * REAGENT_WEIGHT_G + 30,
        lengthCm: 10,
        widthCm: 10,
        heightCm: 4,
        estimated: false,
        items: [{ productId: reagent.id, quantity: 2 }],
      },
    ])
    const input = await loadShipmentInput({ ...saved, items: await items(order.id) } as Order)
    expect(input.lines).toHaveLength(1)
    expect(input.lines[0]).toMatchObject({ productId: reagent.id, unitPriceRub: 1450 })
  })

  it('повторный вызов отдаёт сохранённый результат и не крутит заново', async () => {
    const order = await paidOrderWithSpin(reagent)
    const first = await performSpin(order.id, 'customer', LEGENDARY_FIRST())

    const second = await performSpin(order.id, 'auto', COMMON_FIRST())

    expect(second).toEqual(first)
    expect(await prizeLines(order.id)).toHaveLength(1)
    expect(await spinRow(order.id)).toMatchObject({ spunBy: 'customer', tier: 'legendary' })
    expect(await shipments(order.id)).toHaveLength(1)
  })

  it('покупатель и автоспин одновременно — одна строка приза, ответы равны', async () => {
    const order = await paidOrderWithSpin(reagent)

    const [a, b] = await Promise.all([
      performSpin(order.id, 'customer', seeded([999, 0], 1)),
      performSpin(order.id, 'auto', seeded([0, 0], 2)),
    ])

    expect(a).not.toBeNull()
    expect(a).toEqual(b)
    expect(a!.status).toBe('spun')
    expect(await prizeLines(order.id)).toHaveLength(1)
    expect(await shipments(order.id)).toHaveLength(1)
    expect(await paidEvents(order.id)).toEqual(['sheets', 'telegram'])
  })

  it('все пулы пусты — skipped, строки нет, СДЭК и status:paid поставлены', async () => {
    const order = await paidOrderWithSpin(reagent)
    await AppDataSource.query(`UPDATE products SET stock_status = 'out_of_stock'`)

    const res = await performSpin(order.id, 'customer', seeded())

    expect(res).toEqual({ status: 'skipped' })
    expect(await spinRow(order.id)).toMatchObject({ status: 'skipped', prizeProductId: null })
    expect(await prizeLines(order.id)).toHaveLength(0)
    expect(await shipments(order.id)).toHaveLength(1)
    expect(await paidEvents(order.id)).toEqual(['sheets', 'telegram'])
    // Места остались чекаутными.
    expect((await reload(order.id)).deliveryAddress.packages).toEqual(CHECKOUT_PACKAGES(reagent))
  })

  it.each(['cancelled', 'shipped'] as const)(
    'заказ стал %s, пока спин ждал — skipped, приза нет, СДЭК и status:paid не ставятся',
    async (status) => {
      const order = await paidOrderWithSpin(reagent)
      await AppDataSource.getRepository(Order).update(order.id, { status })

      const res = await performSpin(order.id, 'auto', LEGENDARY_FIRST())

      expect(res).toEqual({ status: 'skipped' })
      expect(await spinRow(order.id)).toMatchObject({ status: 'skipped', prizeProductId: null })
      expect(await prizeLines(order.id)).toHaveLength(0)
      expect(await shipments(order.id)).toHaveLength(0)
      expect(await paidEvents(order.id)).toEqual([])
      expect((await reload(order.id)).deliveryAddress.packages).toEqual(CHECKOUT_PACKAGES(reagent))
    },
  )

  it('рулетку выключили между оплатой и спином — спин всё равно выполняется', async () => {
    const order = await paidOrderWithSpin(reagent)
    await setRoulette(false)

    const res = await performSpin(order.id, 'customer', LEGENDARY_FIRST())

    expect(res).toMatchObject({ status: 'spun', prize: { slug: 'himichka-30' } })
    expect(await prizeLines(order.id)).toHaveLength(1)
  })

  it('у приза есть учебный материал — он выдаётся заказу', async () => {
    const material = await seedMaterial({ title: 'Химичка 3.0', products: [kit] })
    const order = await paidOrderWithSpin(reagent)
    expect(await grants(order.id)).toHaveLength(0)

    await performSpin(order.id, 'customer', LEGENDARY_FIRST())

    expect(await grants(order.id)).toMatchObject([{ materialId: material.id, source: 'order' }])
  })
})

describe('toPublicSpin', () => {
  it('pending — только статус', () => {
    const spin = Object.assign(new OrderSpin(), {
      orderId: 'x',
      status: 'pending',
      tier: null,
      prizeProductId: null,
      reel: null,
      winIndex: null,
      spunBy: null,
      spunAt: null,
    })
    expect(toPublicSpin(spin)).toEqual({ status: 'pending' })
  })
})
