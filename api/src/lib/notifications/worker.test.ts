import 'reflect-metadata'
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest'
import { AppDataSource } from '../../config/dataSource.js'
import { Order } from '../../entities/Order.js'
import { OrderItem } from '../../entities/OrderItem.js'
import { OrderNotification } from '../../entities/OrderNotification.js'
import { CdekShipment } from '../../entities/CdekShipment.js'
import { Product } from '../../entities/Product.js'
import { ProductCategory } from '../../entities/ProductCategory.js'
import { SheetsConfigError } from '../google/sheets.js'
import { enqueueOrderEvent } from './outbox.js'
import { RateLimitError } from './rateLimit.js'
import { TelegramBot } from '../telegram/bot.js'
import { getMailHealth, resetMailHealthForTests } from '../mail/mailer.js'
import {
  EMAIL_MAX_AGE_MS,
  GIVE_UP_AFTER_MS,
  MAIL_DOWN_PAUSE_MS,
  MAX_DELIVERIES_PER_TICK,
  channelsFromEnv,
  nextDelayMs,
  processDueNotifications,
  retryWindowMs,
  type NotificationChannels,
} from './worker.js'

const NOW = new Date('2026-09-25T12:00:00Z')

// Номера по счётчику, а не случайные: тест на партию заводит 21 заказ подряд, и
// случайный пятизначный номер изредка повторялся (уникальный индекс order_number).
let orderSeq = 10000

async function seedOrder(overrides: Partial<Order> = {}): Promise<Order> {
  const repo = AppDataSource.getRepository(Order)
  orderSeq += 1
  const order = await repo.save(
    repo.create({
      orderNumber: `XM-2026-${orderSeq}`,
      status: 'pending',
      customerName: 'Мария',
      customerPhone: '+79123456789',
      customerEmail: '',
      deliveryAddress: {
        address: 'Новосибирск, ул. Кривощековская, 15',
        comment: null,
        deliveryPointCode: 'NSK1',
      },
      deliveryMethod: 'cdek_pvz',
      subtotalRub: 238,
      discountRub: 0,
      shippingRub: 0,
      totalRub: 238,
      paymentProvider: 'manual',
      statusHistory: [],
      ...overrides,
    }),
  )
  const items = AppDataSource.getRepository(OrderItem)
  await items.save(
    items.create({
      orderId: order.id,
      productId: '00000000-0000-4000-8000-000000000001',
      productSnapshot: { name: 'Серная кислота 7%', sku: 'H2SO4', priceRub: 119 },
      quantity: 2,
      unitPriceRub: 119,
    }),
  )
  return order
}

async function enqueue(
  orderId: string,
  key: Parameters<typeof enqueueOrderEvent>[2],
  createdAt: Date,
) {
  await AppDataSource.transaction((em) => enqueueOrderEvent(em, orderId, key))
  await AppDataSource.query(
    `UPDATE order_notifications SET created_at = $3, next_attempt_at = $3 WHERE order_id = $1 AND event_key = $2`,
    [orderId, key, createdAt],
  )
}

function row(orderId: string, channel: 'sheets' | 'telegram' | 'email', eventKey: string) {
  return AppDataSource.getRepository(OrderNotification).findOneByOrFail({
    orderId,
    channel,
    eventKey: eventKey as never,
  })
}

function fakeChannels(): NotificationChannels & {
  sheets: { upsertOrderRow: ReturnType<typeof vi.fn> }
  telegram: { sendMessage: ReturnType<typeof vi.fn> }
  email: { send: ReturnType<typeof vi.fn> }
} {
  return {
    sheets: { upsertOrderRow: vi.fn().mockResolvedValue(undefined) },
    telegram: { sendMessage: vi.fn().mockResolvedValue(501) },
    email: { send: vi.fn().mockResolvedValue(undefined) },
  }
}

async function seedCdekShipment(orderId: string, overrides: Partial<CdekShipment> = {}) {
  const repo = AppDataSource.getRepository(CdekShipment)
  return repo.save(repo.create({ orderId, ...overrides }))
}

const minutesAgo = (m: number) => new Date(NOW.getTime() - m * 60_000)

// Секретов в этих тестах нет (каналы — фейки), но лог не должен случайно
// протащить что-то похожее на токен, даже если сообщение об ошибке однажды
// станет богаче деталями запроса.
const FAKE_SECRET = 'FAKE_TELEGRAM_BOT_TOKEN_should_never_be_logged'

function silenceConsoleError() {
  return vi.spyOn(console, 'error').mockImplementation(() => undefined)
}

describe('processDueNotifications', () => {
  beforeAll(async () => {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize()
  })
  afterAll(async () => {
    if (AppDataSource.isInitialized) await AppDataSource.destroy()
  })
  beforeEach(async () => {
    await AppDataSource.query('TRUNCATE orders, order_items RESTART IDENTITY CASCADE')
    resetMailHealthForTests()
  })

  it('created: строка в таблицу, в чат ничего — неоплаченный заказ складу не нужен', async () => {
    const order = await seedOrder()
    await enqueue(order.id, 'created', minutesAgo(1))
    const channels = fakeChannels()

    const result = await processDueNotifications(channels, { now: NOW })

    expect(result).toEqual({ sent: 1, retried: 0, failed: 0 })
    expect(channels.sheets.upsertOrderRow).toHaveBeenCalledTimes(1)
    expect(channels.telegram.sendMessage).not.toHaveBeenCalled()
    const saved = await AppDataSource.getRepository(Order).findOneByOrFail({ id: order.id })
    expect(saved.telegramMessageId).toBeNull()
  })

  it('status:paid: строка в таблицу, карточка в чат, id карточки сохраняется', async () => {
    const order = await seedOrder({ status: 'paid' })
    await enqueue(order.id, 'status:paid', minutesAgo(1))
    const channels = fakeChannels()

    const result = await processDueNotifications(channels, { now: NOW })

    expect(result).toEqual({ sent: 2, retried: 0, failed: 0 })
    const [number, sheet] = channels.sheets.upsertOrderRow.mock.calls[0]
    expect(number).toBe(order.orderNumber)
    expect(sheet[0]).toBe(order.orderNumber)
    expect(sheet[7]).toBe('Серная кислота 7% · H2SO4 · 2 × 119 ₽')
    const [card, replyTo] = channels.telegram.sendMessage.mock.calls[0]
    expect(card).toContain(`Новый заказ ${order.orderNumber}`)
    expect(card).toContain(' - оплачен')
    expect(replyTo).toBeUndefined()
    const saved = await AppDataSource.getRepository(Order).findOneByOrFail({ id: order.id })
    expect(saved.telegramMessageId).toBe(501)
    expect((await row(order.id, 'telegram', 'status:paid')).sentAt).not.toBeNull()
    expect((await row(order.id, 'sheets', 'status:paid')).attempts).toBe(1)
  })

  it('сборочное задание: все подарки заказа — порог, приз рулетки в посылку и месяц платформы отдельно', async () => {
    const order = await seedOrder({ status: 'paid' })
    const items = AppDataSource.getRepository(OrderItem)
    const gift = (productSnapshot: OrderItem['productSnapshot'], extra: Partial<OrderItem>) =>
      items.create({
        orderId: order.id,
        productId: '00000000-0000-4000-8000-000000000002',
        productSnapshot,
        quantity: 1,
        unitPriceRub: 0,
        lineTotalRub: 0,
        isGift: true,
        ...extra,
      })
    // Так строки кладёт чекаут (routes/checkout.ts): подарок за порог, затем приз рулетки.
    await items.save([
      gift({ name: 'Йодат калия', sku: 'KIO3', priceRub: 249 }, { giftSource: 'threshold' }),
      gift(
        { name: 'Мини-набор', sku: 'MINI26', priceRub: 790, rouletteTier: 'rare' },
        { giftSource: 'roulette' },
      ),
      gift(
        {
          name: 'Месяц полного доступа к обучающей платформе',
          sku: 'LEARN1M',
          priceRub: 990,
          rouletteTier: 'rare',
          digital: true,
        },
        { giftSource: 'roulette' },
      ),
    ])
    await enqueue(order.id, 'status:paid', minutesAgo(1))
    const channels = fakeChannels()

    await processDueNotifications(channels, { now: NOW })

    const [card] = channels.telegram.sendMessage.mock.calls[0]
    expect(card).toContain('Товары:\nСерная кислота 7% · H2SO4 · 2 × 119 ₽')
    expect(card).toContain(
      [
        'В посылку, подарки:',
        '🎁 подарок: Йодат калия · KIO3 · 1 шт · 0 ₽',
        '🎰 приз рулетки (редкий): Мини-набор · MINI26 · 1 шт · 0 ₽',
        '— Набор для электролиза — 1 шт',
      ].join('\n'),
    )
    expect(card).toContain(
      'Выдать вручную, не в посылку:\n🎰 приз рулетки (редкий): Месяц полного доступа к обучающей платформе · LEARN1M · 1 шт · 0 ₽ — выдать доступ к платформе вручную, в посылку не класть',
    )
    const [, sheet] = channels.sheets.upsertOrderRow.mock.calls[0]
    expect(sheet[7]).toContain('🎁 подарок: Йодат калия · KIO3 · 1 шт · 0 ₽')
    expect(sheet[7]).toContain('Мини-набор · MINI26 · 1 шт · 0 ₽')
    expect(sheet[7]).toContain('LEARN1M · 1 шт · 0 ₽ — выдать доступ')
  })

  it('«Запас всех реактивов»: в карточке — опубликованные реактивы категории, комбо не считаем', async () => {
    const cats = AppDataSource.getRepository(ProductCategory)
    const prods = AppDataSource.getRepository(Product)
    const category =
      (await cats.findOneBy({ slug: 'reagents' })) ??
      (await cats.save(cats.create({ slug: 'reagents', name: 'Реагенты' })))
    const make = (slug: string, name: string, isPublished = true) =>
      prods.save(prods.create({ slug, name, priceRub: 99, isPublished, categories: [category] }))
    const created = [
      await make('t-reagent-b', 'Тест Б 5%, 35 мл'),
      await make('t-reagent-a', 'Тест А 5%, 35 мл'),
      await make('t-reagent-hidden', 'Тест скрытый', false),
    ]
    const combo = await prods.findOneBy({ slug: 'tri-kisloti' })
    try {
      const order = await seedOrder({ status: 'paid' })
      await AppDataSource.getRepository(OrderItem).update(
        { orderId: order.id },
        {
          productSnapshot: { name: 'Запас всех реактивов', sku: 'RRR', priceRub: 7599 },
          quantity: 2,
        },
      )
      await enqueue(order.id, 'status:paid', minutesAgo(1))
      const channels = fakeChannels()

      await processDueNotifications(channels, { now: NOW })

      const [card] = channels.telegram.sendMessage.mock.calls[0]
      expect(card).toContain('— Тест А 5%, 35 мл — 4 шт')
      expect(card).toContain('— Тест Б 5%, 35 мл — 4 шт')
      expect(card).not.toContain('Тест скрытый')
      if (!combo) expect(card).not.toContain('Три кислоты')
    } finally {
      await prods.remove(created)
    }
  })

  it('сигнал менеджеру по заказу из Яндекса — отдельное сообщение в чат, без таблицы', async () => {
    const order = await seedOrder({
      source: 'ycp',
      paymentProvider: 'ycp',
      externalOrderId: 'ya-order-1',
      telegramMessageId: 777,
    })
    await enqueue(order.id, 'ycp:on_delivery', minutesAgo(1))
    const channels = fakeChannels()

    const result = await processDueNotifications(channels, { now: NOW })

    expect(result).toEqual({ sent: 1, retried: 0, failed: 0 })
    expect(channels.sheets.upsertOrderRow).not.toHaveBeenCalled()
    const [text, replyTo] = channels.telegram.sendMessage.mock.calls[0]
    expect(text).toContain(order.orderNumber)
    expect(text).toContain('оплатой при получении')
    expect(replyTo).toBeUndefined()
    // Карточка заказа уже была — сигнал её id не перезаписывает.
    const saved = await AppDataSource.getRepository(Order).findOneByOrFail({ id: order.id })
    expect(saved.telegramMessageId).toBe(777)
  })

  it('трек СДЭК — письмо покупателю: номер, ссылка СДЭК и страница заказа; в таблицу и чат ничего', async () => {
    const order = await seedOrder({
      status: 'paid',
      customerName: 'Мария <b>',
      customerEmail: 'buyer@example.com',
    })
    await seedCdekShipment(order.id, { state: 'created', cdekNumber: '10325990882' })
    await enqueue(order.id, 'cdek:track', minutesAgo(1))
    const channels = fakeChannels()

    const result = await processDueNotifications(channels, {
      now: NOW,
      env: { WEB_ORIGIN: 'https://ximi4ka.ru/' },
    })

    expect(result).toEqual({ sent: 1, retried: 0, failed: 0 })
    expect(channels.sheets.upsertOrderRow).not.toHaveBeenCalled()
    expect(channels.telegram.sendMessage).not.toHaveBeenCalled()
    expect(channels.email.send).toHaveBeenCalledTimes(1)
    const msg = channels.email.send.mock.calls[0][0]
    expect(msg.to).toBe('buyer@example.com')
    expect(msg.subject).toContain(order.orderNumber)
    expect(msg.subject).toContain('10325990882')
    for (const body of [msg.text, msg.html]) {
      expect(body).toContain('10325990882')
      expect(body).toContain('https://www.cdek.ru/ru/tracking?order_id=10325990882')
      expect(body).toContain(
        `https://ximi4ka.ru/order/${order.orderNumber}#t=${encodeURIComponent(order.publicToken)}`,
      )
    }
    expect(msg.html).toContain('Мария &lt;b&gt;')
    expect(msg.html).not.toContain('Мария <b>')
    expect((await row(order.id, 'email', 'cdek:track')).sentAt).toEqual(NOW)
  })

  it('трек СДЭК: адрес отклонён почтовым сервером — сразу сдаёмся, без повторов', async () => {
    const order = await seedOrder({ status: 'paid', customerEmail: 'nobody@example.com' })
    await seedCdekShipment(order.id, { state: 'created', cdekNumber: '10325990882' })
    await enqueue(order.id, 'cdek:track', minutesAgo(1))
    const channels = fakeChannels()
    channels.email.send.mockRejectedValue(
      Object.assign(new Error('Recipient rejected'), { code: 'EENVELOPE' }),
    )
    const errorSpy = silenceConsoleError()

    const result = await processDueNotifications(channels, { now: NOW })

    expect(result).toEqual({ sent: 0, retried: 0, failed: 1 })
    expect((await row(order.id, 'email', 'cdek:track')).failedAt).toEqual(NOW)
    errorSpy.mockRestore()
  })

  it('трек СДЭК: почта недоступна — повтор по расписанию', async () => {
    const order = await seedOrder({ status: 'paid', customerEmail: 'buyer@example.com' })
    await seedCdekShipment(order.id, { state: 'created', cdekNumber: '10325990882' })
    await enqueue(order.id, 'cdek:track', minutesAgo(1))
    const channels = fakeChannels()
    channels.email.send.mockRejectedValue(new Error('535 Authentication failed'))
    const errorSpy = silenceConsoleError()

    const result = await processDueNotifications(channels, { now: NOW })

    expect(result).toEqual({ sent: 0, retried: 1, failed: 0 })
    const saved = await row(order.id, 'email', 'cdek:track')
    expect(saved.failedAt).toBeNull()
    expect(saved.nextAttemptAt).toEqual(new Date(NOW.getTime() + nextDelayMs(1)))
    errorSpy.mockRestore()
  })

  it('SMTP не пускает (EAUTH) — письмо ждёт почту, попытки не тратятся, остальные письма — до следующего раза', async () => {
    const first = await seedOrder({ status: 'paid', customerEmail: 'a@example.com' })
    const second = await seedOrder({ status: 'paid', customerEmail: 'b@example.com' })
    // Разное время постановки: при равном порядок решал бы случайный uuid.
    for (const [o, age] of [
      [first, 2],
      [second, 1],
    ] as const) {
      await seedCdekShipment(o.id, { state: 'created', cdekNumber: '10325990882' })
      await enqueue(o.id, 'cdek:track', minutesAgo(age))
    }
    const channels = fakeChannels()
    channels.email.send.mockRejectedValue(
      Object.assign(new Error('Invalid login: 525 5.7.13 Error: SMTP disabled'), { code: 'EAUTH' }),
    )
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined)

    const result = await processDueNotifications(channels, { now: NOW })

    expect(result).toEqual({ sent: 0, retried: 1, failed: 0 })
    expect(channels.email.send).toHaveBeenCalledTimes(1)
    const saved = await row(first.id, 'email', 'cdek:track')
    expect(saved.attempts).toBe(0)
    expect(saved.failedAt).toBeNull()
    expect(saved.nextAttemptAt).toEqual(new Date(NOW.getTime() + MAIL_DOWN_PAUSE_MS))
    expect(warnSpy.mock.calls.flat().join(' ')).not.toContain('a@example.com')
    expect(getMailHealth().healthy).toBe(false)

    // Пока проверка почты не увидит её живой, канал не трогаем вовсе.
    channels.email.send.mockClear()
    const later = new Date(NOW.getTime() + MAIL_DOWN_PAUSE_MS + 1000)
    expect(await processDueNotifications(channels, { now: later })).toEqual({
      sent: 0,
      retried: 0,
      failed: 0,
    })
    expect(channels.email.send).not.toHaveBeenCalled()
    warnSpy.mockRestore()
  })

  it('отказ одного письма (не ящика) — почта считается живой', async () => {
    const order = await seedOrder({ status: 'paid', customerEmail: 'nobody@example.com' })
    await seedCdekShipment(order.id, { state: 'created', cdekNumber: '10325990882' })
    await enqueue(order.id, 'cdek:track', minutesAgo(1))
    const channels = fakeChannels()
    channels.email.send.mockRejectedValue(
      Object.assign(new Error('Recipient rejected'), { code: 'EENVELOPE' }),
    )
    const errorSpy = silenceConsoleError()

    await processDueNotifications(channels, { now: NOW })

    expect(getMailHealth().healthy).toBe(true)
    errorSpy.mockRestore()
  })

  it('письмо старше недели не отправляем, даже если почта работает', async () => {
    const order = await seedOrder({ status: 'paid', customerEmail: 'a@example.com' })
    await seedCdekShipment(order.id, { state: 'created', cdekNumber: '10325990882' })
    await enqueue(order.id, 'cdek:track', new Date(NOW.getTime() - EMAIL_MAX_AGE_MS - 60_000))
    const channels = fakeChannels()
    const errorSpy = silenceConsoleError()

    expect(await processDueNotifications(channels, { now: NOW })).toEqual({
      sent: 0,
      retried: 0,
      failed: 1,
    })
    expect(channels.email.send).not.toHaveBeenCalled()
    expect((await row(order.id, 'email', 'cdek:track')).lastError).toContain('устарело')
    errorSpy.mockRestore()
  })

  it('SMTP не пускает больше недели — письмо сдаётся', async () => {
    const order = await seedOrder({ status: 'paid', customerEmail: 'a@example.com' })
    await seedCdekShipment(order.id, { state: 'created', cdekNumber: '10325990882' })
    await enqueue(order.id, 'cdek:track', new Date(NOW.getTime() - EMAIL_MAX_AGE_MS - 60_000))
    const channels = fakeChannels()
    channels.email.send.mockRejectedValue(
      Object.assign(new Error('Invalid login'), { code: 'EAUTH' }),
    )
    const errorSpy = silenceConsoleError()

    expect(await processDueNotifications(channels, { now: NOW })).toEqual({
      sent: 0,
      retried: 0,
      failed: 1,
    })
    expect((await row(order.id, 'email', 'cdek:track')).failedAt).toEqual(NOW)
    errorSpy.mockRestore()
  })

  it('почта не настроена — письма ждут, остальные каналы работают', async () => {
    const order = await seedOrder({ status: 'paid', customerEmail: 'buyer@example.com' })
    await seedCdekShipment(order.id, { state: 'created', cdekNumber: '10325990882' })
    await enqueue(order.id, 'cdek:track', minutesAgo(1))
    const channels = { ...fakeChannels(), email: null }

    expect(await processDueNotifications(channels, { now: NOW })).toEqual({
      sent: 0,
      retried: 0,
      failed: 0,
    })
    expect((await row(order.id, 'email', 'cdek:track')).sentAt).toBeNull()
  })

  it('СДЭК не принял заказ — сигнал в чат с текстом ошибки и что делать', async () => {
    const order = await seedOrder({ status: 'paid', telegramMessageId: 777 })
    await seedCdekShipment(order.id, {
      state: 'failed',
      lastError: 'По данному направлению выбранный тариф <недоступен>',
    })
    await enqueue(order.id, 'cdek:failed', minutesAgo(1))
    const channels = fakeChannels()

    const result = await processDueNotifications(channels, { now: NOW })

    expect(result).toEqual({ sent: 1, retried: 0, failed: 0 })
    expect(channels.sheets.upsertOrderRow).not.toHaveBeenCalled()
    expect(channels.email.send).not.toHaveBeenCalled()
    const [text] = channels.telegram.sendMessage.mock.calls[0]
    expect(text).toContain(order.orderNumber)
    expect(text).toContain('не создан в СДЭК')
    expect(text).toContain('тариф &lt;недоступен&gt;')
    expect(text).toContain('трек')
    const saved = await AppDataSource.getRepository(Order).findOneByOrFail({ id: order.id })
    expect(saved.telegramMessageId).toBe(777)
  })

  it('оплата заказа, чья карточка уже ушла при создании (прошлая версия), — второй не шлём', async () => {
    const order = await seedOrder({ status: 'paid', telegramMessageId: 501 })
    await enqueue(order.id, 'status:paid', minutesAgo(1))
    const channels = fakeChannels()
    const result = await processDueNotifications(channels, { now: NOW })
    expect(result).toEqual({ sent: 2, retried: 0, failed: 0 })
    expect(channels.telegram.sendMessage).not.toHaveBeenCalled()
    expect((await row(order.id, 'telegram', 'status:paid')).sentAt).not.toBeNull()
  })

  it('смена статуса — строка таблицы обновляется, в чат ничего', async () => {
    const order = await seedOrder({ status: 'shipped', telegramMessageId: 501 })
    await enqueue(order.id, 'status:shipped', minutesAgo(1))
    const channels = fakeChannels()
    await processDueNotifications(channels, { now: NOW })
    expect(channels.sheets.upsertOrderRow).toHaveBeenCalledTimes(1)
    expect(channels.telegram.sendMessage).not.toHaveBeenCalled()
  })

  it.each(['created', 'status:shipped'] as const)(
    'запись %s для Telegram от старой версии не отправляется',
    async (eventKey) => {
      const order = await seedOrder({ status: 'paid' })
      await AppDataSource.getRepository(OrderNotification).save(
        AppDataSource.getRepository(OrderNotification).create({
          orderId: order.id,
          channel: 'telegram',
          eventKey,
          nextAttemptAt: minutesAgo(1),
        }),
      )
      const errorSpy = silenceConsoleError()
      const channels = fakeChannels()
      await processDueNotifications(channels, { now: NOW })
      expect(channels.telegram.sendMessage).not.toHaveBeenCalled()
      const stale = await row(order.id, 'telegram', eventKey)
      expect(stale.failedAt).not.toBeNull()
      expect(stale.lastError).toContain('только оплаченные')
      errorSpy.mockRestore()
    },
  )

  it('строка таблицы собирается из текущего состояния заказа', async () => {
    const order = await seedOrder()
    await enqueue(order.id, 'created', minutesAgo(2))
    await AppDataSource.getRepository(Order).update(order.id, { status: 'paid' })
    const channels = fakeChannels()
    await processDueNotifications(channels, { now: NOW })
    expect(channels.sheets.upsertOrderRow.mock.calls[0][1][11]).toBe('оплачен')
  })

  it('статус не обгоняет карточку, которую ещё не отправили', async () => {
    const order = await seedOrder({ status: 'paid' })
    await enqueue(order.id, 'created', minutesAgo(2))
    await enqueue(order.id, 'status:paid', minutesAgo(1))
    const channels = fakeChannels()
    channels.sheets.upsertOrderRow.mockRejectedValueOnce(new Error('socket hang up'))
    const errorSpy = silenceConsoleError()

    await processDueNotifications(channels, { now: NOW })

    expect(channels.sheets.upsertOrderRow).toHaveBeenCalledTimes(1)
    const status = await row(order.id, 'sheets', 'status:paid')
    expect(status.attempts).toBe(0)
    expect(status.sentAt).toBeNull()
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('socket hang up'))
    expect(errorSpy.mock.calls.flat().join(' ')).not.toContain(FAKE_SECRET)
    errorSpy.mockRestore()
  })

  it('временная ошибка — повтор по расписанию', async () => {
    const order = await seedOrder()
    await enqueue(order.id, 'created', minutesAgo(1))
    const channels = fakeChannels()
    channels.sheets.upsertOrderRow.mockRejectedValue(new Error('socket hang up'))
    const errorSpy = silenceConsoleError()

    await processDueNotifications(channels, { now: NOW })
    let sheets = await row(order.id, 'sheets', 'created')
    expect(sheets.attempts).toBe(1)
    expect(sheets.failedAt).toBeNull()
    expect(sheets.lastError).toContain('socket hang up')
    expect(sheets.nextAttemptAt.getTime()).toBe(NOW.getTime() + 60_000)

    await processDueNotifications(channels, { now: new Date(NOW.getTime() + 30_000) })
    expect(channels.sheets.upsertOrderRow).toHaveBeenCalledTimes(1)

    await processDueNotifications(channels, { now: new Date(NOW.getTime() + 61_000) })
    expect(channels.sheets.upsertOrderRow).toHaveBeenCalledTimes(2)
    sheets = await row(order.id, 'sheets', 'created')
    expect(sheets.attempts).toBe(2)

    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('socket hang up'))
    for (const call of errorSpy.mock.calls) expect(call.join(' ')).not.toContain(FAKE_SECRET)
    errorSpy.mockRestore()
  })

  it('ошибка настройки — сразу сдаёмся, без повторов', async () => {
    const order = await seedOrder()
    await enqueue(order.id, 'created', minutesAgo(1))
    const channels = fakeChannels()
    channels.sheets.upsertOrderRow.mockRejectedValue(
      new SheetsConfigError('Google Sheets 400: Unable to parse range'),
    )
    const errorSpy = silenceConsoleError()

    const result = await processDueNotifications(channels, { now: NOW })

    expect(result.failed).toBe(1)
    const sheets = await row(order.id, 'sheets', 'created')
    expect(sheets.failedAt).not.toBeNull()
    expect(sheets.lastError).toContain('Unable to parse range')
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('Unable to parse range'))
    expect(errorSpy.mock.calls.flat().join(' ')).not.toContain(FAKE_SECRET)
    errorSpy.mockRestore()
  })

  it('сдаётся, когда суммарное окно повторов достигает суток', async () => {
    // Сдача считается по времени повторов, а не по возрасту записи: запись
    // сдаётся на той неудаче, после которой окно повторов доходит до суток.
    const lastAttempts = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].find(
      (n) => retryWindowMs(n) >= GIVE_UP_AFTER_MS,
    )!
    const order = await seedOrder()
    await enqueue(order.id, 'created', minutesAgo(1))
    await AppDataSource.query(
      `UPDATE order_notifications SET attempts = $2 WHERE order_id = $1 AND channel = 'sheets'`,
      [order.id, lastAttempts - 2],
    )
    const channels = fakeChannels()
    channels.sheets.upsertOrderRow.mockRejectedValue(new Error('503'))
    const errorSpy = silenceConsoleError()

    await processDueNotifications(channels, { now: NOW })
    let sheets = await row(order.id, 'sheets', 'created')
    expect(sheets.attempts).toBe(lastAttempts - 1)
    expect(sheets.failedAt).toBeNull()

    await processDueNotifications(channels, { now: new Date(sheets.nextAttemptAt.getTime()) })
    sheets = await row(order.id, 'sheets', 'created')
    expect(sheets.attempts).toBe(lastAttempts)
    expect(sheets.failedAt).not.toBeNull()
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('503'))
    expect(errorSpy.mock.calls.flat().join(' ')).not.toContain(FAKE_SECRET)
    errorSpy.mockRestore()
  })

  it('старая запись, впервые встретившая временную ошибку, уходит в повтор', async () => {
    // Ключи добавили через три дня после заказа — запись ни разу не
    // пробовали, у неё целое окно повторов.
    const order = await seedOrder()
    await enqueue(order.id, 'created', new Date(NOW.getTime() - 3 * 24 * 3600_000))
    const channels = fakeChannels()
    channels.sheets.upsertOrderRow.mockRejectedValue(new Error('503'))
    const errorSpy = silenceConsoleError()

    const result = await processDueNotifications(channels, { now: NOW })

    expect(result).toEqual({ sent: 0, retried: 1, failed: 0 })
    const sheets = await row(order.id, 'sheets', 'created')
    expect(sheets.failedAt).toBeNull()
    expect(sheets.attempts).toBe(1)
    expect(sheets.nextAttemptAt.getTime()).toBe(NOW.getTime() + nextDelayMs(1))
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('503'))
    errorSpy.mockRestore()
  })

  it('лимит Telegram — пауза, попытка не считается, остальные записи канала ждут', async () => {
    const orders = [
      await seedOrder({ status: 'paid' }),
      await seedOrder({ status: 'paid' }),
      await seedOrder({ status: 'paid' }),
    ]
    for (const [i, o] of orders.entries()) await enqueue(o.id, 'status:paid', minutesAgo(10 - i))
    const channels = fakeChannels()
    channels.telegram.sendMessage.mockRejectedValueOnce(
      new RateLimitError('Telegram 429: Too Many Requests: retry after 5', 5_000),
    )
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined)

    const result = await processDueNotifications(channels, { now: NOW })

    expect(result).toEqual({ sent: 3, retried: 1, failed: 0 })
    expect(channels.telegram.sendMessage).toHaveBeenCalledTimes(1)
    const limited = await row(orders[0].id, 'telegram', 'status:paid')
    expect(limited.attempts).toBe(0)
    expect(limited.failedAt).toBeNull()
    // Пауза не короче 30 с, даже если Telegram просит меньше.
    expect(limited.nextAttemptAt.getTime()).toBe(NOW.getTime() + 30_000)
    expect(limited.lastError).toBe('лимит Telegram, повтор через 30 с')
    for (const o of orders.slice(1)) {
      const waiting = await row(o.id, 'telegram', 'status:paid')
      expect(waiting.attempts).toBe(0)
      expect(waiting.lastError).toBeNull()
      expect(waiting.nextAttemptAt.getTime()).toBeLessThanOrEqual(NOW.getTime())
    }
    // Другой канал доставлен как обычно.
    expect(channels.sheets.upsertOrderRow).toHaveBeenCalledTimes(3)
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('лимит Telegram'))
    warnSpy.mockRestore()
  })

  it('лимит Google — пауза по Retry-After и без сдачи даже у старой записи', async () => {
    const old = await seedOrder({ status: 'paid' })
    await enqueue(old.id, 'status:paid', new Date(NOW.getTime() - 3 * 24 * 3600_000))
    await AppDataSource.query(
      `UPDATE order_notifications SET attempts = 20 WHERE order_id = $1 AND channel = 'sheets'`,
      [old.id],
    )
    const next = await seedOrder({ status: 'paid' })
    await enqueue(next.id, 'status:paid', minutesAgo(1))
    const channels = fakeChannels()
    channels.sheets.upsertOrderRow.mockRejectedValueOnce(
      new RateLimitError('Google Sheets 429: Quota exceeded', 90_000),
    )
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined)

    await processDueNotifications(channels, { now: NOW })

    const limited = await row(old.id, 'sheets', 'status:paid')
    expect(limited.attempts).toBe(20)
    expect(limited.failedAt).toBeNull()
    expect(limited.nextAttemptAt.getTime()).toBe(NOW.getTime() + 90_000)
    expect(limited.lastError).toBe('лимит Google Таблицы, повтор через 90 с')
    expect(channels.sheets.upsertOrderRow).toHaveBeenCalledTimes(1)
    expect((await row(next.id, 'sheets', 'status:paid')).sentAt).toBeNull()
    expect(channels.telegram.sendMessage).toHaveBeenCalledTimes(2)
    warnSpy.mockRestore()
  })

  it('за тик не больше лимита доставок на канал, остальное ждёт следующего тика', async () => {
    // 3 за тик (10 с) — около 18 в минуту: Telegram пускает ~20 сообщений в
    // минуту в группу, Google — ~60 запросов в минуту (upsert — 2–3 запроса).
    expect(MAX_DELIVERIES_PER_TICK).toEqual({ sheets: 3, telegram: 3, email: 3, partner: 3 })
    const perTick = Math.max(...Object.values(MAX_DELIVERIES_PER_TICK))
    const orders: Order[] = []
    for (let i = 0; i < 2 * perTick + 1; i += 1) {
      const o = await seedOrder({ status: 'paid' })
      await enqueue(o.id, 'status:paid', minutesAgo(60 - i))
      orders.push(o)
    }
    const channels = fakeChannels()

    await processDueNotifications(channels, { now: NOW })

    expect(channels.telegram.sendMessage).toHaveBeenCalledTimes(MAX_DELIVERIES_PER_TICK.telegram)
    expect(channels.sheets.upsertOrderRow).toHaveBeenCalledTimes(MAX_DELIVERIES_PER_TICK.sheets)
    // Самые старые — первыми; хвост остаётся готовым к следующему тику.
    const tail = orders[orders.length - 1]
    expect((await row(orders[0].id, 'telegram', 'status:paid')).sentAt).not.toBeNull()
    const waiting = await row(tail.id, 'telegram', 'status:paid')
    expect(waiting.sentAt).toBeNull()
    expect(waiting.attempts).toBe(0)

    await processDueNotifications(channels, { now: new Date(NOW.getTime() + 10_000) })
    expect(channels.telegram.sendMessage).toHaveBeenCalledTimes(
      2 * MAX_DELIVERIES_PER_TICK.telegram,
    )
    expect(channels.sheets.upsertOrderRow).toHaveBeenCalledTimes(2 * MAX_DELIVERIES_PER_TICK.sheets)
    expect((await row(tail.id, 'sheets', 'status:paid')).sentAt).toBeNull()
  })

  it('очередь одного канала не вытесняет другой из тика', async () => {
    // Старый хвост Telegram длиннее партии; запись таблицы моложе всех.
    for (let i = 0; i < 25; i += 1) {
      const o = await seedOrder({ status: 'paid' })
      await enqueue(o.id, 'status:paid', minutesAgo(120 - i))
      await AppDataSource.query(
        `UPDATE order_notifications SET sent_at = $2 WHERE order_id = $1 AND channel = 'sheets'`,
        [o.id, minutesAgo(60)],
      )
    }
    const fresh = await seedOrder({ status: 'paid' })
    await enqueue(fresh.id, 'status:paid', minutesAgo(1))
    const channels = fakeChannels()

    await processDueNotifications(channels, { now: NOW })

    expect(channels.sheets.upsertOrderRow).toHaveBeenCalledWith(
      fresh.orderNumber,
      expect.any(Array),
    )
    expect(channels.telegram.sendMessage).toHaveBeenCalledTimes(MAX_DELIVERIES_PER_TICK.telegram)
  })

  it('ненастроенный канал не трогается — его записи ждут', async () => {
    const order = await seedOrder({ status: 'paid' })
    await enqueue(order.id, 'status:paid', minutesAgo(1))
    const channels = { sheets: null, telegram: fakeChannels().telegram }
    await processDueNotifications(channels, { now: NOW })
    const sheets = await row(order.id, 'sheets', 'status:paid')
    expect(sheets.attempts).toBe(0)
    expect(sheets.sentAt).toBeNull()
    expect((await row(order.id, 'telegram', 'status:paid')).sentAt).not.toBeNull()
  })

  it('заблокированные статусы не съедают партию — здоровая запись сверху доходит', async () => {
    // 21 заказ: строка таблицы ('created' в sheets) в бэкоффе после неудачной
    // попытки, а смена статуса уже готова к повтору — раньше такие «зависшие»
    // строки статуса попадали в выборку (next_attempt_at уже прошёл) и съедали
    // место в партии (BATCH_SIZE=20), просто пропускаясь в цикле, — здоровая
    // запись не доходила до обработки.
    for (let i = 0; i < 21; i += 1) {
      const order = await seedOrder({ status: 'paid' })
      await enqueue(order.id, 'created', minutesAgo(120))
      // Строка таблицы: одна попытка уже была и ушла в бэкофф на час.
      await AppDataSource.query(
        `UPDATE order_notifications SET attempts = 1, next_attempt_at = $2
         WHERE order_id = $1 AND channel = 'sheets' AND event_key = 'created'`,
        [order.id, new Date(NOW.getTime() + 3_600_000)],
      )
      await enqueue(order.id, 'status:paid', minutesAgo(1))
      // Карточка в чате этого заказа в сценарии не участвует — уже доставлена.
      await AppDataSource.query(
        `UPDATE order_notifications SET sent_at = $2
         WHERE order_id = $1 AND channel = 'telegram' AND event_key = 'status:paid'`,
        [order.id, minutesAgo(1)],
      )
    }
    const healthy = await seedOrder({ status: 'paid' })
    await enqueue(healthy.id, 'status:paid', minutesAgo(1))

    const channels = fakeChannels()
    await processDueNotifications(channels, { now: NOW })

    expect(channels.sheets.upsertOrderRow).toHaveBeenCalledWith(
      healthy.orderNumber,
      expect.any(Array),
    )
    expect(channels.telegram.sendMessage).toHaveBeenCalledWith(
      expect.stringContaining(`Новый заказ ${healthy.orderNumber}`),
    )
  })
})

describe('channelsFromEnv', () => {
  it('битый ключ Google выключает только таблицу — Telegram работает, api не падает', () => {
    const errorSpy = silenceConsoleError()
    const channels = channelsFromEnv({
      GOOGLE_SERVICE_ACCOUNT_JSON: 'не json',
      GOOGLE_SHEETS_ID: 'SHEET123',
      TELEGRAM_BOT_TOKEN: FAKE_SECRET,
      TELEGRAM_CHAT_ID: '-1001234',
    })
    expect(channels.sheets).toBeNull()
    expect(channels.telegram).toBeInstanceOf(TelegramBot)
    // Без SMTP_HOST писем покупателям нет — и в dev тоже.
    expect(channels.email).toBeNull()
    expect(errorSpy).toHaveBeenCalledTimes(1)
    expect(errorSpy).toHaveBeenCalledWith(
      expect.stringContaining('Google Таблица выключена — GOOGLE_SERVICE_ACCOUNT_JSON'),
    )
    expect(errorSpy.mock.calls.flat().join(' ')).not.toContain(FAKE_SECRET)
    errorSpy.mockRestore()
  })
})

describe('retryWindowMs', () => {
  it('сумма запланированных пауз по таблице задержек', () => {
    const table = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(retryWindowMs)
    const minutes = table.map((ms) => ms / 60_000)
    // 1 + 5 + 15 + 60 + 360 + 360 + …
    expect(minutes).toEqual([1, 6, 21, 81, 441, 801, 1161, 1521, 1881])
    expect(retryWindowMs(0)).toBe(0)
  })

  it('впервые доходит до суток на восьмой неудаче', () => {
    expect(retryWindowMs(7)).toBeLessThan(GIVE_UP_AFTER_MS)
    expect(retryWindowMs(8)).toBeGreaterThanOrEqual(GIVE_UP_AFTER_MS)
  })
})

describe('nextDelayMs', () => {
  it('1 мин, 5 мин, 15 мин, 1 ч, 6 ч, дальше 6 ч', () => {
    expect([1, 2, 3, 4, 5, 9].map(nextDelayMs)).toEqual([
      60_000, 300_000, 900_000, 3_600_000, 21_600_000, 21_600_000,
    ])
  })
})
