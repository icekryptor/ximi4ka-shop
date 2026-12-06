import 'reflect-metadata'
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { AppDataSource } from '../../config/dataSource.js'
import type { Order } from '../../entities/Order.js'
import type { OrderItem } from '../../entities/OrderItem.js'
import { Product } from '../../entities/Product.js'
import { resetMaterialTables, seedProduct } from '../materials/testUtils.js'
import { loadShipmentInput, packOrderItems } from './orderInput.js'

const PRODUCT_ID = '00000000-0000-4000-8000-000000000001'
const OTHER_ID = '00000000-0000-4000-8000-000000000002'

function item(overrides: Partial<OrderItem>): OrderItem {
  return {
    productId: PRODUCT_ID,
    productSnapshot: { name: 'Соляная кислота 10%', sku: 'HCl', priceRub: 199 },
    quantity: 1,
    unitPriceRub: 199,
    lineTotalRub: 199,
    isGift: false,
    ...overrides,
  } as OrderItem
}

function order(items: OrderItem[]): Order {
  return { items, deliveryAddress: { packages: [] } } as unknown as Order
}

describe('loadShipmentInput', () => {
  beforeAll(async () => {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize()
  })

  afterAll(async () => {
    if (AppDataSource.isInitialized) await AppDataSource.destroy()
  })

  it('отдаёт СДЭК по одной позиции на товар: платная и подарочная строки одного реактива сливаются', async () => {
    const { lines } = await loadShipmentInput(
      order([item({}), item({ isGift: true, unitPriceRub: 0, lineTotalRub: 0 })]),
    )

    expect(lines).toHaveLength(1)
    expect(lines[0].productId).toBe(PRODUCT_ID)
    // Объявленная ценность — по оплаченной сумме, поделённой на все штуки в посылке.
    expect(lines[0].unitPriceRub).toBe(100)
  })

  it('подарок другого товара остаётся отдельной позицией за 0 ₽', async () => {
    const { lines } = await loadShipmentInput(
      order([
        item({}),
        item({
          productId: OTHER_ID,
          productSnapshot: { name: 'Йодат калия', sku: 'KIO3', priceRub: 249 },
          unitPriceRub: 0,
          lineTotalRub: 0,
          isGift: true,
        }),
      ]),
    )

    expect(lines.map((l) => [l.productId, l.unitPriceRub])).toEqual([
      [PRODUCT_ID, 199],
      [OTHER_ID, 0],
    ])
  })

  it('нефизический приз рулетки (снимок digital) в позиции СДЭК не попадает', async () => {
    const { lines } = await loadShipmentInput(
      order([
        item({}),
        item({
          productId: OTHER_ID,
          productSnapshot: {
            name: 'Месяц полного доступа к обучающей платформе',
            sku: 'LEARN1M',
            priceRub: 990,
            rouletteTier: 'rare',
            digital: true,
          },
          unitPriceRub: 0,
          lineTotalRub: 0,
          isGift: true,
          giftSource: 'roulette',
        }),
      ]),
    )

    expect(lines.map((l) => l.productId)).toEqual([PRODUCT_ID])
  })
})

describe('packOrderItems', () => {
  let reagent: Product
  let kit: Product

  beforeAll(async () => {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize()
    await resetMaterialTables()
    const repo = AppDataSource.getRepository(Product)
    reagent = await seedProduct('khlorid-natriya', 100)
    await repo.update(reagent.id, { weightG: 150 })
    kit = await seedProduct('himichka-30', 8400)
    await repo.update(kit.id, { weightG: 1200, shipBoxes: ['medium'] })
  })

  afterAll(async () => {
    await resetMaterialTables()
    if (AppDataSource.isInitialized) await AppDataSource.destroy()
  })

  it('две строки одного товара раскладываются так же, как одна строка с суммой', async () => {
    const split = await packOrderItems(AppDataSource.manager, [
      { productId: reagent.id, quantity: 1 },
      { productId: kit.id, quantity: 1 },
      { productId: reagent.id, quantity: 2 },
    ])
    const summed = await packOrderItems(AppDataSource.manager, [
      { productId: reagent.id, quantity: 3 },
      { productId: kit.id, quantity: 1 },
    ])

    expect(split).toEqual(summed)
    expect(split).toEqual([
      {
        box: 'medium',
        weightG: 1200 + 3 * 150,
        lengthCm: 17,
        widthCm: 15,
        heightCm: 12,
        estimated: false,
        items: [
          { productId: kit.id, quantity: 1 },
          { productId: reagent.id, quantity: 3 },
        ],
      },
    ])
  })

  it('удалённый из каталога товар — вес по умолчанию, место помечено оценочным', async () => {
    const packages = await packOrderItems(AppDataSource.manager, [
      { productId: OTHER_ID, quantity: 1 },
    ])
    expect(packages).toMatchObject([{ box: 'small', weightG: 100 + 30, estimated: true }])
  })

  it('заказ без сохранённых мест: loadShipmentInput раскладывает по ним же, подарок того же товара сливается', async () => {
    const { packages } = await loadShipmentInput(
      order([
        item({ productId: reagent.id }),
        item({ productId: reagent.id, isGift: true, unitPriceRub: 0, lineTotalRub: 0 }),
      ]),
    )
    expect(packages).toEqual([
      {
        box: 'small',
        weightG: 2 * 150 + 30,
        lengthCm: 10,
        widthCm: 10,
        heightCm: 4,
        estimated: false,
        items: [{ productId: reagent.id, quantity: 2 }],
      },
    ])
  })

  it('заказ без сохранённых мест: нефизический приз рулетки в места не попадает', async () => {
    const { packages, lines } = await loadShipmentInput(
      order([
        item({ productId: reagent.id }),
        item({
          productId: OTHER_ID,
          productSnapshot: {
            name: 'Месяц платформы',
            sku: 'LEARN1M',
            priceRub: 990,
            digital: true,
          },
          unitPriceRub: 0,
          lineTotalRub: 0,
          isGift: true,
          giftSource: 'roulette',
        }),
      ]),
    )
    expect(packages.flatMap((p) => p.items)).toEqual([{ productId: reagent.id, quantity: 1 }])
    expect(packages).toMatchObject([{ weightG: 150 + 30, estimated: false }])
    expect(lines.map((l) => l.productId)).toEqual([reagent.id])
  })
})
