import 'reflect-metadata'
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { AppDataSource } from '../../config/dataSource.js'
import { Order } from '../../entities/Order.js'
import { OrderItem } from '../../entities/OrderItem.js'
import { Product } from '../../entities/Product.js'
import { resetAccountTables, seedOrder } from '../../routes/testUtils.js'
import {
  retryPayment,
  type PaymentGateway,
  type PaymentGateways,
  type RetryProvider,
} from './retry.js'
import type { CreatePaymentResult, PaymentCheck } from './types.js'

// Подставной провайдер: состояние прошлого платежа и ответ на создание задаются в тесте.
type FakeGateway = PaymentGateway & {
  created: Array<{ suffix: string; items: number }>
  checked: string[]
  abandoned: string[]
}
function fakeGateway(opts: {
  state?: PaymentCheck
  created?: CreatePaymentResult | null
}): FakeGateway {
  const created: FakeGateway['created'] = []
  const checked: string[] = []
  const abandoned: string[] = []
  return {
    created,
    checked,
    abandoned,
    async check(id) {
      checked.push(id)
      return opts.state ?? 'failed'
    },
    async create(order, suffix) {
      created.push({ suffix, items: order.items?.length ?? -1 })
      return opts.created === undefined
        ? { externalId: '900002', paymentUrl: 'https://securepay.tinkoff.ru/new' }
        : opts.created
    },
    async abandon(id) {
      abandoned.push(id)
    },
  }
}

function fakeBank(opts: { state?: PaymentCheck; init?: CreatePaymentResult | null }) {
  return fakeGateway({ state: opts.state, created: opts.init })
}

// Повторная оплата тем же провайдером: Яндекс в этих тестах не должен понадобиться.
function only(tbank: PaymentGateway): PaymentGateways {
  const never: PaymentGateway = {
    check: () => Promise.reject(new Error('Яндекс не должен вызываться')),
    create: () => Promise.reject(new Error('Яндекс не должен вызываться')),
    abandon: () => Promise.reject(new Error('Яндекс не должен вызываться')),
  }
  return { tbank, yandex_pay: never }
}

function retryTbankPayment(orderId: string, bank: PaymentGateway, target: RetryProvider = 'tbank') {
  return retryPayment(orderId, target, only(bank))
}

const OLD_URL = 'https://securepay.tinkoff.ru/old'

// Заказ с одной позицией: чеку Т-Кассы и корзине Яндекса нужны позиции заказа.
async function orderWithItem(overrides: Partial<Order>): Promise<Order> {
  const order = await seedOrder(overrides)
  const products = AppDataSource.getRepository(Product)
  const product = await products.save(
    products.create({
      slug: `kit-${order.orderNumber.toLowerCase()}`,
      name: 'Набор',
      priceRub: 1500,
      stockStatus: 'in_stock',
      isPublished: true,
      longDescriptionBlocks: [],
      translations: {},
    }),
  )
  await AppDataSource.getRepository(OrderItem).save({
    orderId: order.id,
    productId: product.id,
    productSnapshot: { name: 'Набор', sku: null, priceRub: 1500 },
    quantity: 1,
    unitPriceRub: 1500,
  })
  return order
}

function tbankOrder(overrides: Partial<Order> = {}): Promise<Order> {
  return orderWithItem({
    paymentProvider: 'tbank',
    paymentIntentId: '900001',
    paymentUrl: OLD_URL,
    ...overrides,
  })
}

const reload = (id: string) => AppDataSource.getRepository(Order).findOneByOrFail({ id })

describe('retryPayment — повторная оплата заказа Т-Кассы', () => {
  beforeAll(async () => {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize()
  })
  afterAll(async () => {
    // Товары-заглушки не оставляем: их видят поиск и каталог в других наборах тестов.
    await AppDataSource.query('TRUNCATE products RESTART IDENTITY CASCADE')
    if (AppDataSource.isInitialized) await AppDataSource.destroy()
  })
  beforeEach(async () => {
    await resetAccountTables()
    await AppDataSource.query('TRUNCATE products RESTART IDENTITY CASCADE')
  })

  it('отменённый в банке платёж: заказ failed → новая сессия оплаты', async () => {
    const order = await tbankOrder({ status: 'failed' })
    const bank = fakeBank({ state: 'failed' })

    const res = await retryTbankPayment(order.id, bank)

    expect(res).toEqual({ kind: 'url', paymentUrl: 'https://securepay.tinkoff.ru/new' })
    expect(bank.created).toHaveLength(1)
    // Повторный Init — с другим OrderId: Т-Банк может требовать уникальность.
    expect(bank.created[0].suffix).toMatch(/^-r[0-9a-z]+$/)
    // Позиции загружены: без них не собрать чек 54-ФЗ, и Т-Касса откажет в Init.
    expect(bank.created[0].items).toBeGreaterThan(0)
    const updated = await reload(order.id)
    expect(updated.paymentIntentId).toBe('900002')
    expect(updated.paymentUrl).toBe('https://securepay.tinkoff.ru/new')
    // Статус не трогаем: failed → paid сделает вебхук новой оплаты.
    expect(updated.status).toBe('failed')
  })

  it('pending, а банк уже отменил: заказ сначала failed, потом новая сессия', async () => {
    const order = await tbankOrder()
    const bank = fakeBank({ state: 'failed' })

    const res = await retryTbankPayment(order.id, bank)

    expect(res.kind).toBe('url')
    const updated = await reload(order.id)
    expect(updated.status).toBe('failed')
    expect(updated.statusHistory.at(-1)).toMatchObject({ from: 'pending', to: 'failed' })
    expect(updated.paymentIntentId).toBe('900002')
  })

  it('старый платёж ещё жив в банке — та же ссылка, без нового Init', async () => {
    const order = await tbankOrder()
    const bank = fakeBank({ state: 'open' })

    const res = await retryTbankPayment(order.id, bank)

    expect(res).toEqual({ kind: 'url', paymentUrl: OLD_URL })
    expect(bank.created).toHaveLength(0)
    expect((await reload(order.id)).paymentIntentId).toBe('900001')
  })

  it('банк говорит «оплачен» — заказ paid, новой сессии нет', async () => {
    const order = await tbankOrder({ status: 'failed' })
    const bank = fakeBank({ state: 'paid' })

    const res = await retryTbankPayment(order.id, bank)

    expect(res).toEqual({ kind: 'paid' })
    expect(bank.created).toHaveLength(0)
    expect((await reload(order.id)).status).toBe('paid')
  })

  it('банк не ответил на GetState — новой сессии нет', async () => {
    const order = await tbankOrder({ status: 'failed' })
    const bank = fakeBank({ state: 'unknown' })

    expect(await retryTbankPayment(order.id, bank)).toEqual({ kind: 'unavailable' })
    expect(bank.created).toHaveLength(0)
  })

  it('Init не прошёл — unavailable, старая привязка платежа на месте', async () => {
    const order = await tbankOrder({ status: 'failed' })
    const bank = fakeBank({ state: 'failed', init: null })

    expect(await retryTbankPayment(order.id, bank)).toEqual({ kind: 'unavailable' })
    expect((await reload(order.id)).paymentIntentId).toBe('900001')
  })

  it('заказ без платежа в банке (Init при чекауте не прошёл) — сразу новая сессия', async () => {
    const order = await tbankOrder({ paymentIntentId: null, paymentUrl: null })
    const bank = fakeBank({})

    const res = await retryTbankPayment(order.id, bank)

    expect(res.kind).toBe('url')
    expect(bank.checked).toHaveLength(0)
    expect((await reload(order.id)).paymentIntentId).toBe('900002')
  })

  it('оплаченный, отменённый менеджером и не Т-Кассы — не трогаем', async () => {
    const bank = fakeBank({})
    const paid = await tbankOrder({ status: 'paid', paidAt: new Date() })
    const cancelled = await tbankOrder({ status: 'cancelled' })
    const manual = await seedOrder({ paymentProvider: 'manual' })

    expect(await retryTbankPayment(paid.id, bank)).toEqual({ kind: 'paid' })
    expect(await retryTbankPayment(cancelled.id, bank)).toEqual({ kind: 'not_allowed' })
    expect(await retryTbankPayment(manual.id, bank)).toEqual({ kind: 'not_allowed' })
    expect(bank.created).toHaveLength(0)
    expect(bank.checked).toHaveLength(0)
  })

  it('пока шёл GetState, соседняя вкладка уже привязала новый платёж — отдаём его ссылку', async () => {
    const order = await tbankOrder()
    const bank = fakeBank({ state: 'failed' })
    const racing: PaymentGateway = {
      ...bank,
      async check(id) {
        await AppDataSource.getRepository(Order).update(order.id, {
          status: 'failed',
          paymentIntentId: '900003',
          paymentUrl: 'https://securepay.tinkoff.ru/other-tab',
        })
        return bank.check(id)
      },
    }

    const res = await retryTbankPayment(order.id, racing)

    expect(res).toEqual({ kind: 'url', paymentUrl: 'https://securepay.tinkoff.ru/other-tab' })
    expect(bank.created).toHaveLength(0)
    expect((await reload(order.id)).paymentIntentId).toBe('900003')
  })

  it('две вкладки разом: вторая получает ссылку первой, а не свою', async () => {
    const order = await tbankOrder({ status: 'failed' })
    // Пока вторая вкладка ждёт Init, первая уже привязала к заказу новый платёж.
    const bank = fakeBank({ state: 'failed' })
    const slow: PaymentGateway = {
      ...bank,
      async create(o, suffix) {
        await AppDataSource.getRepository(Order).update(order.id, {
          paymentIntentId: '900003',
          paymentUrl: 'https://securepay.tinkoff.ru/first-tab',
        })
        return bank.create(o, suffix)
      },
    }

    const res = await retryTbankPayment(order.id, slow)

    expect(res).toEqual({ kind: 'url', paymentUrl: 'https://securepay.tinkoff.ru/first-tab' })
    expect((await reload(order.id)).paymentIntentId).toBe('900003')
  })

  describe('смена способа оплаты', () => {
    const SPLIT_URL = 'https://pay.yandex.ru/l/split'

    it('Т-Касса → Сплит: форма банка открыта — закрываем её и открываем Яндекс', async () => {
      const order = await tbankOrder()
      const bank = fakeGateway({ state: 'open' })
      const yandex = fakeGateway({
        created: { externalId: `${order.orderNumber}-rx`, paymentUrl: SPLIT_URL },
      })

      const res = await retryPayment(order.id, 'yandex_pay', { tbank: bank, yandex_pay: yandex })

      expect(res).toEqual({ kind: 'url', paymentUrl: SPLIT_URL })
      expect(bank.abandoned).toEqual(['900001'])
      expect(yandex.created).toHaveLength(1)
      expect(yandex.created[0].suffix).toMatch(/^-r[0-9a-z]+$/)
      expect(yandex.created[0].items).toBe(1)
      const updated = await reload(order.id)
      expect(updated.paymentProvider).toBe('yandex_pay')
      expect(updated.paymentIntentId).toBe(`${order.orderNumber}-rx`)
      expect(updated.paymentUrl).toBe(SPLIT_URL)
      expect(updated.status).toBe('pending')
    })

    it('Сплит не одобрили (FAILED) → Т-Касса: заказ failed, новая форма банка', async () => {
      const order = await orderWithItem({
        paymentProvider: 'yandex_pay',
        paymentIntentId: 'XM-1',
        paymentUrl: SPLIT_URL,
      })
      const yandex = fakeGateway({ state: 'failed' })
      const bank = fakeGateway({})

      const res = await retryPayment(order.id, 'tbank', { tbank: bank, yandex_pay: yandex })

      expect(res).toEqual({ kind: 'url', paymentUrl: 'https://securepay.tinkoff.ru/new' })
      expect(yandex.abandoned).toHaveLength(0)
      const updated = await reload(order.id)
      expect(updated.paymentProvider).toBe('tbank')
      expect(updated.paymentIntentId).toBe('900002')
      expect(updated.status).toBe('failed')
    })

    it('по старой форме идёт списание — способ не меняем, формы не трогаем', async () => {
      const order = await tbankOrder()
      const bank = fakeGateway({ state: 'in_progress' })
      const yandex = fakeGateway({})

      const res = await retryPayment(order.id, 'yandex_pay', { tbank: bank, yandex_pay: yandex })

      expect(res).toEqual({ kind: 'in_progress' })
      expect(bank.abandoned).toHaveLength(0)
      expect(yandex.created).toHaveLength(0)
      const updated = await reload(order.id)
      expect(updated.paymentProvider).toBe('tbank')
      expect(updated.paymentIntentId).toBe('900001')
    })

    it('тем же способом при идущем списании — та же ссылка, как раньше', async () => {
      const order = await tbankOrder()
      const bank = fakeGateway({ state: 'in_progress' })

      expect(await retryTbankPayment(order.id, bank)).toEqual({ kind: 'url', paymentUrl: OLD_URL })
      expect(bank.created).toHaveLength(0)
    })

    it('старая форма оказалась оплачена — засчитываем, новую не создаём', async () => {
      const order = await tbankOrder()
      const bank = fakeGateway({ state: 'paid' })
      const yandex = fakeGateway({})

      const res = await retryPayment(order.id, 'yandex_pay', { tbank: bank, yandex_pay: yandex })

      expect(res).toEqual({ kind: 'paid' })
      expect(yandex.created).toHaveLength(0)
      const updated = await reload(order.id)
      expect(updated.status).toBe('paid')
      expect(updated.paymentProvider).toBe('tbank')
    })

    it('Яндекс не создал заказ — unavailable, заказ остаётся на Т-Кассе', async () => {
      const order = await tbankOrder({ status: 'failed' })
      const bank = fakeGateway({ state: 'failed' })
      const yandex = fakeGateway({ created: null })

      const res = await retryPayment(order.id, 'yandex_pay', { tbank: bank, yandex_pay: yandex })

      expect(res).toEqual({ kind: 'unavailable' })
      const updated = await reload(order.id)
      expect(updated.paymentProvider).toBe('tbank')
      expect(updated.paymentIntentId).toBe('900001')
    })

    it('соседняя вкладка успела привязать форму другого способа — не отдаём её', async () => {
      const order = await tbankOrder({ status: 'failed' })
      const bank = fakeGateway({ state: 'failed' })
      const yandex = fakeGateway({})
      const slow: PaymentGateway = {
        ...yandex,
        async create(o, suffix) {
          await AppDataSource.getRepository(Order).update(order.id, {
            paymentIntentId: '900003',
            paymentUrl: 'https://securepay.tinkoff.ru/other-tab',
          })
          return yandex.create(o, suffix)
        },
      }

      const res = await retryPayment(order.id, 'yandex_pay', { tbank: bank, yandex_pay: slow })

      expect(res).toEqual({ kind: 'unavailable' })
      const updated = await reload(order.id)
      expect(updated.paymentProvider).toBe('tbank')
      expect(updated.paymentIntentId).toBe('900003')
    })
  })
})
