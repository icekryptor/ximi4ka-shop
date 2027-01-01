import type { DeliveryDestination, ShippingPackage } from './shipping.js'
import type { OrderNotificationDto } from './notifications.js'
import type { CdekShipmentDto } from './cdek.js'
import type { CisCountry, CisDeliveryDestination } from './cis.js'
import type { PublicOrderMaterial } from './materials.js'
import type { GiftSource, RouletteCheckoutOutcome, RouletteTier } from './roulette.js'

export type OrderStatus = 'pending' | 'paid' | 'shipped' | 'delivered' | 'failed' | 'cancelled'

/** Статусы оплаченного заказа: деньги получены, заказ не отменён. */
export const PAID_ORDER_STATUSES = ['paid', 'shipped', 'delivered'] as const

export function isPaidOrderStatus(status: OrderStatus): boolean {
  return (PAID_ORDER_STATUSES as readonly OrderStatus[]).includes(status)
}

// Payment provider actually wired to the order. `manual` — no online payment:
// the order stays pending and a manager contacts the customer. `tbank` —
// Т-Касса (Т-Банк, ex-Tinkoff Kassa) internet acquiring. `ycp` — оплату принял
// Яндекс (Яндекс Пэй, Сплит) в «Купить в 1 клик»; в Т-Кассу такие заказы не идут.
// `yandex_pay` — Яндекс Пэй на чекауте сайта (картой или Сплитом): заказ в Яндексе
// создаёт наш сервер, статус приходит вебхуком и сверкой. `cloudpayments` —
// платёжная ссылка CloudPayments (Visa / Mastercard банков стран ЕАЭС).
export type PaymentProvider = 'manual' | 'tbank' | 'ycp' | 'yandex_pay' | 'cloudpayments'

/**
 * Способ оплаты на чекауте. Оба способа Яндекса создают заказ провайдера
 * yandex_pay; yandex_split открывает форму Яндекса сразу на Сплите.
 */
export type CheckoutPaymentMethod = 'tbank' | 'yandex_pay' | 'yandex_split' | 'cloudpayments'

/** Яндекс Пэй в публичных настройках; null — недоступен. */
export interface PublicYandexPay {
  split: true
  /** Только в боевом режиме: в песочнице Merchant ID служит ключом API. */
  merchantId?: string
}

/** CloudPayments в публичных настройках; null — способ недоступен. */
export interface PublicCloudPayments {
  /** Надбавка за способ оплаты, целые проценты; 0 — без надбавки. */
  surchargePercent: number
}

// Откуда пришёл заказ: витрина или «Купить в 1 клик» в Яндексе (YCP).
export type OrderSource = 'site' | 'ycp'

export type DeliveryMethod = 'cdek_pvz' | 'cdek_courier'

// Способ в сохранённом заказе: к двум способам СДЭК добавлена доставка в страны
// ЕАЭС с адресом ПВЗ вручную (cdek_manual_cis). Оформляется только через чекаут.
export type OrderDeliveryMethod = DeliveryMethod | 'cdek_manual_cis'

export interface OrderItemSnapshot {
  name: string
  sku: string | null
  priceRub: number
  /** Добавка (открытка, упаковка): не входит в порог подарка, доставку и скидки. */
  isAddon?: true
  /** Редкость выпавшего приза рулетки (у остальных строк нет). */
  rouletteTier?: RouletteTier
  /** Нефизический приз рулетки (доступ к платформе): не едет в посылке, выдаёт менеджер. */
  digital?: true
  /** Товар поступит на склад в эту дату (ГГГГ-ММ-ДД, shared/types/restock): отправка после неё. */
  restockOn?: string
  /** Предзаказ: дата отправки (ГГГГ-ММ-ДД), обещанная покупателю. */
  preorderShipOn?: string
}

export interface OrderItem {
  id: string
  orderId: string
  productId: string
  productSnapshot: OrderItemSnapshot
  quantity: number
  unitPriceRub: number
  /** Сумма строки с оптовой скидкой; null у старых заказов (тогда unitPriceRub × quantity). */
  lineTotalRub: number | null
  /** Подарок к заказу: строка за 0 ₽, в чек оплаты не входит. */
  isGift?: boolean
  /** Откуда подарок: порог заказа или рулетка; null у обычных строк и старых заказов. */
  giftSource?: GiftSource | null
}

export interface DeliveryAddress {
  address: string
  comment: string | null
  // Из виджета СДЭК. У заказов до интеграции этих полей нет.
  cityCode?: number | null
  deliveryPointCode?: string | null
  postalCode?: string | null
  // Доставка в страну ЕАЭС (cdek_manual_cis): страна и город из списка городов с ПВЗ.
  country?: CisCountry | null
  city?: string | null
  // ИИН (Казахстан) или ПИН (Киргизия) получателя — для таможни; другим странам не нужен.
  taxId?: string | null
  // Расчёт доставки на момент заказа. source: 'fallback' — калькулятор СДЭК
  // не ответил, взята фиксированная ставка: такой заказ стоит проверить.
  quote?: {
    tariffCode: number
    cdekPriceRub: number | null
    periodMin: number | null
    periodMax: number | null
    source: 'cdek' | 'fallback'
  } | null
  // Места отправления на момент заказа (packCart) — по ним создаётся заказ в
  // СДЭК. У заказов до этапа 4 поля нет.
  packages?: ShippingPackage[]
}

// One entry per status transition — appended by the checkout flow, the
// payment webhook, the reconciliation job, and manual admin actions.
export interface OrderStatusHistoryEntry {
  from: OrderStatus | null
  to: OrderStatus
  at: string
  by: 'tbank' | 'admin' | 'reconcile' | 'ycp' | 'yandex_pay' | 'cloudpayments' | 'cdek'
  comment?: string
}

// --- атрибуция заказа ---

/**
 * Одно касание: откуда посетитель пришёл на сайт. Всё берётся из адресной
 * строки и referrer браузера и приходит от клиента, поэтому это подсказка для
 * анализа рекламы, а не доказательство: подделать может кто угодно.
 */
export interface AttributionTouch {
  /** Когда зафиксировано (ISO). */
  at: string
  /** Страница входа: путь без параметров. */
  landing: string
  /** Откуда пришёл: адрес без параметров; нет — прямой заход. */
  referrer?: string
  /** Метка клика Яндекс Директа. */
  yclid?: string
  /** Метка перехода из органической выдачи Яндекса. */
  ysclid?: string
  utm_source?: string
  utm_medium?: string
  utm_campaign?: string
  utm_term?: string
  utm_content?: string
}

/** Первое касание (канал) и последнее рекламное (метки для конверсий). */
export interface OrderAttribution {
  first?: AttributionTouch
  last?: AttributionTouch
}

/** Отправка оплаты заказа в Яндекс.Метрику как офлайн-конверсии (только для админки). */
export interface MetrikaConversionDto {
  state: 'pending' | 'sending' | 'sent' | 'failed'
  /** Идентификатор цели в Метрике. */
  target: string
  priceRub: number
  attempts: number
  /** Номер загрузки в Метрике: по нему ищут её в отчёте «Офлайн-конверсии». */
  uploadId: string | null
  sentAt: string | null
  lastError: string | null
}

export interface OrderDto {
  id: string
  orderNumber: string
  status: OrderStatus
  customerName: string
  customerPhone: string
  customerEmail: string
  customerTelegram: string | null
  deliveryAddress: DeliveryAddress
  deliveryMethod: string
  /** Откуда заказ. API отдаёт всегда; в типе необязательно, чтобы старые фикстуры не ломались. */
  source?: OrderSource
  /** Товары по обычным ценам. */
  subtotalRub: number
  /** Оптовая скидка (наборы, проценты на реагенты, цены партий). */
  discountRub: number
  /** Промокод заказа (null — без промокода) и его скидка; totalRub = subtotalRub − discountRub − promoDiscountRub + shippingRub + paymentSurchargeRub. */
  promoCode?: string | null
  promoDiscountRub?: number
  /** Текст открытки; null или нет поля — открытки в заказе нет. */
  giftMessage?: string | null
  shippingRub: number
  /** Надбавка за оплату через CloudPayments; 0 — у остальных способов и при проценте 0. */
  paymentSurchargeRub: number
  totalRub: number
  paymentProvider: PaymentProvider
  paymentIntentId: string | null
  paymentUrl: string | null
  statusHistory: OrderStatusHistoryEntry[]
  items: OrderItem[]
  /** Откуда пришёл покупатель; null — заказ оформлен до появления атрибуции или без неё. */
  attribution?: OrderAttribution | null
  /** Адрес и браузер покупателя при оформлении (только для админки). */
  clientIp?: string | null
  clientUserAgent?: string | null
  /** null — конверсию не ставили (нет yclid или отправка выключена). */
  metrikaConversion?: MetrikaConversionDto | null
  notifications?: OrderNotificationDto[]
  // Заказ в СДЭК (только в деталях админки).
  cdekShipment?: CdekShipmentDto | null
  cdekOrdersEnabled?: boolean
  // Флаг включён, но обработчик очереди не запущен (сломанная настройка) —
  // причина для админки; null — обработчик в порядке или флаг выключен.
  cdekWorkerProblem?: string | null
  createdAt: string
  paidAt: string | null
  erpSyncedAt: string | null
  /** Кэшбек: обещано, сколько начислено (только в деталях админки), недобор из-за возврата. */
  /** Покупатель, к которому привязан заказ (null — гостевой); только в деталях админки. */
  customerId?: string | null
  cashbackPromisedCoins?: number
  cashbackAccruedCoins?: number
  /** Вознаграждение партнёру по партнёрскому промокоду, ₽ (0 — без него). */
  partnerRewardRub?: number
  cashbackShortfallCoins?: number
  /** Когда заказ вручён (СДЭК) и проблема с доставкой, если есть. */
  deliveredAt?: string | null
  deliveryProblem?: string | null
}

// --- checkout API contract ---

// Куда везём в чекауте: Россия (виджет и пикеры СДЭК) или страна ЕАЭС (адрес вручную).
export type CheckoutDelivery = (DeliveryDestination | CisDeliveryDestination) & {
  comment?: string
}

export interface CheckoutRequest {
  items: Array<{ productId: string; quantity: number }>
  /** Подарок на выбор (реактив из списка); сервер проверяет порог, наличие и список. */
  giftProductId?: string
  /** Приз рулетки или подарок на выбор — к заказу что-то одно; нет — приз в приоритете. */
  giftChoice?: 'roulette' | 'gift'
  /** Промокод; сервер сверяет его сам и отвечает 400 promo_invalid на неизвестный. */
  promoCode?: string
  /** Текст открытки; сервер чистит его (normalizeGiftMessage) и сохраняет только вместе с открыткой в корзине. */
  giftMessage?: string
  /** Способ оплаты; не указан или tbank — как раньше. Недоступный Яндекс сервер отклоняет 400. */
  paymentMethod?: CheckoutPaymentMethod
  /** Галочка «Создать личный кабинет»: гостю с почтой сервер заведёт аккаунт и войдёт в него. */
  createAccount?: boolean
  /** Галочка предзаказа: покупатель согласен с датой отправки. Без неё предзаказ — 409. */
  preorderAccepted?: boolean
  /** Сумма товаров, которую видел покупатель (до промокода). У сервера выше — 409 price_changed. */
  goodsTotalRub?: number
  customer: { name: string; phone: string; email?: string; telegram?: string }
  // Куда везём — из виджета СДЭК (см. DeliveryDestination) + комментарий.
  delivery: CheckoutDelivery
  /** Ловушка для ботов: скрытое поле формы. Люди его не видят, поэтому живой клиент не шлёт его вовсе. */
  hp_check?: string
  /** Откуда пришёл покупатель (метки из URL и referrer); необязательно, кривое значение сервер отбрасывает. */
  attribution?: OrderAttribution
}

export interface CheckoutResponse {
  orderNumber: string
  paymentUrl: string | null
  /** Секрет заказа для ссылки на его страницу: `/order/<номер>?t=<токен>`. */
  publicToken: string
  /**
   * Итог галочки «Создать личный кабинет»: created — аккаунт заведён и браузер в нём;
   * exists — на эту почту аккаунт уже есть, заказ появится в нём после входа.
   * Нет поля — галочки не было (или покупатель уже вошёл, или нет почты).
   */
  account?: CheckoutAccountOutcome
  /** Приз рулетки: только если у вошедшего покупателя был неиспользованный спин. */
  roulette?: RouletteCheckoutOutcome
  /** Имя приза из строки заказа — только при `roulette: 'applied'`. */
  rouletteName?: string
}

export type CheckoutAccountOutcome = 'created' | 'exists'

/** Трек СДЭК на странице заказа; pending — заказ ещё регистрируется в СДЭК. */
export interface PublicOrderShipment {
  state: 'pending' | 'created' | 'failed'
  trackingNumber: string | null
  trackingUrl: string | null
}

// Ответ публичного статуса заказа — без персональных данных. Без верного секрета
// заказа (?t=) в нём только номер и статус: номера идут подряд и перебираются, а сумма,
// способ оплаты и даты чужого заказа — не для посторонних. Все поля ниже статуса — только
// с секретом. По `paymentProvider` страница решает, ждать ли результат платежа (опрос)
// или показать текст ручного заказа «менеджер свяжется».
export interface PublicOrderStatus {
  orderNumber: string
  status: OrderStatus
  /** Только при верном секрете заказа (?t=). */
  totalRub?: number
  /** Только при верном секрете заказа (?t=). */
  paymentProvider?: PaymentProvider
  /** Только при верном секрете заказа (?t=). */
  createdAt?: string
  /** Только при верном секрете заказа (?t=). */
  paidAt?: string | null
  /** Только при верном секрете: предзаказ — дата отправки (ГГГГ-ММ-ДД). */
  preorderShipOn?: string
  /**
   * Только при верном секрете заказа (?t=). null — заказ не уходит в СДЭК
   * (флаг выключен, не оплачен или доставка не СДЭК).
   */
  shipment?: PublicOrderShipment | null
  /**
   * Только при верном секрете заказа (?t=): материалы, выданные этому заказу и
   * не отозванные. Выдачи появляются при оплате, поэтому до неё список пуст.
   */
  materials?: PublicOrderMaterial[]
  /**
   * Только при верном секрете заказа (?t=) и только у неоплаченного заказа
   * Яндекс Пэй: ссылка на форму Яндекса для кнопки «Оплатить».
   */
  paymentUrl?: string | null
  /**
   * Только при верном секрете заказа и только у заказа Т-Кассы или Яндекс Пэй: создан ли
   * платёж у провайдера. false — платёж при оформлении не создался, ждать оплаты не от
   * чего, страница сразу предлагает «Оплатить» (POST /api/public/orders/:number/pay).
   */
  paymentStarted?: boolean
  /**
   * Только при верном секрете заказа: какими способами неоплаченный заказ можно оплатить
   * со страницы заказа (POST /api/public/orders/:number/pay). Нет поля или пусто — нельзя.
   */
  paymentOptions?: RetryPaymentMethod[]
}

/** Способ оплаты на странице заказа: Т-Касса (карта, СБП) или Сплит через Яндекс Пэй. */
export type RetryPaymentMethod = 'tbank' | 'yandex_split'
