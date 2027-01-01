import type {
  DeliveryAddress,
  OrderEventKey,
  OrderStatus,
  PaymentProvider,
} from '@ximi4ka-shop/shared'
import { CIS_TAX_ID, type CisCountry } from '@ximi4ka-shop/shared/types/cis'
import { miniKitBySku } from '@ximi4ka-shop/shared/types/miniKits'
import {
  formatDayMonth,
  formatDayMonthShort,
  moscowToday,
} from '@ximi4ka-shop/shared/types/restock'
import {
  ROULETTE_TIER_LABELS,
  type GiftSource,
  type RouletteTier,
} from '@ximi4ka-shop/shared/types/roulette'

// Что показываем людям в таблице и в чате. Чистые функции без сети — вся
// логика вида уведомлений тестируется здесь.

export interface NotifiableOrder {
  orderNumber: string
  status: OrderStatus
  createdAt: Date
  customerName: string
  customerPhone: string
  customerEmail: string
  customerTelegram: string | null
  deliveryMethod: string
  deliveryAddress: DeliveryAddress
  subtotalRub: number
  discountRub: number
  /** Промокод и его скидка; нет у заказов до промокодов. */
  promoCode?: string | null
  promoDiscountRub?: number
  /** Текст на открытке; нет у заказов без открытки. */
  giftMessage?: string | null
  shippingRub: number
  totalRub: number
  paymentProvider?: PaymentProvider
  /** Надбавка за оплату через CloudPayments, уже в totalRub. */
  paymentSurchargeRub?: number
  items: {
    productId?: string
    productSnapshot: {
      name: string
      sku: string | null
      priceRub: number
      /** Редкость приза рулетки на момент спина. */
      rouletteTier?: RouletteTier
      /** Нефизический приз рулетки (доступ к платформе): выдаёт менеджер, не склад. */
      digital?: true
      /** Товар поступит на склад в эту дату (ГГГГ-ММ-ДД): отправка после неё. */
      restockOn?: string
      /** Предзаказ: дата отправки (ГГГГ-ММ-ДД). */
      preorderShipOn?: string
    }
    quantity: number
    unitPriceRub: number
    /** Сумма строки; нет у заказов до оптовых партий. */
    lineTotalRub?: number | null
    /** Подарок к заказу: строка за 0 ₽. */
    isGift?: boolean
    /** Откуда подарок: порог заказа или рулетка. */
    giftSource?: GiftSource | null
  }[]
}

export const SHEET_HEADER = [
  '№ заказа',
  'Дата оформления',
  'ФИО',
  'Телефон',
  'Почта',
  'Telegram',
  'Доставка',
  'Состав',
  'Товары, ₽',
  'Доставка, ₽',
  'Итого, ₽',
  'Статус',
]

export const STATUS_LABELS: Record<OrderStatus, string> = {
  pending: 'создан',
  paid: 'оплачен',
  shipped: 'отправлен',
  delivered: 'получен',
  cancelled: 'отменён',
  failed: 'оплата не прошла',
}

export const TELEGRAM_TEXT_LIMIT = 4096

// Комплекты «все реактивы» — товары без собственного состава: это все реактивы
// каталога по N шт. Сборщику в чате нужен список, а не одна строка.
// «Запас всех реактивов» — по 2 шт, «Все реактивы по 1 шт» — по 1 шт.
// Зеркало — web/lib/allReagents.ts.
export const ALL_REAGENTS_SKU = 'RRR'
export const ALL_REAGENTS_ONE_SKU = 'RRR1'
const ALL_REAGENTS_PER_SET: Readonly<Record<string, number>> = {
  [ALL_REAGENTS_SKU]: 2,
  [ALL_REAGENTS_ONE_SKU]: 1,
}

/** Сколько штук каждого реактива в одном комплекте; null — товар не комплект реактивов. */
export function allReagentsPerSet(sku: string | null | undefined): number | null {
  return sku ? (ALL_REAGENTS_PER_SET[sku] ?? null) : null
}

// Дата и время по Москве. Собираем из частей сами: у Intl в ru-RU между
// датой и временем запятая, а нам нужен пробел.
function moscowParts(d: Date): Record<string, string> {
  const parts = new Intl.DateTimeFormat('ru-RU', {
    timeZone: 'Europe/Moscow',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(d)
  return Object.fromEntries(parts.map((p) => [p.type, p.value]))
}

function formatDateTime(d: Date): string {
  const p = moscowParts(d)
  return `${p.day}.${p.month}.${p.year} ${p.hour}:${p.minute}`
}

function formatShortDateTime(d: Date): string {
  const p = moscowParts(d)
  return `${p.day}.${p.month} ${p.hour}:${p.minute}`
}

// Разряды обычным пробелом: у Intl.NumberFormat тонкий неразрывный, и
// результат зависит от версии ICU.
function rub(n: number): string {
  return `${String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} ₽`
}

function formatPhone(phone: string): string {
  const m = phone.match(/^\+7(\d{3})(\d{3})(\d{2})(\d{2})$/)
  return m ? `+7 ${m[1]} ${m[2]}-${m[3]}-${m[4]}` : phone
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

// Пользовательский текст в карточке ограничен: после экранирования «&» даёт
// пять символов, и длинные адрес с комментарием выталкивали карточку за лимит
// Telegram — 400, ошибка настройки, заказ не доходил совсем. Режем по
// символам (Array.from), чтобы не разорвать эмодзи пополам.
const CARD_TEXT_LIMIT = 300
const CARD_NAME_LIMIT = 100

function clip(s: string, limit: number): string {
  const chars = Array.from(s)
  return chars.length > limit ? `${chars.slice(0, limit).join('')}…` : s
}

function pluralPositions(n: number): string {
  const mod10 = n % 10
  const mod100 = n % 100
  if (mod10 === 1 && mod100 !== 11) return 'позиция'
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'позиции'
  return 'позиций'
}

type NotifiableItem = NotifiableOrder['items'][number]

// Подарки — в конце списка, после оплаченного: порог, затем приз рулетки.
function giftLast(items: NotifiableOrder['items']): NotifiableOrder['items'] {
  const rank = (i: NotifiableItem) => (i.giftSource === 'roulette' ? 2 : i.isGift ? 1 : 0)
  return [...items].sort((a, b) => rank(a) - rank(b))
}

function isGiftItem(item: NotifiableItem): boolean {
  return item.isGift === true || item.giftSource === 'roulette'
}

// Нефизический приз рулетки (ROULETTE_DIGITAL_PRIZE_SLUGS): чекаут помечает его снимок
// digital — в посылку его не кладут, доступ выдаёт менеджер.
function isDigitalGift(item: NotifiableItem): boolean {
  return isGiftItem(item) && item.productSnapshot.digital === true
}

// Подарок — «что это: название · артикул · N шт · 0 ₽»: сборщик видит и количество,
// и что за строку не платили.
function giftLine(item: NotifiableItem): string {
  const parts = [item.productSnapshot.name]
  if (item.productSnapshot.sku) parts.push(item.productSnapshot.sku)
  parts.push(`${item.quantity} шт`, rub(0))
  let head = '🎁 подарок'
  if (item.giftSource === 'roulette') {
    const tier = item.productSnapshot.rouletteTier
    head = tier ? `🎰 приз рулетки (${ROULETTE_TIER_LABELS[tier]})` : '🎰 приз рулетки'
  }
  const hint = isDigitalGift(item)
    ? ' — выдать доступ к платформе вручную, в посылку не класть'
    : ''
  return `${head}: ${parts.join(' · ')}${hint}`
}

function itemLine(item: NotifiableItem): string {
  if (isGiftItem(item)) return giftLine(item)
  const parts = [item.productSnapshot.name]
  if (item.productSnapshot.sku) parts.push(item.productSnapshot.sku)
  // Цена партии не делится на целые рубли за штуку: тогда честнее назвать сумму.
  const exact = item.lineTotalRub != null && item.lineTotalRub !== item.unitPriceRub * item.quantity
  parts.push(
    exact
      ? `${item.quantity} шт — ${rub(item.lineTotalRub!)}`
      : `${item.quantity} × ${rub(item.unitPriceRub)}`,
  )
  const restockOn = item.productSnapshot.restockOn
  if (restockOn) parts.push(`⏳ поступит ${formatDayMonthShort(restockOn)}`)
  return parts.join(' · ')
}

function preorderShipOnOf(order: {
  items?: Pick<NotifiableItem, 'productSnapshot'>[]
}): string | undefined {
  return order.items?.find((i) => i.productSnapshot.preorderShipOn)?.productSnapshot.preorderShipOn
}

function isPickupPoint(order: NotifiableOrder): boolean {
  return order.deliveryMethod === 'cdek_pvz'
}

// Страны в винительном падеже для фразы «Доставка в …» (CIS_COUNTRY_NAMES — именительный).
const CIS_COUNTRY_ACCUSATIVE: Record<CisCountry, string> = {
  BY: 'Беларусь',
  KZ: 'Казахстан',
  AM: 'Армению',
  KG: 'Киргизию',
}

// Доставка в страну ЕАЭС: адрес ПВЗ покупатель написал сам, отправку оформляет оператор.
function cisLabel(order: NotifiableOrder): string {
  const country = order.deliveryAddress.country
  const name = country ? CIS_COUNTRY_ACCUSATIVE[country] : 'другую страну'
  return `Доставка в ${name} (СДЭК, адрес вручную)`
}

// ИИН (Казахстан) или ПИН (Киргизия) получателя для таможни; null — номера нет.
function cisTaxId(order: NotifiableOrder): { label: string; value: string } | null {
  const { country, taxId } = order.deliveryAddress
  const rule = country ? CIS_TAX_ID[country] : undefined
  return rule && taxId ? { label: rule.label, value: taxId } : null
}

function deliveryCell(order: NotifiableOrder): string {
  const { address, deliveryPointCode } = order.deliveryAddress
  if (isPickupPoint(order)) {
    return deliveryPointCode ? `ПВЗ ${deliveryPointCode} · ${address}` : `ПВЗ · ${address}`
  }
  if (order.deliveryMethod === 'cdek_manual_cis') {
    const taxId = cisTaxId(order)
    const tail = taxId ? ` · ${taxId.label} ${taxId.value}` : ''
    return `${cisLabel(order)} · ${address}${tail}`
  }
  return `Курьер · ${address}`
}

export function sheetRow(order: NotifiableOrder): (string | number)[] {
  return [
    order.orderNumber,
    formatDateTime(order.createdAt),
    order.customerName,
    order.customerPhone,
    order.customerEmail,
    order.customerTelegram ?? '',
    deliveryCell(order),
    [
      giftLast(order.items).map(itemLine).join('\n'),
      order.giftMessage ? `Текст открытки: ${order.giftMessage}` : '',
    ]
      .filter(Boolean)
      .join('\n'),
    // Колонки таблицы не менялись, Товары + Доставка = Итого: «Товары» — со всеми
    // скидками, «Доставка» — вместе с надбавкой за оплату картой (CloudPayments).
    order.subtotalRub - order.discountRub - (order.promoDiscountRub ?? 0),
    order.shippingRub + (order.paymentSurchargeRub ?? 0),
    order.totalRub,
    STATUS_LABELS[order.status],
  ]
}

// Состав комплекта под строкой товара: реактив — количество в заказе.
function compositionLines(names: string[], perSet: number, sets: number): string[] {
  return names.map((name) => `— ${name} — ${perSet * sets} шт`)
}

// `reagentNames` — реактивы каталога; нужны только заказу с комплектом всех реактивов.
export function telegramCard(order: NotifiableOrder, reagentNames: string[] = []): string {
  const { deliveryPointCode } = order.deliveryAddress
  const address = clip(order.deliveryAddress.address, CARD_TEXT_LIMIT)
  const comment = order.deliveryAddress.comment
    ? clip(order.deliveryAddress.comment, CARD_TEXT_LIMIT)
    : order.deliveryAddress.comment
  const where =
    order.deliveryMethod === 'cdek_manual_cis'
      ? `${cisLabel(order)}: ${address}`
      : isPickupPoint(order)
        ? `ПВЗ${deliveryPointCode ? ` ${deliveryPointCode}` : ''}: ${address}`
        : `Курьер: ${address}`
  const shipping =
    order.shippingRub === 0 ? 'доставка бесплатно' : `доставка ${rub(order.shippingRub)}`

  // Ждём поступления — в заголовке: посылку собирают не сегодня, а после поступления.
  const restockDates = order.items
    .map((i) => i.productSnapshot.restockOn)
    .filter((d): d is string => Boolean(d))
    .sort()
  const restockOn = restockDates[restockDates.length - 1]
  const preorderShipOn = preorderShipOnOf(order)
  const preorderTag = preorderShipOn
    ? ` · 📦 ПРЕДЗАКАЗ, отправка ${formatDayMonthShort(preorderShipOn)}`
    : ''
  const restockTag = restockOn
    ? ` · ⏳ ЖДЁТ ПОСТУПЛЕНИЯ ${formatDayMonthShort(restockOn)}, отправка после`
    : ''
  const title = `Новый заказ ${escapeHtml(order.orderNumber)} · ${formatShortDateTime(order.createdAt)} - ${STATUS_LABELS[order.status]}${preorderTag}${restockTag}`
  const client = [
    'Клиент:',
    `Имя: ${escapeHtml(clip(order.customerName, CARD_NAME_LIMIT))}`,
    `Телефон: ${escapeHtml(formatPhone(order.customerPhone))}`,
  ]
  if (order.customerTelegram) client.push(`Телеграм: ${escapeHtml(order.customerTelegram)}`)
  client.push(`Адрес: ${escapeHtml(where)}`)
  const taxId = order.deliveryMethod === 'cdek_manual_cis' ? cisTaxId(order) : null
  if (taxId) client.push(`${taxId.label}: ${escapeHtml(taxId.value)}`)
  if (order.paymentProvider === 'cloudpayments') {
    client.push('Оплата: карта банка другой страны (CloudPayments)')
  }
  // Ввод покупателя — в цитате, чтобы его строки нельзя было выдать за поля карточки.
  if (comment) client.push('Комментарий:', `<blockquote>${escapeHtml(comment)}</blockquote>`)
  if (order.giftMessage) {
    client.push(
      'Текст открытки:',
      `<blockquote>${escapeHtml(clip(order.giftMessage, CARD_TEXT_LIMIT))}</blockquote>`,
    )
  }

  const goods = [`Товары ${rub(order.subtotalRub)}`]
  if (order.discountRub > 0) goods.push(`оптовая скидка −${rub(order.discountRub)}`)
  if (order.promoCode && (order.promoDiscountRub ?? 0) > 0) {
    goods.push(`промокод ${escapeHtml(order.promoCode)} −${rub(order.promoDiscountRub ?? 0)}`)
  }
  const surcharge =
    (order.paymentSurchargeRub ?? 0) > 0
      ? ` · надбавка за способ оплаты +${rub(order.paymentSurchargeRub ?? 0)}`
      : ''
  const totals = `${goods.join(' · ')} · ${shipping}${surcharge} · итого ${rub(order.totalRub)}`

  // Строка позиции и состав под ней (реактивы каталога для комплектов «все
  // реактивы», компоненты — для мини-комплектов).
  const blockOf = (item: NotifiableItem) => {
    const perSet = allReagentsPerSet(item.productSnapshot.sku)
    const kitNames = miniKitBySku(item.productSnapshot.sku)?.components?.map((c) => c.name)
    const composition =
      perSet !== null && reagentNames.length > 0
        ? compositionLines(reagentNames, perSet, item.quantity)
        : kitNames
          ? compositionLines(kitNames, 1, item.quantity)
          : null
    return { line: escapeHtml(itemLine(item)), parts: (composition ?? []).map(escapeHtml) }
  }
  const linesOf = (items: NotifiableItem[]) =>
    items.flatMap((i) => {
      const { line, parts } = blockOf(i)
      return [line, ...parts]
    })
  // Карточка — сборочное задание: всё, что склад кладёт в посылку, видно всегда.
  // Подарки (порог и приз рулетки) — отдельным блоком, место под него резервируем
  // заранее; при нехватке места обрезаются только оплаченные строки. Цифровой приз
  // в посылку не идёт — его блок отдельно, чтобы сборщик не искал его на полке.
  const sorted = giftLast(order.items)
  const paid = sorted.filter((i) => !isGiftItem(i))
  const parcelGifts = linesOf(sorted.filter((i) => isGiftItem(i) && !isDigitalGift(i)))
  const manualGifts = linesOf(sorted.filter(isDigitalGift))
  const giftSections: string[] = []
  if (parcelGifts.length > 0) giftSections.push(['В посылку, подарки:', ...parcelGifts].join('\n'))
  if (manualGifts.length > 0) {
    giftSections.push(['Выдать вручную, не в посылку:', ...manualGifts].join('\n'))
  }

  // Позиции добавляем, пока влезает в лимит, оставляя место на хвост, на
  // строку «…и ещё N позиций» и на блоки подарков.
  const reserve = 40
  let length =
    [title, ...client, 'Товары:', totals, ...giftSections].join('\n').length +
    2 * (3 + giftSections.length) +
    reserve
  const lines: string[] = []
  let shown = 0
  for (const item of paid) {
    const { line, parts } = blockOf(item)
    if (length + line.length + 1 > TELEGRAM_TEXT_LIMIT) break
    lines.push(line)
    length += line.length + 1
    shown += 1
    if (parts.length > 0) {
      // Состав — сколько влезет: хвост, который не поместился, считаем строкой.
      let added = 0
      for (const part of parts) {
        if (length + part.length + 1 > TELEGRAM_TEXT_LIMIT) break
        lines.push(part)
        length += part.length + 1
        added += 1
      }
      if (added < parts.length) lines.push(`…и ещё ${parts.length - added} реактивов`)
    }
  }
  const hidden = paid.length - shown
  if (hidden > 0) lines.push(`…и ещё ${hidden} ${pluralPositions(hidden)}`)

  return [
    title,
    client.join('\n'),
    ...(paid.length > 0 ? [['Товары:', ...lines].join('\n')] : []),
    ...giftSections,
    totals,
  ].join('\n\n')
}

export type ManagerAlertOrder = Pick<
  NotifiableOrder,
  'orderNumber' | 'customerName' | 'customerPhone' | 'totalRub'
> & { externalOrderId: string | null }

// Сигнал менеджеру: что случилось и что сделать руками. `cdekError` — текст
// отказа СДЭК (last_error отправления) для сигнала cdek:failed.
export function managerAlertText(
  order: ManagerAlertOrder,
  eventKey: OrderEventKey,
  { cdekError = null }: { cdekError?: string | null } = {},
): string {
  if (eventKey === 'cdek:failed') {
    return [
      `<b>Внимание: заказ ${escapeHtml(order.orderNumber)} не создан в СДЭК</b>`,
      cdekError ? `СДЭК: ${escapeHtml(cdekError)}` : '',
      'Заказ оплачен, покупателю обещан трек-номер. Исправьте причину и нажмите «Создать в СДЭК» в админке или оформите отправку в СДЭК вручную и сообщите покупателю трек.',
      `Покупатель: ${escapeHtml(order.customerName)}, ${escapeHtml(order.customerPhone)}`,
      `Сумма: ${rub(order.totalRub)}`,
    ]
      .filter(Boolean)
      .join('\n')
  }
  if (eventKey === 'payment:duplicate') {
    return [
      `<b>Внимание: заказ ${escapeHtml(order.orderNumber)} оплачен дважды</b>`,
      'Пришла ещё одна оплата уже оплаченного заказа: покупатель оплатил старую форму после повторной оплаты или смены способа оплаты. Найдите лишний платёж в кабинете Т-Кассы или Яндекс Пэй по номеру заказа и верните его покупателю.',
      `Покупатель: ${escapeHtml(order.customerName)}, ${escapeHtml(order.customerPhone)}`,
      `Сумма: ${rub(order.totalRub)}`,
    ].join('\n')
  }
  if (eventKey === 'roulette:double_prize') {
    return [
      `<b>Внимание: заказ ${escapeHtml(order.orderNumber)} — второй приз рулетки</b>`,
      'Заказ оплачен после неудачной оплаты или отмены, а в нём строка приза рулетки. Приз, который он тогда вернул, уже ушёл в другой заказ или истёк — или на этот номер телефона приз уже есть в другом заказе. Решите, класть ли приз в посылку, и предупредите покупателя, если нет.',
      'Заказ придержан: в СДЭК он сам не уйдёт. Когда решите — нажмите «Создать в СДЭК» в админке.',
      `Покупатель: ${escapeHtml(order.customerName)}, ${escapeHtml(order.customerPhone)}`,
      `Сумма: ${rub(order.totalRub)}`,
    ].join('\n')
  }
  const reason =
    eventKey === 'ycp:on_delivery'
      ? 'Яндекс прислал заказ с оплатой при получении. Такие заказы не поддерживаются: заказ не оплачен и в СДЭК не отправлен. Свяжитесь с покупателем.'
      : 'Яндекс отменил оплаченный заказ. Не отгружайте его. Если отправка в СДЭК уже создана — отмените её в СДЭК вручную. Проверьте возврат денег покупателю.'
  return [
    `<b>Внимание: заказ ${escapeHtml(order.orderNumber)} из Яндекса</b>`,
    escapeHtml(reason),
    `Покупатель: ${escapeHtml(order.customerName)}, ${escapeHtml(order.customerPhone)}`,
    `Сумма: ${rub(order.totalRub)}`,
    order.externalOrderId ? `Заказ в Яндексе: ${escapeHtml(order.externalOrderId)}` : '',
  ]
    .filter(Boolean)
    .join('\n')
}

export interface TrackEmailOrder {
  orderNumber: string
  customerName: string
  customerEmail: string
  publicToken: string
  /** Строки заказа — по ним видно предзаказ. */
  items?: Pick<NotifiableItem, 'productSnapshot'>[]
}

export interface TrackEmail {
  to: string
  subject: string
  text: string
  html: string
}

// Письмо покупателю, когда СДЭК выдал трек-номер. Ссылка на страницу заказа —
// с секретом во фрагменте (#t=), как в возврате из оплаты: браузер не шлёт его
// ни серверу, ни счётчикам. Без WEB_ORIGIN ссылку на заказ не ставим.
export function trackEmail(
  order: TrackEmailOrder,
  cdekNumber: string,
  { webOrigin, trackingUrl }: { webOrigin: string; trackingUrl: string },
  now: Date = new Date(),
): TrackEmail {
  const origin = webOrigin.trim().replace(/\/+$/, '')
  const orderUrl = origin
    ? `${origin}/order/${encodeURIComponent(order.orderNumber)}#t=${encodeURIComponent(order.publicToken)}`
    : null
  // Предзаказ: СДЭК выдаёт номер сразу после оплаты, но посылка поедет позже —
  // «передан в СДЭК» было бы неправдой.
  const preorderShipOn = preorderShipOnOf(order)
  const status =
    preorderShipOn && moscowToday(now) < preorderShipOn
      ? `Предзаказ ${order.orderNumber} зарегистрирован в СДЭК. Отправим его ${formatDayMonth(preorderShipOn)}.`
      : `Заказ ${order.orderNumber} передан в СДЭК.`
  const name = order.customerName.trim()
  const greeting = name ? `Здравствуйте, ${name}!` : 'Здравствуйте!'
  const text = [
    greeting,
    '',
    `${status} Трек-номер: ${cdekNumber}.`,
    `Отследить посылку: ${trackingUrl}`,
    orderUrl ? `Страница заказа: ${orderUrl}` : '',
    '',
    'Когда посылка приедет, СДЭК пришлёт уведомление.',
    '',
    'Химичка, ximi4ka.ru',
  ]
    .filter((line, i, all) => line !== '' || all[i - 1] !== '')
    .join('\n')
  const link = (href: string, label: string) =>
    `<a href="${escapeAttr(href)}">${escapeHtml(label)}</a>`
  const html = [
    `<p>${escapeHtml(greeting)}</p>`,
    `<p>${escapeHtml(status)}<br>Трек-номер: <b>${escapeHtml(cdekNumber)}</b></p>`,
    `<p>${link(trackingUrl, 'Отследить посылку на сайте СДЭК')}</p>`,
    orderUrl ? `<p>${link(orderUrl, 'Страница заказа')}</p>` : '',
    '<p>Когда посылка приедет, СДЭК пришлёт уведомление.</p>',
    '<p>Химичка, ximi4ka.ru</p>',
  ]
    .filter(Boolean)
    .join('\n')
  return {
    to: order.customerEmail.trim(),
    subject: `Заказ ${order.orderNumber}: трек-номер СДЭК ${cdekNumber}`,
    text,
    html,
  }
}

function escapeAttr(s: string): string {
  return escapeHtml(s).replace(/"/g, '&quot;')
}

/**
 * Что показываем партнёру об оплаченном заказе по его коду. Отдельный узкий тип,
 * а не NotifiableOrder: имя, контакты и адрес покупателя сюда не передаются вовсе,
 * поэтому и в текст попасть не могут.
 */
export interface PartnerOrderNotice {
  // Номера заказа магазина здесь нет: он сквозной — по соседним номерам партнёр
  // видел бы на публичной странице статуса чужие заказы и по разнице номеров —
  // сколько заказов у магазина. Партнёр видит свой счётчик за месяц.
  paidAt: Date
  /** Код так, как его выдали партнёру («MarkovC»). */
  displayCode: string
  /** Купленные товары; подарки и призы сюда не передаются. */
  items: { name: string; quantity: number }[]
  promoDiscountRub: number
  rewardRub: number
  /** Итог по коду за текущий месяц по Москве, этот заказ включён. */
  month: { label: string; rewardRub: number; orders: number }
}

export function partnerOrderText(n: PartnerOrderNotice): string {
  const lines = [
    `🤝 <b>Оплачен заказ по промокоду ${escapeHtml(n.displayCode)}</b>`,
    `Заказ № ${n.month.orders} за ${n.month.label} · ${formatDateTime(n.paidAt)}`,
    '',
    ...n.items.map((i) => `• ${escapeHtml(clip(i.name, CARD_NAME_LIMIT))} × ${i.quantity}`),
    '',
  ]
  if (n.promoDiscountRub > 0) lines.push(`Скидка покупателю по коду: ${rub(n.promoDiscountRub)}`)
  lines.push(
    `<b>Ваше вознаграждение: ${rub(n.rewardRub)}</b>`,
    `За ${n.month.label}: ${rub(n.month.rewardRub)} · заказов: ${n.month.orders}`,
  )
  return lines.join('\n')
}
