import 'reflect-metadata'
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest'
import { AppDataSource } from '../../config/dataSource.js'
import { Order } from '../../entities/Order.js'
import { OrderItem } from '../../entities/OrderItem.js'
import { OrderNotification } from '../../entities/OrderNotification.js'
import { enqueuePartnerNotification, saveOrderWithStatusEvent } from '../notifications/outbox.js'
import { partnerOrderText } from '../notifications/format.js'
import { processDueNotifications, type NotificationChannels } from '../notifications/worker.js'
import { savePartnerReward } from './reward.js'
import { partnerChatFor, partnerGroupCodes, partnerTestText } from './telegram.js'

// Уведомления партнёру в его Telegram-группу (решение владельца 13.12.2026):
// только оплаченные заказы с его кодом и без данных покупателя.

const PARTNER_CHAT = '-1005614855136'
const NOW = new Date('2026-12-13T12:00:00Z')

// Данные покупателя, которых не должно быть в сообщении партнёру.
const CUSTOMER = {
  customerName: 'Секретная Покупательница',
  customerPhone: '+79991234567',
  customerEmail: 'buyer-secret@example.com',
  customerTelegram: 'secret_buyer',
  deliveryAddress: {
    address: 'Москва, ул. Тайная, 7, кв. 13',
    comment: 'код домофона 4242',
    deliveryPointCode: 'MSK42',
  },
}

let seq = 50000

async function seedOrder(overrides: Partial<Order> = {}): Promise<Order> {
  const repo = AppDataSource.getRepository(Order)
  seq += 1
  const order = await repo.save(
    repo.create({
      orderNumber: `XM-2026-${seq}`,
      status: 'pending',
      ...CUSTOMER,
      deliveryMethod: 'cdek_pvz',
      subtotalRub: 3090,
      discountRub: 0,
      promoCode: 'MARKOVC',
      promoDiscountRub: 200,
      shippingRub: 0,
      totalRub: 2890,
      paymentProvider: 'manual',
      statusHistory: [],
      ...overrides,
    }),
  )
  const items = AppDataSource.getRepository(OrderItem)
  await items.save([
    items.create({
      orderId: order.id,
      productId: '00000000-0000-4000-8000-000000000001',
      productSnapshot: { name: 'Химичка 3.0', sku: 'H30', priceRub: 3090 },
      quantity: 1,
      unitPriceRub: 3090,
    }),
    items.create({
      orderId: order.id,
      productId: '00000000-0000-4000-8000-000000000002',
      productSnapshot: { name: 'Подарочная пробирка', sku: 'GIFT', priceRub: 0 },
      quantity: 1,
      unitPriceRub: 0,
      isGift: true,
    }),
  ])
  await AppDataSource.transaction((em) => savePartnerReward(em, order.id, 289))
  return order
}

async function pay(order: Order): Promise<void> {
  order.status = 'paid'
  order.paidAt = new Date('2026-12-13T11:05:00Z')
  await saveOrderWithStatusEvent(order, 'pending')
}

// Очередь ставит записи по часам БД, а тест обрабатывает её на зафиксированный
// NOW: без сдвига после NOW записи «ещё не наступили» и тест зависел бы от
// времени запуска.
async function processQueueAtNow(channels: NotificationChannels) {
  await AppDataSource.query(
    'UPDATE order_notifications SET next_attempt_at = $1 WHERE sent_at IS NULL AND failed_at IS NULL',
    [NOW],
  )
  return processDueNotifications(channels, { now: NOW })
}

function partnerRows(orderId: string) {
  return AppDataSource.getRepository(OrderNotification).findBy({ orderId, channel: 'partner' })
}

function fakeChannels() {
  const sendMessage = vi.fn().mockResolvedValue(77)
  const partner = vi.fn(() => ({ sendMessage }))
  const channels: NotificationChannels = {
    sheets: { upsertOrderRow: vi.fn().mockResolvedValue(undefined) },
    telegram: { sendMessage: vi.fn().mockResolvedValue(501) },
    email: null,
    partner,
  }
  return { channels, partner, sendMessage }
}

describe('partnerChatFor', () => {
  it('MarkovC в любом регистре — группа партнёра', () => {
    expect(partnerChatFor('MARKOVC')?.chatId).toBe(PARTNER_CHAT)
    expect(partnerChatFor(' markovc ')?.chatId).toBe(PARTNER_CHAT)
  })

  it('MarkovO — в ту же группу Маркова, со своим кодом в сообщении', () => {
    expect(partnerChatFor(' markovo ')).toEqual({ chatId: PARTNER_CHAT, displayCode: 'MarkovO' })
    expect(partnerChatFor('MARKOVC')?.displayCode).toBe('MarkovC')
  })

  it('коды одной группы: у Маркова — оба его кода', () => {
    expect(partnerGroupCodes(PARTNER_CHAT)).toEqual(['MARKOVC', 'MARKOVO'])
    expect(partnerGroupCodes('-100000')).toEqual([])
  })

  it('другие коды и заказ без кода — никуда', () => {
    expect(partnerChatFor('RENATA2026')).toBeNull()
    expect(partnerChatFor('MARKOV')).toBeNull()
    expect(partnerChatFor(null)).toBeNull()
    expect(partnerChatFor('')).toBeNull()
    expect(partnerChatFor('__proto__')).toBeNull()
  })
})

describe('partnerTestText', () => {
  it('помечено как тест, формат заказа, код партнёра и месяц по Москве', () => {
    const text = partnerTestText(partnerChatFor('MarkovO')!, NOW)
    expect(text.split('\n')[0]).toContain('Тестовое сообщение — это не заказ')
    expect(text).toContain('Оплачен заказ по промокоду MarkovO')
    expect(text).toContain('Заказ № 1 за декабрь')
    expect(text).toContain('Ваше вознаграждение: 279 ₽')
    expect(text).toContain('За декабрь по коду MarkovO: 279 ₽ · заказов: 1')
    expect(text).toContain('Всего за декабрь по всем вашим кодам: 558 ₽ · заказов: 2')
  })
})

describe('partnerOrderText', () => {
  it('свой номер за месяц, состав, скидка покупателю, вознаграждение и итог месяца', () => {
    const text = partnerOrderText({
      paidAt: new Date('2026-12-13T11:05:00Z'),
      displayCode: 'MarkovC',
      items: [
        { name: 'Химичка 3.0', quantity: 2 },
        { name: 'Все три набора', quantity: 1 },
      ],
      promoDiscountRub: 800,
      rewardRub: 1225,
      month: { label: 'декабрь', rewardRub: 1514, orders: 2 },
    })
    expect(text).toBe(
      [
        '🤝 <b>Оплачен заказ по промокоду MarkovC</b>',
        'Заказ № 2 за декабрь · 13.12.2026 14:05',
        '',
        '• Химичка 3.0 × 2',
        '• Все три набора × 1',
        '',
        'Скидка покупателю по коду: 800 ₽',
        '<b>Ваше вознаграждение: 1 225 ₽</b>',
        'За декабрь: 1 514 ₽ · заказов: 2',
      ].join('\n'),
    )
  })

  it('экранирует HTML в названиях товаров', () => {
    const text = partnerOrderText({
      paidAt: NOW,
      displayCode: 'MarkovC',
      items: [{ name: 'Набор <b>&</b>', quantity: 1 }],
      promoDiscountRub: 0,
      rewardRub: 10,
      month: { label: 'декабрь', rewardRub: 10, orders: 1 },
    })
    expect(text).toContain('Набор &lt;b&gt;&amp;&lt;/b&gt; × 1')
    expect(text).not.toContain('Скидка покупателю')
  })

  it('у партнёра несколько кодов — итог по коду заказа и общий по всем кодам', () => {
    const text = partnerOrderText({
      paidAt: new Date('2026-12-13T11:05:00Z'),
      displayCode: 'MarkovO',
      items: [{ name: 'Химичка 3.0', quantity: 1 }],
      promoDiscountRub: 200,
      rewardRub: 279,
      month: { label: 'декабрь', rewardRub: 279, orders: 1 },
      group: { rewardRub: 1793, orders: 3 },
    })
    expect(text.split('\n').slice(-3)).toEqual([
      '<b>Ваше вознаграждение: 279 ₽</b>',
      'За декабрь по коду MarkovO: 279 ₽ · заказов: 1',
      '<b>Всего за декабрь по всем вашим кодам: 1 793 ₽ · заказов: 3</b>',
    ])
  })
})

describe('уведомление партнёру об оплаченном заказе', () => {
  beforeAll(async () => {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize()
  })
  afterAll(async () => {
    if (AppDataSource.isInitialized) await AppDataSource.destroy()
  })
  beforeEach(async () => {
    await AppDataSource.query('TRUNCATE orders, order_items RESTART IDENTITY CASCADE')
  })

  it('оплата заказа с MarkovC ставит одну запись партнёру; повтор оплаты — не дубль', async () => {
    const order = await seedOrder()
    await pay(order)
    expect(await partnerRows(order.id)).toHaveLength(1)
    await AppDataSource.transaction((em) => enqueuePartnerNotification(em, order))
    expect(await partnerRows(order.id)).toHaveLength(1)
  })

  it('неоплаченный заказ и заказы без кода партнёра партнёру не ставятся', async () => {
    const pending = await seedOrder()
    expect(await partnerRows(pending.id)).toHaveLength(0)

    const renata = await seedOrder({ promoCode: 'RENATA2026' })
    await pay(renata)
    const plain = await seedOrder({ promoCode: null, promoDiscountRub: 0 })
    await pay(plain)
    expect(await partnerRows(renata.id)).toHaveLength(0)
    expect(await partnerRows(plain.id)).toHaveLength(0)
  })

  it('уходит в группу партнёра без имени, контактов и адреса покупателя', async () => {
    const order = await seedOrder()
    await pay(order)
    // Ещё один оплаченный заказ без кода — партнёр его видеть не должен.
    const other = await seedOrder({ promoCode: null, promoDiscountRub: 0 })
    await pay(other)
    const { channels, partner, sendMessage } = fakeChannels()

    await processQueueAtNow(channels)

    expect(partner).toHaveBeenCalledTimes(1)
    expect(partner).toHaveBeenCalledWith(PARTNER_CHAT)
    expect(sendMessage).toHaveBeenCalledTimes(1)
    const [text] = sendMessage.mock.calls[0]
    expect(text).toContain('Заказ № 1 за декабрь')
    // Сквозной номер магазина партнёру не показываем — ни этого заказа, ни чужого.
    expect(text).not.toContain(order.orderNumber)
    expect(text).toContain('• Химичка 3.0 × 1')
    expect(text).toContain('Скидка покупателю по коду: 200 ₽')
    expect(text).toContain('Ваше вознаграждение: 289 ₽')
    expect(text).toContain('За декабрь по коду MarkovC: 289 ₽ · заказов: 1')
    expect(text).toContain('Всего за декабрь по всем вашим кодам: 289 ₽ · заказов: 1')
    expect(text).not.toContain(other.orderNumber)
    expect(text).not.toContain('Подарочная пробирка')
    for (const secret of [
      CUSTOMER.customerName,
      CUSTOMER.customerPhone,
      '79991234567',
      CUSTOMER.customerEmail,
      CUSTOMER.customerTelegram,
      'Тайная',
      'домофона',
      'MSK42',
    ]) {
      expect(text).not.toContain(secret)
    }
    const [row] = await partnerRows(order.id)
    expect(row.sentAt).not.toBeNull()
    // Рабочий чат получает свои карточки как раньше — партнёрский канал их не трогает.
    expect(channels.telegram!.sendMessage).toHaveBeenCalledTimes(2)
  })

  it('заказы по MarkovC и MarkovO: итог по каждому коду отдельно, общий — сумма', async () => {
    const c = await seedOrder()
    await pay(c)
    const o = await seedOrder({ promoCode: 'MARKOVO' })
    await pay(o)
    const { channels, partner, sendMessage } = fakeChannels()

    await processQueueAtNow(channels)

    expect(partner).toHaveBeenCalledTimes(2)
    expect(partner).toHaveBeenNthCalledWith(1, PARTNER_CHAT)
    expect(partner).toHaveBeenNthCalledWith(2, PARTNER_CHAT)
    const texts = sendMessage.mock.calls.map(([t]) => t as string)
    const byCode = (code: string) => texts.find((t) => t.includes(`по промокоду ${code}<`))!
    expect(byCode('MarkovC')).toContain('За декабрь по коду MarkovC: 289 ₽ · заказов: 1')
    expect(byCode('MarkovO')).toContain('За декабрь по коду MarkovO: 289 ₽ · заказов: 1')
    for (const t of texts) {
      expect(t).toContain('Всего за декабрь по всем вашим кодам: 578 ₽ · заказов: 2')
    }
  })

  it('запись партнёру у заказа без партнёрского кода не отправляется', async () => {
    const order = await seedOrder({ promoCode: 'RENATA2026', status: 'paid', paidAt: NOW })
    // Запись, которой быть не должно (ручная вставка, прошлая версия кода).
    await AppDataSource.getRepository(OrderNotification).insert({
      orderId: order.id,
      channel: 'partner',
      eventKey: 'status:paid',
    })
    const { channels, partner } = fakeChannels()
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)

    const result = await processQueueAtNow(channels)

    expect(partner).not.toHaveBeenCalled()
    expect(result.failed).toBe(1)
    const [row] = await partnerRows(order.id)
    expect(row.failedAt).not.toBeNull()
    expect(row.lastError).toContain('нет партнёрского кода')
    error.mockRestore()
  })

  it('заказ, отменённый до отправки, партнёру не уходит', async () => {
    const order = await seedOrder()
    await pay(order)
    await AppDataSource.getRepository(Order).update(order.id, { status: 'cancelled' })
    const { channels, partner } = fakeChannels()
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)

    await processQueueAtNow(channels)

    expect(partner).not.toHaveBeenCalled()
    expect((await partnerRows(order.id))[0].failedAt).not.toBeNull()
    error.mockRestore()
  })

  it('без бота (partner: null) записи ждут', async () => {
    const order = await seedOrder()
    await pay(order)
    const { channels } = fakeChannels()

    await processQueueAtNow({ ...channels, partner: null })

    const [row] = await partnerRows(order.id)
    expect(row.sentAt).toBeNull()
    expect(row.failedAt).toBeNull()
  })
})
