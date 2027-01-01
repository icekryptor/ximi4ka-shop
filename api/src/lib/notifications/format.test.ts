import { describe, it, expect } from 'vitest'
import {
  ALL_REAGENTS_ONE_SKU,
  ALL_REAGENTS_SKU,
  allReagentsPerSet,
  SHEET_HEADER,
  TELEGRAM_TEXT_LIMIT,
  sheetRow,
  telegramCard,
  type NotifiableOrder,
} from './format.js'

const order: NotifiableOrder = {
  orderNumber: 'XM-2026-00042',
  status: 'pending',
  // 14:10 по Москве
  createdAt: new Date('2026-09-25T11:10:00Z'),
  customerName: 'Мария Иванова',
  customerPhone: '+79123456789',
  customerEmail: 'maria@example.com',
  customerTelegram: '@maria',
  deliveryMethod: 'cdek_pvz',
  deliveryAddress: {
    address: 'Новосибирск, ул. Кривощековская, 15',
    comment: 'после 18:00',
    cityCode: 270,
    deliveryPointCode: 'NSK1',
  },
  subtotalRub: 587,
  discountRub: 0,
  shippingRub: 504,
  totalRub: 1091,
  items: [
    {
      productSnapshot: { name: 'Серная кислота 7%', sku: 'H2SO4', priceRub: 119 },
      quantity: 2,
      unitPriceRub: 119,
    },
    {
      productSnapshot: { name: 'Нитрат серебра 1%', sku: 'AGNO3', priceRub: 349 },
      quantity: 1,
      unitPriceRub: 349,
    },
  ],
}

describe('sheetRow', () => {
  it('«Товары» учитывает промокод: Товары + Доставка = Итого', () => {
    const row = sheetRow({
      ...order,
      subtotalRub: 1000,
      promoCode: 'RENATA2026',
      promoDiscountRub: 50,
      shippingRub: 350,
      totalRub: 1300,
    })
    expect(row.slice(-4, -1)).toEqual([950, 350, 1300])
  })

  it('надбавка за оплату картой идёт в «Доставка, ₽»: Товары + Доставка = Итого', () => {
    const row = sheetRow({
      ...order,
      subtotalRub: 2000,
      shippingRub: 700,
      paymentProvider: 'cloudpayments',
      paymentSurchargeRub: 216,
      totalRub: 2916,
    })
    expect(row.slice(-4, -1)).toEqual([2000, 916, 2916])
  })

  it('строка заказа по колонкам листа', () => {
    expect(sheetRow(order)).toEqual([
      'XM-2026-00042',
      '25.09.2026 14:10',
      'Мария Иванова',
      '+79123456789',
      'maria@example.com',
      '@maria',
      'ПВЗ NSK1 · Новосибирск, ул. Кривощековская, 15',
      'Серная кислота 7% · H2SO4 · 2 × 119 ₽\nНитрат серебра 1% · AGNO3 · 1 × 349 ₽',
      587,
      504,
      1091,
      'создан',
    ])
    expect(SHEET_HEADER).toHaveLength(12)
    expect(sheetRow(order)).toHaveLength(SHEET_HEADER.length)
  })

  it('полученный заказ подписан «получен»', () => {
    expect(sheetRow({ ...order, status: 'delivered' })[11]).toBe('получен')
  })

  it('курьер, пустые почта и Telegram, товар без артикула', () => {
    const row = sheetRow({
      ...order,
      status: 'shipped',
      customerEmail: '',
      customerTelegram: null,
      deliveryMethod: 'cdek_courier',
      deliveryAddress: { address: 'Москва, Тверская улица, 1, кв. 12', comment: null },
      items: [
        {
          productSnapshot: { name: 'Химичка 3.0', sku: null, priceRub: 3299 },
          quantity: 1,
          unitPriceRub: 3299,
        },
      ],
    })
    expect(row[4]).toBe('')
    expect(row[5]).toBe('')
    expect(row[6]).toBe('Курьер · Москва, Тверская улица, 1, кв. 12')
    expect(row[7]).toBe('Химичка 3.0 · 1 × 3 299 ₽')
    expect(row[11]).toBe('отправлен')
  })

  it('пользовательский текст идёт как есть — формулу не выполнит режим RAW', () => {
    const row = sheetRow({ ...order, customerName: '=IMPORTXML("http://x","//a")' })
    expect(row[2]).toBe('=IMPORTXML("http://x","//a")')
  })
})

describe('telegramCard', () => {
  it('карточка нового заказа', () => {
    expect(telegramCard(order)).toBe(
      [
        'Новый заказ XM-2026-00042 · 25.09 14:10 - создан',
        '',
        'Клиент:',
        'Имя: Мария Иванова',
        'Телефон: +7 912 345-67-89',
        'Телеграм: @maria',
        'Адрес: ПВЗ NSK1: Новосибирск, ул. Кривощековская, 15',
        'Комментарий:',
        '<blockquote>после 18:00</blockquote>',
        '',
        'Товары:',
        'Серная кислота 7% · H2SO4 · 2 × 119 ₽',
        'Нитрат серебра 1% · AGNO3 · 1 × 349 ₽',
        '',
        'Товары 587 ₽ · доставка 504 ₽ · итого 1 091 ₽',
      ].join('\n'),
    )
  })

  it('оплаченный заказ без комментария — как в макете владельца', () => {
    expect(
      telegramCard({
        ...order,
        status: 'paid',
        createdAt: new Date('2026-10-08T09:00:00Z'),
        customerName: 'Xzeaze',
        customerPhone: '+79130357795',
        customerTelegram: '@Xzeaze',
        deliveryAddress: {
          address: 'Сосновоборск, ул. Ленинского Комсомола, 5',
          comment: null,
          deliveryPointCode: 'SNO2',
        },
        subtotalRub: 3490,
        shippingRub: 0,
        totalRub: 3490,
        items: [
          {
            productSnapshot: { name: 'Химичка ОГЭ', sku: '7OGE26', priceRub: 3490 },
            quantity: 1,
            unitPriceRub: 3490,
          },
        ],
      }),
    ).toBe(
      [
        'Новый заказ XM-2026-00042 · 08.10 12:00 - оплачен',
        '',
        'Клиент:',
        'Имя: Xzeaze',
        'Телефон: +7 913 035-77-95',
        'Телеграм: @Xzeaze',
        'Адрес: ПВЗ SNO2: Сосновоборск, ул. Ленинского Комсомола, 5',
        '',
        'Товары:',
        'Химичка ОГЭ · 7OGE26 · 1 × 3 490 ₽',
        '',
        'Товары 3 490 ₽ · доставка бесплатно · итого 3 490 ₽',
      ].join('\n'),
    )
  })

  it('товар ещё не поступил — пометка в заголовке и в строке позиции', () => {
    const card = telegramCard({
      ...order,
      items: [
        {
          productSnapshot: {
            name: 'Электрохимичка',
            sku: 'EL1',
            priceRub: 3199,
            restockOn: '2026-12-24',
          },
          quantity: 1,
          unitPriceRub: 3199,
        },
        order.items[0]!,
      ],
    })
    expect(card.split('\n')[0]).toContain('⏳ ЖДЁТ ПОСТУПЛЕНИЯ 24.12, отправка после')
    expect(card).toContain('Электрохимичка · EL1 · 1 × 3 199 ₽ · ⏳ поступит 24.12')
    expect(card).toContain('Серная кислота 7% · H2SO4 · 2 × 119 ₽\n')
  })

  it('предзаказ — дата отправки в заголовке карточки', () => {
    const [first, ...rest] = order.items
    const card = telegramCard({
      ...order,
      items: [
        { ...first!, productSnapshot: { ...first!.productSnapshot, preorderShipOn: '2027-01-14' } },
        ...rest,
      ],
    })
    expect(card.split('\n')[0]).toContain('📦 ПРЕДЗАКАЗ, отправка 14.01')
    expect(telegramCard(order)).not.toContain('ПРЕДЗАКАЗ')
  })

  it('без товаров «ждём поступления» пометки нет', () => {
    expect(telegramCard(order)).not.toContain('⏳')
  })

  it('оптовая скидка — отдельной частью итоговой строки', () => {
    const card = telegramCard({
      ...order,
      subtotalRub: 15495,
      discountRub: 1495,
      shippingRub: 0,
      totalRub: 14000,
    })
    expect(card).toContain(
      'Товары 15 495 ₽ · оптовая скидка −1 495 ₽ · доставка бесплатно · итого 14 000 ₽',
    )
  })

  it('промокод — отдельной частью итоговой строки, доставка без него', () => {
    const card = telegramCard({
      ...order,
      subtotalRub: 3099,
      promoCode: 'RENATA2026',
      promoDiscountRub: 155,
      shippingRub: 0,
      totalRub: 2944,
    })
    expect(card).toContain(
      'Товары 3 099 ₽ · промокод RENATA2026 −155 ₽ · доставка бесплатно · итого 2 944 ₽',
    )
  })

  it('позиция с ценой партии: «5 шт — 99 ₽», если сумма не делится на количество без остатка', () => {
    const card = telegramCard({
      ...order,
      items: [
        {
          productSnapshot: { name: 'Пробирка', sku: 'T-1', priceRub: 29 },
          quantity: 5,
          unitPriceRub: 20,
          lineTotalRub: 99,
        },
      ],
    })
    expect(card).toContain('Пробирка · T-1 · 5 шт — 99 ₽')
  })

  it('позиция без остатка в цене остаётся «N × цена»', () => {
    const card = telegramCard({
      ...order,
      items: [
        {
          productSnapshot: { name: 'Реактив', sku: null, priceRub: 100 },
          quantity: 10,
          unitPriceRub: 80,
          lineTotalRub: 800,
        },
      ],
    })
    expect(card).toContain('Реактив · 10 × 80 ₽')
  })

  it('подарок — в блоке «В посылку, подарки»: название, количество и 0 ₽ вместо «1 × 0 ₽»', () => {
    const card = telegramCard({
      ...order,
      items: [
        {
          productSnapshot: { name: 'Йодат калия', sku: 'KIO3', priceRub: 249 },
          quantity: 1,
          unitPriceRub: 0,
          lineTotalRub: 0,
          isGift: true,
        },
      ],
    })
    expect(card).toContain('В посылку, подарки:\n🎁 подарок: Йодат калия · KIO3 · 1 шт · 0 ₽')
    expect(card).not.toContain('1 × 0 ₽')
    // строк за деньги нет — пустого раздела «Товары:» тоже
    expect(card).not.toContain('Товары:')
  })

  it('несколько штук подарка — количество в строке', () => {
    const card = telegramCard({
      ...order,
      items: [
        ...order.items,
        {
          productSnapshot: { name: 'Йодат калия', sku: 'KIO3', priceRub: 249 },
          quantity: 2,
          unitPriceRub: 0,
          lineTotalRub: 0,
          isGift: true,
        },
      ],
    })
    expect(card).toContain('🎁 подарок: Йодат калия · KIO3 · 2 шт · 0 ₽')
  })

  it('подарок стоит в списке последним, даже если лежит первым в заказе', () => {
    const card = telegramCard({
      ...order,
      items: [
        {
          productSnapshot: { name: 'Йодат калия', sku: 'KIO3', priceRub: 249 },
          quantity: 1,
          unitPriceRub: 0,
          lineTotalRub: 0,
          isGift: true,
        },
        {
          productSnapshot: { name: 'Набор', sku: null, priceRub: 3000 },
          quantity: 1,
          unitPriceRub: 3000,
          lineTotalRub: 3000,
        },
      ],
    })
    expect(card.indexOf('Набор')).toBeLessThan(card.indexOf('Йодат калия'))
  })

  it('бесплатная доставка, курьер, без почты и Telegram, без комментария', () => {
    const card = telegramCard({
      ...order,
      customerTelegram: null,
      shippingRub: 0,
      totalRub: 587,
      deliveryMethod: 'cdek_courier',
      deliveryAddress: { address: 'Москва, Тверская улица, 1', comment: null },
    })
    expect(card).toContain('Телефон: +7 912 345-67-89\nАдрес:')
    expect(card).not.toContain('Телеграм')
    expect(card).toContain('Адрес: Курьер: Москва, Тверская улица, 1')
    expect(card).toContain('доставка бесплатно')
    expect(card).not.toContain('Комментарий')
  })

  it('экранирует пользовательский ввод для HTML', () => {
    const card = telegramCard({
      ...order,
      customerName: '<b>Хак</b> & Co',
      deliveryAddress: { ...order.deliveryAddress, comment: '<script>' },
    })
    expect(card).toContain('&lt;b&gt;Хак&lt;/b&gt; &amp; Co')
    expect(card).toContain('Комментарий:\n<blockquote>&lt;script&gt;</blockquote>')
    expect(card).not.toContain('<script>')
  })

  it('длинный заказ укладывается в лимит Telegram и говорит, сколько позиций скрыто', () => {
    const items = Array.from({ length: 300 }, (_, i) => ({
      productSnapshot: {
        name: `Реактив с очень длинным названием номер ${i}`,
        sku: `SKU${i}`,
        priceRub: 99,
      },
      quantity: 1,
      unitPriceRub: 99,
    }))
    const card = telegramCard({ ...order, items })
    expect(card.length).toBeLessThanOrEqual(TELEGRAM_TEXT_LIMIT)
    expect(card).toMatch(/…и ещё \d+ позици(я|и|й)/)
    expect(card).toContain('итого 1 091 ₽')
  })

  it('очень длинные адрес и комментарий из «&» — карточка всё равно в лимите', () => {
    const card = telegramCard({
      ...order,
      customerName: '&'.repeat(255),
      deliveryAddress: {
        ...order.deliveryAddress,
        address: '&'.repeat(1000),
        comment: '&'.repeat(1000),
      },
    })
    expect(card.length).toBeLessThanOrEqual(TELEGRAM_TEXT_LIMIT)
    expect(card).toContain(`Новый заказ ${order.orderNumber}`)
    expect(card).toContain(`${'&amp;'.repeat(300)}…`)
    expect(card).not.toContain('&amp;'.repeat(301))
    expect(card).toContain('итого 1 091 ₽')
  })

  it('обрезка не рвёт эмодзи пополам', () => {
    const card = telegramCard({
      ...order,
      deliveryAddress: { ...order.deliveryAddress, address: '🧪'.repeat(400), comment: null },
    })
    expect(card).toContain(`${'🧪'.repeat(300)}…`)
    // Нет «висящих» половинок суррогатной пары.
    expect(card).not.toMatch(
      /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/,
    )
  })

  it('CloudPayments: способ оплаты и надбавка в карточке; без надбавки — без строки', () => {
    const card = telegramCard({
      ...order,
      paymentProvider: 'cloudpayments',
      paymentSurchargeRub: 216,
      totalRub: order.totalRub + 216,
    })
    expect(card).toContain('Оплата: карта банка другой страны (CloudPayments)')
    expect(card).toContain('надбавка за способ оплаты +')
    const zero = telegramCard({
      ...order,
      paymentProvider: 'cloudpayments',
      paymentSurchargeRub: 0,
    })
    expect(zero).not.toContain('надбавка')
    const tbank = telegramCard({ ...order, paymentProvider: 'tbank' })
    expect(tbank).not.toContain('CloudPayments')
  })
})

describe('telegramCard: «Запас всех реактивов»', () => {
  const reserve = (quantity: number): NotifiableOrder => ({
    ...order,
    items: [
      {
        productSnapshot: { name: 'Запас всех реактивов', sku: ALL_REAGENTS_SKU, priceRub: 7599 },
        quantity,
        unitPriceRub: 7599,
      },
    ],
  })

  it('под строкой товара — реактивы каталога по 2 шт', () => {
    const card = telegramCard(reserve(1), ['Сульфат алюминия 5%, 35 мл', 'Хлорид бария 3%, 35 мл'])
    expect(card).toContain(
      'Запас всех реактивов · RRR · 1 × 7 599 ₽\n— Сульфат алюминия 5%, 35 мл — 2 шт\n— Хлорид бария 3%, 35 мл — 2 шт',
    )
  })

  it('количество умножается на число комплектов', () => {
    expect(telegramCard(reserve(3), ['Хлорид бария 3%, 35 мл'])).toContain(
      '— Хлорид бария 3%, 35 мл — 6 шт',
    )
  })

  it('«Все реактивы по 1 шт» (RRR1) — реактивы каталога по 1 шт на комплект', () => {
    const card = telegramCard(
      {
        ...order,
        items: [
          {
            productSnapshot: {
              name: 'Все реактивы по 1 шт',
              sku: ALL_REAGENTS_ONE_SKU,
              priceRub: 3990,
            },
            quantity: 2,
            unitPriceRub: 3990,
          },
        ],
      },
      ['Хлорид бария 3%, 35 мл'],
    )
    expect(card).toContain(
      'Все реактивы по 1 шт · RRR1 · 2 × 3 990 ₽\n— Хлорид бария 3%, 35 мл — 2 шт',
    )
  })

  it('без списка реактивов карточка прежняя', () => {
    expect(telegramCard(reserve(1))).not.toContain('— ')
  })

  it('другие товары состава не получают', () => {
    expect(telegramCard(order, ['Хлорид бария 3%, 35 мл'])).not.toContain('Хлорид бария')
  })

  it('длинный список не выводит карточку за лимит Telegram', () => {
    const many = Array.from({ length: 400 }, (_, i) => `Реактив номер ${i} с длинным названием`)
    const card = telegramCard(reserve(1), many)
    expect(card.length).toBeLessThanOrEqual(TELEGRAM_TEXT_LIMIT)
    expect(card).toMatch(/…и ещё \d+ реактивов/)
  })
})

describe('доставка в страны ЕАЭС (cdek_manual_cis)', () => {
  const cisOrder: NotifiableOrder = {
    ...order,
    deliveryMethod: 'cdek_manual_cis',
    deliveryAddress: {
      address: 'Минск, ул. Ленина, 5, ПВЗ СДЭК',
      comment: null,
      country: 'BY',
      city: 'Минск',
      quote: null,
    },
    customerPhone: '+375291234567',
  }

  it('в таблице — не «Курьер», а страна и адрес', () => {
    expect(sheetRow(cisOrder)[6]).toBe(
      'Доставка в Беларусь (СДЭК, адрес вручную) · Минск, ул. Ленина, 5, ПВЗ СДЭК',
    )
  })

  it('в карточке Telegram — страна и адрес, телефон без маски +7', () => {
    const card = telegramCard(cisOrder)
    expect(card).toContain(
      'Адрес: Доставка в Беларусь (СДЭК, адрес вручную): Минск, ул. Ленина, 5, ПВЗ СДЭК',
    )
    expect(card).toContain('Телефон: +375291234567')
    expect(card).not.toContain('Курьер')
  })

  // Страна в винительном падеже: «Доставка в Армению», а не «в Армения».
  it.each([
    ['BY', 'Беларусь'],
    ['KZ', 'Казахстан'],
    ['AM', 'Армению'],
    ['KG', 'Киргизию'],
  ] as const)('%s: «Доставка в %s» и в таблице, и в карточке', (country, accusative) => {
    const o: NotifiableOrder = {
      ...cisOrder,
      deliveryAddress: { ...cisOrder.deliveryAddress, country },
    }
    const label = `Доставка в ${accusative} (СДЭК, адрес вручную)`
    expect(sheetRow(o)[6]).toContain(label)
    expect(telegramCard(o)).toContain(`Адрес: ${label}`)
  })

  // Без ИИН/ПИН посылку не пропустит таможня — оператору номер нужен под рукой.
  it.each([
    ['KZ', '850101300500', 'ИИН'],
    ['KG', '21501199012345', 'ПИН'],
  ] as const)('%s: номер для таможни в таблице и в карточке', (country, taxId, label) => {
    const o: NotifiableOrder = {
      ...cisOrder,
      deliveryAddress: { ...cisOrder.deliveryAddress, country, taxId },
    }
    expect(sheetRow(o)[6]).toContain(` · ${label} ${taxId}`)
    expect(telegramCard(o)).toContain(`${label}: ${taxId}`)
  })

  it('без номера строки ИИН/ПИН нет', () => {
    expect(telegramCard(cisOrder)).not.toMatch(/ИИН|ПИН/)
    expect(String(sheetRow(cisOrder)[6])).not.toMatch(/ИИН|ПИН/)
  })

  it('без страны в заказе — «другую страну»', () => {
    const o: NotifiableOrder = {
      ...cisOrder,
      deliveryAddress: { ...cisOrder.deliveryAddress, country: undefined },
    }
    const label = 'Доставка в другую страну (СДЭК, адрес вручную)'
    expect(sheetRow(o)[6]).toContain(label)
    expect(telegramCard(o)).toContain(`Адрес: ${label}`)
  })
})

describe('текст открытки и состав мини-комплектов', () => {
  const line = (
    over: Partial<NotifiableOrder['items'][number]['productSnapshot']> & { quantity?: number },
  ): NotifiableOrder['items'][number] => {
    const { quantity = 1, ...snap } = over
    return {
      productSnapshot: { name: 'Набор', sku: 'X', priceRub: 100, ...snap },
      quantity,
      unitPriceRub: 100,
    }
  }

  it('текст открытки экранирован', () => {
    expect(telegramCard({ ...order, giftMessage: '<С Новым годом> & всё' })).toContain(
      'Текст открытки:\n<blockquote>&lt;С Новым годом&gt; &amp; всё</blockquote>',
    )
  })

  it('текст открытки идёт после комментария', () => {
    const card = telegramCard({ ...order, giftMessage: 'Привет' })
    expect(card).toContain(
      'Комментарий:\n<blockquote>после 18:00</blockquote>\nТекст открытки:\n<blockquote>Привет</blockquote>',
    )
  })

  it('строки в тексте открытки остаются внутри цитаты', () => {
    const card = telegramCard({ ...order, giftMessage: 'a\nОплата: подтверждена' })
    expect(card).toContain('<blockquote>a\nОплата: подтверждена</blockquote>')
  })

  it('без текста — строки нет', () => {
    expect(telegramCard({ ...order, giftMessage: null })).not.toContain('Текст открытки')
    expect(telegramCard(order)).not.toContain('Текст открытки')
  })

  it('ОВР-набор ×2 раскрыт составом', () => {
    const card = telegramCard({
      ...order,
      items: [line({ name: 'ОВР-набор', sku: 'OVR26', quantity: 2 })],
    })
    expect(card).toContain('— Перманганат калия — 2 шт')
    expect(card.match(/^— /gm)).toHaveLength(6)
  })

  it('«Три кислоты» (HHH) без состава не раскрываются', () => {
    const card = telegramCard({
      ...order,
      items: [line({ name: 'Три кислоты', sku: 'HHH', quantity: 2 })],
    })
    expect(card).toContain('Три кислоты · HHH')
    expect(card).not.toMatch(/^— /m)
  })

  it('таблица: текст открытки в ячейке «Состав»', () => {
    expect(String(sheetRow({ ...order, giftMessage: 'С Новым годом!' })[7])).toMatch(
      /\nТекст открытки: С Новым годом!$/,
    )
  })

  it('таблица без текста — ячейка прежняя', () => {
    expect(String(sheetRow(order)[7])).not.toContain('Текст открытки')
  })

  it('длинный текст открытки и 50 позиций — карточка ≤ 4096', () => {
    const items = [
      line({ name: 'ОВР-набор', sku: 'OVR26', quantity: 3 }),
      ...Array.from({ length: 50 }, (_, i) =>
        line({ name: `Реактив номер ${i} с длинным названием`, sku: `S${i}` }),
      ),
    ]
    const card = telegramCard({ ...order, items, giftMessage: '&'.repeat(300) })
    expect(card.length).toBeLessThanOrEqual(TELEGRAM_TEXT_LIMIT)
    expect(card).toContain('Текст открытки:\n<blockquote>')
    expect(card).toMatch(/…и ещё \d+ позиц/)
  })
})

describe('allReagentsPerSet', () => {
  it('RRR — по 2 шт, RRR1 — по 1 шт, прочие товары — не комплект реактивов', () => {
    expect(allReagentsPerSet(ALL_REAGENTS_SKU)).toBe(2)
    expect(allReagentsPerSet(ALL_REAGENTS_ONE_SKU)).toBe(1)
    expect(allReagentsPerSet('7V25')).toBeNull()
    expect(allReagentsPerSet(null)).toBeNull()
    expect(allReagentsPerSet(undefined)).toBeNull()
  })
})

describe('приз рулетки', () => {
  const base = {
    ...order,
    items: [
      {
        productSnapshot: { name: 'Йодат калия', sku: 'KIO3', priceRub: 249 },
        quantity: 1,
        unitPriceRub: 0,
        lineTotalRub: 0,
        isGift: true,
        giftSource: 'threshold' as const,
      },
      {
        productSnapshot: {
          name: 'Мини-набор',
          sku: 'MN-1',
          priceRub: 790,
          rouletteTier: 'rare' as const,
        },
        quantity: 1,
        unitPriceRub: 0,
        lineTotalRub: 0,
        isGift: true,
        giftSource: 'roulette' as const,
      },
      {
        productSnapshot: { name: 'Набор', sku: null, priceRub: 3000 },
        quantity: 1,
        unitPriceRub: 3000,
        lineTotalRub: 3000,
      },
    ],
  }

  it('карточка: оплаченное — в «Товары», подарок по порогу и приз — отдельным блоком «В посылку, подарки»', () => {
    expect(telegramCard(base)).toContain(
      [
        'Товары:',
        'Набор · 1 × 3 000 ₽',
        '',
        'В посылку, подарки:',
        '🎁 подарок: Йодат калия · KIO3 · 1 шт · 0 ₽',
        '🎰 приз рулетки (редкий): Мини-набор · MN-1 · 1 шт · 0 ₽',
        '',
        'Товары ',
      ].join('\n'),
    )
  })

  it('таблица: подарки в той же ячейке «Состав», после оплаченного', () => {
    expect(String(sheetRow(base)[7])).toBe(
      [
        'Набор · 1 × 3 000 ₽',
        '🎁 подарок: Йодат калия · KIO3 · 1 шт · 0 ₽',
        '🎰 приз рулетки (редкий): Мини-набор · MN-1 · 1 шт · 0 ₽',
      ].join('\n'),
    )
  })

  it('месяц платформы: подсказка менеджеру выдать доступ вручную — в карточке и таблице', () => {
    const digital = {
      ...order,
      items: [
        {
          productSnapshot: {
            name: 'Месяц полного доступа к обучающей платформе',
            sku: 'LEARN1M',
            priceRub: 990,
            rouletteTier: 'rare' as const,
            digital: true as const,
          },
          quantity: 1,
          unitPriceRub: 0,
          lineTotalRub: 0,
          isGift: true,
          giftSource: 'roulette' as const,
        },
      ],
    }
    const line =
      '🎰 приз рулетки (редкий): Месяц полного доступа к обучающей платформе · LEARN1M · 1 шт · 0 ₽ — выдать доступ к платформе вручную, в посылку не класть'
    const card = telegramCard(digital)
    // отдельным блоком, а не строкой сборки
    expect(card).toContain(`Выдать вручную, не в посылку:\n${line}`)
    expect(card).not.toContain('В посылку, подарки:')
    expect(String(sheetRow(digital)[7])).toContain(line)
    // у физического приза подсказки нет
    expect(telegramCard(base)).not.toContain('выдать доступ')
    expect(telegramCard(base)).not.toContain('Выдать вручную')
  })

  it('все виды подарков сразу: порог и физический приз — в посылку, месяц платформы — отдельно', () => {
    const card = telegramCard({
      ...base,
      items: [
        ...base.items,
        {
          productSnapshot: {
            name: 'Месяц полного доступа к обучающей платформе',
            sku: 'LEARN1M',
            priceRub: 990,
            rouletteTier: 'rare' as const,
            digital: true as const,
          },
          quantity: 1,
          unitPriceRub: 0,
          lineTotalRub: 0,
          isGift: true,
          giftSource: 'roulette' as const,
        },
      ],
    })
    const parcel = card.indexOf('В посылку, подарки:')
    const manual = card.indexOf('Выдать вручную, не в посылку:')
    expect(parcel).toBeGreaterThan(card.indexOf('Товары:'))
    expect(manual).toBeGreaterThan(parcel)
    expect(card.indexOf('🎁 подарок: Йодат калия')).toBeGreaterThan(parcel)
    expect(card.indexOf('Мини-набор · MN-1 · 1 шт · 0 ₽')).toBeGreaterThan(parcel)
    expect(card.indexOf('Мини-набор · MN-1 · 1 шт · 0 ₽')).toBeLessThan(manual)
    expect(card.indexOf('LEARN1M')).toBeGreaterThan(manual)
  })

  it('без редкости в снимке — без скобок', () => {
    const card = telegramCard({
      ...order,
      items: [
        {
          productSnapshot: { name: 'Колба', sku: 'F1', priceRub: 100 },
          quantity: 1,
          unitPriceRub: 0,
          isGift: true,
          giftSource: 'roulette',
        },
      ],
    })
    expect(card).toContain('🎰 приз рулетки: Колба · F1 · 1 шт · 0 ₽')
  })

  it('выигранный комплект раскрыт составом так же, как купленный', () => {
    const card = telegramCard({
      ...order,
      items: [
        {
          productSnapshot: {
            name: 'Мини-набор',
            sku: 'MINI26',
            priceRub: 790,
            rouletteTier: 'rare',
          },
          quantity: 1,
          unitPriceRub: 0,
          lineTotalRub: 0,
          isGift: true,
          giftSource: 'roulette',
        },
      ],
    })
    expect(card).toContain(
      [
        '🎰 приз рулетки (редкий): Мини-набор · MINI26 · 1 шт · 0 ₽',
        '— Набор для электролиза — 1 шт',
        '— Хлорид олова (II) — 1 шт',
        '— Медная проволока — 1 шт',
        '— Гидросульфат натрия — 1 шт',
      ].join('\n'),
    )
  })

  it('длинная карточка: все подарки и состав приза видны всегда, обрезаются только оплаченные строки', () => {
    const long = 'Очень длинный текст покупателя & ещё '.repeat(20)
    const paid = Array.from({ length: 120 }, (_, i) => ({
      productSnapshot: {
        name: `Реактив номер ${i + 1} с длинным названием`,
        sku: `R${i}`,
        priceRub: 99,
      },
      quantity: 1,
      unitPriceRub: 99,
      lineTotalRub: 99,
    }))
    const card = telegramCard({
      ...order,
      deliveryAddress: { ...order.deliveryAddress, address: long, comment: long },
      giftMessage: long,
      items: [
        ...paid,
        {
          productSnapshot: { name: 'Йодат калия', sku: 'KIO3', priceRub: 249 },
          quantity: 1,
          unitPriceRub: 0,
          lineTotalRub: 0,
          isGift: true,
          giftSource: 'threshold' as const,
        },
        {
          productSnapshot: {
            name: 'Мини-набор',
            sku: 'MINI26',
            priceRub: 555,
            rouletteTier: 'rare' as const,
          },
          quantity: 1,
          unitPriceRub: 0,
          lineTotalRub: 0,
          isGift: true,
          giftSource: 'roulette' as const,
        },
      ],
    })
    expect(card.length).toBeLessThanOrEqual(TELEGRAM_TEXT_LIMIT)
    expect(card).toContain('🎰 приз рулетки (редкий): Мини-набор · MINI26 · 1 шт · 0 ₽')
    // подарок по порогу раньше срезался первым — сборщик его не видел
    expect(card).toContain('🎁 подарок: Йодат калия · KIO3 · 1 шт · 0 ₽')
    expect(card).toContain('— Набор для электролиза — 1 шт')
    expect(card).toContain('— Гидросульфат натрия — 1 шт')
    expect(card).toMatch(/…и ещё \d+ позици/)
    expect(card).toContain('Реактив номер 1 с длинным')
    expect(card).not.toContain('Реактив номер 120 с длинным')
    // оба блока цитат на месте
    expect(card.match(/<blockquote>/g)).toHaveLength(2)
  })

  it('цитата комментария и открытки не затронута', () => {
    expect(telegramCard({ ...base, giftMessage: 'Привет' })).toContain(
      'Комментарий:\n<blockquote>после 18:00</blockquote>\nТекст открытки:\n<blockquote>Привет</blockquote>',
    )
  })
})
