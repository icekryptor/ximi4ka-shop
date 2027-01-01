import { Router } from 'express'
import type {
  CheckoutAccountOutcome,
  CheckoutResponse,
  DeliveryQuote,
  OrderAttribution,
} from '@ximi4ka-shop/shared'
import {
  isRouletteDigitalPrize,
  type RouletteCheckoutOutcome,
} from '@ximi4ka-shop/shared/types/roulette'
import {
  CIS_TAX_ID,
  cisShippingRub,
  cisTaxIdError,
  isCisCity,
  normalizeTaxId,
} from '@ximi4ka-shop/shared/types/cis'
import { GIFT_CARD_SLUG, normalizeGiftMessage } from '@ximi4ka-shop/shared/types/giftAddons'
import { paymentSurchargeRub } from '@ximi4ka-shop/shared/types/payment'
import { findPromo, promoAmounts } from '@ximi4ka-shop/shared/types/promo'
import { activePreorder, formatDayMonth, restockDate } from '@ximi4ka-shop/shared/types/restock'
import { AppDataSource } from '../config/dataSource.js'
import { promisedCashback } from '../lib/coins/cashback.js'
import { getSettings } from '../lib/settings.js'
import { Order } from '../entities/Order.js'
import { OrderItem } from '../entities/OrderItem.js'
import { Customer } from '../entities/Customer.js'
import type { Product } from '../entities/Product.js'
import { getCdekClient } from '../lib/cdek/index.js'
import { isKnownDeliveryPoint } from '../lib/cdek/locations.js'
import { enqueueOrderEvent } from '../lib/notifications/outbox.js'
import { createCloudPaymentsOrder } from '../lib/payments/cloudpayments/client.js'
import {
  getCloudPaymentsConfig,
  isCloudPaymentsCheckoutAvailable,
  type CloudPaymentsConfig,
} from '../lib/payments/cloudpayments/config.js'
import { getPaymentProvider } from '../lib/payments/index.js'
import { MAX_EMAIL_LENGTH } from '../lib/payments/receipt.js'
import { createYandexOrder } from '../lib/payments/yandexPay/client.js'
import { isYandexPayAvailable } from '../lib/payments/yandexPay/config.js'
import { loadGift } from '../lib/gift.js'
import {
  findRoulettePrizeForCheckout,
  markRoulettePrizeClaimed,
  reserveRoulettePrize,
} from '../lib/roulette/claim.js'
import { lockRouletteCustomer } from '../lib/roulette/visitorSpins.js'
import { loadCart } from '../lib/shipping/cart.js'
import { packCart, type PackLine } from '../lib/shipping/pack.js'
import {
  DeliveryUnavailableError,
  deliveryConfigFromEnv,
  quoteDelivery,
} from '../lib/shipping/quote.js'
import { nextOrderNumber } from '../lib/orderNumber.js'
import { isUniqueViolation } from '../lib/pgErrors.js'
import { findCustomerSession, startCustomerSession } from '../lib/account/session.js'
import { createUnverifiedCustomer, lookupEmailOwner } from '../lib/account/emailVerification.js'
import { normalizeEmail } from '../lib/account/emailCodes.js'
import { savePartnerReward } from '../lib/partners/reward.js'
import { badRequest, conflict } from './errors.js'
import { findAdminSession } from './middleware/requireAdminAuth.js'
import { CheckoutSchema } from './checkout.schemas.js'

export const checkoutRouter: Router = Router()

// Вес подарка в упаковку: тот же товар уже в корзине — прибавляем штуку к его
// позиции, чтобы productId в местах не двоился.
function withGiftUnit(packLines: PackLine[], gift: Product): PackLine[] {
  const same = packLines.find((l) => l.productId === gift.id)
  if (same) {
    return packLines.map((l) => (l === same ? { ...l, quantity: l.quantity + 1 } : l))
  }
  return [
    ...packLines,
    {
      productId: gift.id,
      quantity: 1,
      weightG: gift.weightG,
      shipBoxes: gift.shipBoxes ?? [],
      looseUnits: gift.looseUnits ?? 1,
      minBox: gift.minBox,
    },
  ]
}

// Повтор запроса с тем же Idempotency-Key отвечает как первый: приз в заказе есть —
// applied и имя из снимка строки приза, нет — поля нет (исход «почему нет» первого
// ответа не хранится).
async function replayResponse(order: Order): Promise<{ data: CheckoutResponse }> {
  const [prizeLine] = (await AppDataSource.query(
    `SELECT product_snapshot->>'name' AS name FROM order_items
      WHERE order_id = $1 AND gift_source = 'roulette' LIMIT 1`,
    [order.id],
  )) as { name: string | null }[]
  return prizeLine
    ? checkoutResponse(order, 'applied', prizeLine.name)
    : checkoutResponse(order, undefined)
}

/** rouletteName — имя приза из снимка строки заказа, только при applied. */
function checkoutResponse(
  order: Order,
  roulette?: RouletteCheckoutOutcome,
  rouletteName?: string | null,
  account?: CheckoutAccountOutcome,
): { data: CheckoutResponse } {
  return {
    data: {
      orderNumber: order.orderNumber,
      paymentUrl: order.paymentUrl ?? null,
      publicToken: order.publicToken,
      ...(roulette ? { roulette } : {}),
      ...(roulette === 'applied' && rouletteName ? { rouletteName } : {}),
      ...(account ? { account } : {}),
    },
  }
}

// POST /api/checkout — creates an Order + OrderItems from the cart.
//
// Prices, availability and shipping are recomputed from the database; the
// client only sends product ids and quantities. An optional Idempotency-Key
// header makes retries safe: the same key always returns the order created
// by the first successful attempt.
checkoutRouter.post('/', async (req, res, next) => {
  try {
    // Ловушка для ботов: поле скрыто от людей, а формы-спамеры заполняют всё
    // подряд. Живой покупатель его не увидит и не заполнит. Непустым считаем
    // любое значение, не только строку: бот может прислать и число, и массив.
    // Лимит частоты на этот маршрут стоит в app.ts (guard).
    const trap = (req.body as { hp_check?: unknown } | undefined)?.hp_check
    const trapFilled =
      trap !== undefined && trap !== null && !(typeof trap === 'string' && trap.trim() === '')
    if (trapFilled) {
      // В лог — чтобы видеть и атаки, и ложные срабатывания автозаполнения.
      console.warn('checkout: ловушка для ботов заполнена', {
        ip: req.ip,
        userAgent: (req.headers['user-agent'] ?? '').slice(0, 200),
      })
      throw badRequest(
        'bot_suspected',
        'Не удалось оформить заказ. Проверьте данные и попробуйте ещё раз',
      )
    }

    const parsed = CheckoutSchema.parse(req.body)
    // Атрибуцию схема молча отбрасывает, чтобы заказ не срывался; в лог — чтобы
    // расхождение форматов витрины и сервера не осталось незамеченным (без значений).
    const sentAttribution = (req.body as { attribution?: unknown } | undefined)?.attribution
    if (sentAttribution !== undefined && sentAttribution !== null && !parsed.attribution) {
      console.warn('checkout: атрибуция отброшена из-за формата')
    }
    const idempotencyKey = req.header('Idempotency-Key')?.trim() || null

    const orderRepo = AppDataSource.getRepository(Order)

    if (idempotencyKey) {
      const existing = await orderRepo.findOneBy({ idempotencyKey })
      if (existing) {
        res.status(200).json(await replayResponse(existing))
        return
      }
    }

    // Промокод проверяет только сервер. Пустая строка — «без промокода»; всё
    // остальное, чего нет в списке, отклоняем, чтобы покупатель не заплатил
    // больше, чем ему показали.
    const promo = parsed.promoCode?.trim() ? findPromo(parsed.promoCode) : null
    if (parsed.promoCode?.trim() && !promo) {
      throw badRequest('promo_invalid', 'Промокод не найден')
    }

    // Страны ЕАЭС: чек Т-Кассы принимает только email или номер +7…, поэтому без
    // email заказ не оплатить; город — только из списка городов с ПВЗ СДЭК.
    if (parsed.delivery.method === 'cdek_manual_cis') {
      const email = parsed.customer.email
      if (!email) {
        throw badRequest('email_required', 'Укажите email — на него придёт чек')
      }
      // Чек берёт email только до 64 символов (receipt.ts), длиннее — fallback на +7,
      // которого у покупателя из ЕАЭС нет.
      if (email.length > MAX_EMAIL_LENGTH) {
        throw badRequest('email_required', 'Укажите email до 64 символов — на него придёт чек')
      }
      if (!isCisCity(parsed.delivery.country, parsed.delivery.city)) {
        throw badRequest(
          'delivery_city_unavailable',
          'Доставка в этот город недоступна — выберите город из списка',
        )
      }
      // Казахстану и Киргизии нужен ИИН/ПИН получателя: без него посылку не пропустит таможня.
      const taxIdError = cisTaxIdError(parsed.delivery.country, parsed.delivery.taxId ?? '')
      if (taxIdError) throw badRequest('tax_id_invalid', taxIdError)
    }

    // Яндекс Пэй / Сплит: проверяем до расчёта доставки и до заказа — недоступный
    // способ даёт 400 без заказа. При доставке в ЕАЭС пунктов Яндекса нет (спека),
    // правило проверяет и сервер. Без paymentMethod или с tbank — всё как раньше.
    const yandexMethod =
      parsed.paymentMethod === 'yandex_pay' || parsed.paymentMethod === 'yandex_split'
    if (yandexMethod) {
      if (parsed.delivery.method === 'cdek_manual_cis') {
        throw badRequest(
          'payment_method_unavailable',
          'Яндекс Пэй и Сплит недоступны при доставке в страны ЕАЭС',
        )
      }
      if (!(await isYandexPayAvailable())) {
        throw badRequest('payment_method_unavailable', 'Яндекс Пэй сейчас недоступен')
      }
    }

    // CloudPayments — карты Visa / Mastercard банков стран ЕАЭС, только при доставке
    // туда (B7). Недоступный способ — 400 без заказа. Конфигурация нужна ниже: процент
    // надбавки берём из неё, клиенту не доверяем. Режим «Тест» на проде — только
    // вошедшему админу; сессию ищем лишь в этом случае, остальные заказы не замедляем.
    const cloudMethod = parsed.paymentMethod === 'cloudpayments'
    let cloudConfig: CloudPaymentsConfig | null = null
    if (cloudMethod) {
      if (parsed.delivery.method !== 'cdek_manual_cis') {
        throw badRequest(
          'payment_method_unavailable',
          'Оплата картой банка другой страны доступна только при доставке в страны ЕАЭС',
        )
      }
      const cfg = await getCloudPaymentsConfig()
      // Сессия важна только для режима «Тест» на production — иначе без запроса к базе.
      const adminMatters =
        cfg?.enabled === true && cfg.mode === 'test' && process.env.NODE_ENV === 'production'
      const admin = adminMatters && (await findAdminSession(req)) !== null
      if (!isCloudPaymentsCheckoutAvailable(cfg, process.env, { admin })) {
        throw badRequest(
          'payment_method_unavailable',
          'Оплата картой банка другой страны сейчас недоступна',
        )
      }
      cloudConfig = cfg
    }

    // Пункт сверяем со списком города из того же кеша, что видел покупатель
    // (спека §4.3). СДЭК не ответил — заказ принимаем: оформление важнее, а
    // закрытый пункт всплывёт ошибкой при создании заказа в СДЭК.
    if (parsed.delivery.method === 'cdek_pvz') {
      const known = await isKnownDeliveryPoint(
        getCdekClient(),
        parsed.delivery.cityCode,
        parsed.delivery.deliveryPointCode,
      )
      if (known === false) {
        throw badRequest('delivery_point_unknown', 'Пункт выдачи не найден — выберите другой')
      }
    }

    // Предзаказ: деньги берём сейчас, отправим позже — без явного согласия с датой
    // заказ не создаём (в том числе со страницы, открытой до начала предзаказа).
    const preorder = activePreorder()
    if (preorder && !parsed.preorderAccepted) {
      throw conflict(
        'preorder_not_accepted',
        `Сейчас действует предзаказ: отправим ${formatDayMonth(preorder.shipOn)}. Подтвердите дату отправки и оформите заказ ещё раз`,
        preorder,
      )
    }

    const cart = await loadCart(parsed.items)
    // Товары и добавки (открытка, упаковка) loadCart отдаёт раздельно. Порог подарка,
    // доставка, тариф ЕАЭС, промокод и кэшбек считаются только по товарам; в сумму
    // заказа (subtotal, total) и в вес посылки добавки входят.
    const { lines, addonLines, subtotalRub, discountRub, addonsRub } = cart
    // Цены в корзине хранит браузер: предзаказ закончился или товар подорожал, пока
    // страница была открыта, — не списываем больше, чем показали.
    if (parsed.goodsTotalRub !== undefined && subtotalRub - discountRub > parsed.goodsTotalRub) {
      throw conflict('price_changed', 'Цены изменились. Проверьте сумму и оформите заказ ещё раз')
    }
    const { delivery } = parsed
    // Текст открытки сохраняем, только если открытка в заказе; пустой — null.
    const hasGiftCard = addonLines.some((l) => l.product.slug === GIFT_CARD_SLUG)
    const giftMessage =
      hasGiftCard && parsed.giftMessage ? normalizeGiftMessage(parsed.giftMessage) || null : null

    // Личный кабинет (спека кабинета §6): заказ идёт в аккаунт вошедшего
    // покупателя или владельца подтверждённого email из заказа. Аккаунтов
    // чекаут не создаёт. CSRF не нужен — SameSite=lax не отправит cookie
    // сессии в кросс-сайтовом POST. Сессия нужна раньше мест: от неё зависит приз.
    const session = await findCustomerSession(req)

    // Подарок едет в посылке, поэтому в местах для СДЭК он есть; на сумму заказа
    // и порог бесплатной доставки он не влияет (строка за 0 ₽). Цену доставки
    // покупателю считаем по местам без подарка: ту же цену он видел в чекауте
    // до выбора «Оформить» (превью не знает про подарок).
    const gift = await loadGift(parsed.giftProductId, subtotalRub - discountRub)
    // Приз рулетки — только вошедшему (не по совпадению почты), порог — тот же, что у
    // подарка. Окончательно его закрепляет транзакция заказа (reserveRoulettePrize).
    // К заказу — что-то одно: приз или подарок. Выбран доступный подарок — приз не ищем,
    // спин остаётся свободным до своего срока; иначе подарок — запасной, если приз не дастся.
    const prize =
      session && !(parsed.giftChoice === 'gift' && gift)
        ? await findRoulettePrizeForCheckout(
            session.customer.id,
            subtotalRub - discountRub,
            parsed.customer.phone,
          )
        : null
    // Добавки так же: едут в посылке, но цену доставки не меняют. Места считаем в двух
    // вариантах: приз может не достаться заказу (его забрал параллельный чекаут).
    // Нефизический приз (доступ к платформе) в посылку не идёт — места как без приза.
    // С призом подарка в заказе нет, поэтому места с призом — без подарка.
    const quotePackages = packCart(cart.packLines)
    const giftPackLines = gift ? withGiftUnit(cart.packLines, gift) : cart.packLines
    const packages = packCart([...giftPackLines, ...cart.addonPackLines])
    const digitalPrize = prize?.kind === 'apply' && isRouletteDigitalPrize(prize.product.slug)
    const packagesWithPrize =
      prize?.kind === 'apply' && !digitalPrize
        ? packCart([...withGiftUnit(cart.packLines, prize.product), ...cart.addonPackLines])
        : packCart([...cart.packLines, ...cart.addonPackLines])

    // Цену доставки считает только сервер: сумма, которую показал виджет, —
    // подсказка для интерфейса, клиенту не доверяем. Россия — по калькулятору
    // СДЭК; страны ЕАЭС — по таблице shared (адрес ПВЗ вручную, калькулятор не нужен).
    let quote: DeliveryQuote | null = null
    let shippingRub: number
    if (delivery.method === 'cdek_manual_cis') {
      shippingRub = cisShippingRub(delivery.country, subtotalRub - discountRub)
    } else {
      // Порог бесплатной доставки — по сумме, которую платят за товары. СДЭК
      // отказал в тарифе — заказ не создаём: иначе покупатель оплатит доставку,
      // которую СДЭК потом не примет (XM-2026-00153).
      try {
        quote = await quoteDelivery(
          {
            destination: delivery,
            subtotalRub: subtotalRub - discountRub,
            packages: quotePackages,
            // Товар ещё не поступил — срок, который видит покупатель, сдвинут.
            delayDays: cart.restockDelayDays,
          },
          { cdek: getCdekClient(), config: deliveryConfigFromEnv() },
        )
      } catch (err) {
        if (err instanceof DeliveryUnavailableError) {
          throw badRequest('delivery_unavailable', err.message)
        }
        throw err
      }
      shippingRub = quote.customerPriceRub
    }
    // Промо берётся с сумм строк товаров после оптовых скидок (добавки не участвуют).
    // Доставка и порог бесплатной доставки выше посчитаны от суммы ДО промокода и не
    // меняются. Партнёрский код даёт ещё и вознаграждение партнёру.
    const promoResult = promo
      ? promoAmounts(
          promo,
          lines.map((l) => ({
            slug: l.product.slug,
            quantity: l.quantity,
            lineTotalRub: l.lineTotalRub,
          })),
        )
      : { discountRub: 0, rewardRub: 0 }
    const promoRub = promoResult.discountRub
    // Надбавка за оплату через CloudPayments — от суммы к оплате без неё самой (B6),
    // добавки в эту сумму входят; порог бесплатной доставки и промокод выше её не учитывают.
    const baseTotalRub = subtotalRub - discountRub - promoRub + shippingRub + addonsRub
    const surchargeRub = cloudConfig
      ? paymentSurchargeRub(baseTotalRub, cloudConfig.surchargePercent)
      : 0
    const totalRub = baseTotalRub + surchargeRub
    // Кэшбек обещаем при оформлении, даже гостю: заказ привяжется к аккаунту позже.
    const cashbackPromisedCoins = promisedCashback(
      { subtotalRub, discountRub, promoDiscountRub: promoRub },
      await getSettings(),
    )
    // В заказ идёт расчёт СДЭК без лишних полей; у стран ЕАЭС расчёта нет (null).
    const carrierQuote = quote
      ? {
          tariffCode: quote.tariffCode,
          cdekPriceRub: quote.cdekPriceRub,
          periodMin: quote.periodMin,
          periodMax: quote.periodMax,
          source: quote.source,
        }
      : null

    // Личный кабинет (спека кабинета §6): заказ идёт в аккаунт вошедшего
    // покупателя или владельца ПОДТВЕРЖДЁННОГО email из заказа (session — выше).
    let customerId = session?.customer.id ?? null
    // placedSignedIn — только для живой сессии: заказ, привязанный ниже по
    // введённому email, мог достаться чужому аккаунту, если гость просто
    // угадал чужой подтверждённый адрес (без входа это не доказывает владение).
    const placedSignedIn = customerId !== null
    // Галочка «Создать личный кабинет» (04.12.2026): гостю, чьей почты ещё нет среди
    // аккаунтов, заводим аккаунт с неподтверждённой почтой и входим в него ниже.
    // Почта уже занята — не входим (это не доказывает владение), а говорим «войдите».
    let account: CheckoutAccountOutcome | undefined
    let createAccountFor: string | null = null
    if (!customerId && parsed.customer.email) {
      const email = normalizeEmail(parsed.customer.email)
      const owner = await lookupEmailOwner(email)
      customerId = owner.id && owner.verified ? owner.id : null
      if (parsed.createAccount) {
        if (owner.id) account = 'exists'
        else if (owner.columnReady) createAccountFor = email
      }
    }
    const provider = getPaymentProvider()

    let order: Order
    let roulette: RouletteCheckoutOutcome | undefined =
      prize?.kind === 'skip' ? prize.outcome : undefined
    try {
      order = await AppDataSource.transaction(async (em) => {
        // Приз: замок аккаунта — первым, до заказа и строк покупателя (слияние аккаунтов
        // берёт его так же первым); затем замок телефона и строка спина.
        if (prize?.kind === 'apply' && customerId) {
          await lockRouletteCustomer(em, customerId)
          roulette = await reserveRoulettePrize(em, prize.spinId, parsed.customer.phone)
        }
        const prizeProduct = prize?.kind === 'apply' && roulette === 'applied' ? prize : null
        const orderNumber = await nextOrderNumber(em)
        const created = await em.getRepository(Order).save(
          em.getRepository(Order).create({
            orderNumber,
            status: 'pending',
            customerId,
            placedSignedIn,
            customerName: parsed.customer.name,
            customerPhone: parsed.customer.phone,
            customerEmail: parsed.customer.email ?? '',
            customerTelegram: parsed.customer.telegram ?? null,
            deliveryAddress:
              delivery.method === 'cdek_manual_cis'
                ? {
                    address: `${delivery.city}, ${delivery.address}`,
                    comment: delivery.comment ?? null,
                    country: delivery.country,
                    city: delivery.city,
                    // Номер храним только там, где он нужен таможне (CIS_TAX_ID).
                    ...(CIS_TAX_ID[delivery.country] && delivery.taxId
                      ? { taxId: normalizeTaxId(delivery.taxId) }
                      : {}),
                    quote: null,
                    packages: prizeProduct ? packagesWithPrize : packages,
                  }
                : {
                    address: delivery.address,
                    comment: delivery.comment ?? null,
                    cityCode: delivery.cityCode ?? null,
                    deliveryPointCode:
                      delivery.method === 'cdek_pvz' ? delivery.deliveryPointCode : null,
                    postalCode:
                      delivery.method === 'cdek_courier' ? (delivery.postalCode ?? null) : null,
                    quote: carrierQuote,
                    packages: prizeProduct ? packagesWithPrize : packages,
                  },
            deliveryMethod: delivery.method,
            // В «Товары» заказа добавки входят: это сумма его строк до скидок.
            subtotalRub: subtotalRub + addonsRub,
            discountRub,
            promoCode: promo?.code ?? null,
            promoDiscountRub: promoRub,
            shippingRub,
            paymentSurchargeRub: surchargeRub,
            totalRub,
            cashbackPromisedCoins,
            giftMessage,
            paymentProvider: yandexMethod
              ? 'yandex_pay'
              : cloudMethod
                ? 'cloudpayments'
                : provider.name,
            idempotencyKey,
            attribution: (parsed.attribution as OrderAttribution | undefined) ?? null,
            clientIp: req.ip?.replace(/^::ffff:/, '').slice(0, 45) || null,
            clientUserAgent: (req.headers['user-agent'] ?? '').slice(0, 500) || null,
            statusHistory: [],
          }),
        )
        await savePartnerReward(em, created.id, promoResult.rewardRub)
        const itemRepo = em.getRepository(OrderItem)
        // items нужны провайдеру оплаты: из них собирается чек.
        created.items = await itemRepo.save(
          lines.map(({ product: p, quantity, unitPriceRub, lineTotalRub }) => {
            // Ждём поступления: дата в снимке — её видит менеджер в карточке заказа.
            const restockOn = preorder ? null : restockDate([p.slug])
            return itemRepo.create({
              orderId: created.id,
              productId: p.id,
              productSnapshot: {
                name: p.name,
                sku: p.sku,
                priceRub: p.priceRub,
                ...(restockOn ? { restockOn } : {}),
                ...(preorder ? { preorderShipOn: preorder.shipOn } : {}),
              },
              quantity,
              // Со скидкой: по ней СДЭК объявляет ценность, её видят бот и таблица.
              // Обычная цена остаётся в productSnapshot.priceRub.
              unitPriceRub,
              // Точная сумма строки: цена партии не делится на целые рубли за штуку.
              lineTotalRub,
            })
          }),
        )
        // Добавки: по одной штуке по обычной цене. isAddon в снимке — по нему чек Т-Кассы
        // и корзина Яндекса не распределяют на них промокод.
        for (const { product: a, unitPriceRub, lineTotalRub } of addonLines) {
          created.items.push(
            await itemRepo.save(
              itemRepo.create({
                orderId: created.id,
                productId: a.id,
                productSnapshot: { name: a.name, sku: a.sku, priceRub: a.priceRub, isAddon: true },
                quantity: 1,
                unitPriceRub,
                lineTotalRub,
              }),
            ),
          )
        }
        // Приз достался заказу — подарок на выбор не кладём: к заказу что-то одно.
        if (gift && !prizeProduct) {
          created.items.push(
            await itemRepo.save(
              itemRepo.create({
                orderId: created.id,
                productId: gift.id,
                productSnapshot: { name: gift.name, sku: gift.sku, priceRub: gift.priceRub },
                quantity: 1,
                unitPriceRub: 0,
                lineTotalRub: 0,
                isGift: true,
                giftSource: 'threshold',
              }),
            ),
          )
        }
        // Приз рулетки — вместо подарка, тоже за 0 ₽; чек 54-ФЗ бесплатные строки отбрасывает.
        if (prizeProduct) {
          const p = prizeProduct.product
          created.items.push(
            await itemRepo.save(
              itemRepo.create({
                orderId: created.id,
                productId: p.id,
                productSnapshot: {
                  name: p.name,
                  sku: p.sku,
                  priceRub: p.priceRub,
                  rouletteTier: prizeProduct.tier,
                  // По снимку СДЭК и карточка менеджера узнают приз без посылки.
                  ...(digitalPrize ? { digital: true as const } : {}),
                },
                quantity: 1,
                unitPriceRub: 0,
                lineTotalRub: 0,
                isGift: true,
                giftSource: 'roulette',
              }),
            ),
          )
          await markRoulettePrizeClaimed(em, prizeProduct.spinId, created.id)
        }
        if (createAccountFor) {
          const newId = await createUnverifiedCustomer(em, {
            email: createAccountFor,
            name: parsed.customer.name,
            // Профильный телефон — только российский +7 (см. заполнение профиля ниже).
            phone: /^\+7\d{10}$/.test(parsed.customer.phone) ? parsed.customer.phone : null,
          })
          if (newId) {
            // placedSignedIn: заказ оформлен в этом браузере, и аккаунт новый — его адрес
            // можно подставлять в следующий чекаут (lastDeliveryFor).
            await em
              .getRepository(Order)
              .update({ id: created.id }, { customerId: newId, placedSignedIn: true })
            created.customerId = newId
            created.placedSignedIn = true
            account = 'created'
          } else {
            // Тот же адрес только что занял параллельный вход или заказ.
            account = 'exists'
          }
        }
        await enqueueOrderEvent(em, created.id, 'created')
        if (session) {
          const c = session.customer
          const fill: Partial<Customer> = {}
          if (!c.name) fill.name = parsed.customer.name
          // Профильный телефон — только российский +7: ProfileCard прогоняет его через
          // formatPhoneInput, и номер покупателя из ЕАЭС (+375…) превратился бы в мусор.
          if (!c.phone && /^\+7\d{10}$/.test(parsed.customer.phone))
            fill.phone = parsed.customer.phone
          if (Object.keys(fill).length > 0)
            await em.getRepository(Customer).update({ id: c.id }, fill)
        }
        return created
      })
    } catch (err) {
      // Two concurrent requests with the same Idempotency-Key: the loser of
      // the unique-index race returns the winner's order.
      if (isUniqueViolation(err) && idempotencyKey) {
        const existing = await orderRepo.findOneBy({ idempotencyKey })
        if (existing) {
          res.status(200).json(await replayResponse(existing))
          return
        }
      }
      throw err
    }

    // Payment creation happens OUTSIDE the transaction: a slow or failing
    // provider must never roll back an already-taken order. createPayment
    // returning null (manual mode / Init failure) leaves the order pending
    // for manager follow-up.
    // Через Яндекс продаём именно Сплит: форма всегда открывается на нём (yandex_pay от старых
    // вкладок — тоже); карта в форме остаётся запасной, если Сплит не одобрили.
    const payment = yandexMethod
      ? await createYandexOrder(order, { preferSplit: true })
      : cloudMethod
        ? await createCloudPaymentsOrder(order)
        : await provider.createPayment(order)
    if (payment) {
      order.paymentIntentId = payment.externalId
      order.paymentUrl = payment.paymentUrl
      await orderRepo.update(order.id, {
        paymentIntentId: payment.externalId,
        paymentUrl: payment.paymentUrl,
      })
    }

    if (account === 'created' && order.customerId) {
      await startCustomerSession(req, res, order.customerId)
    }
    // Имя приза — из снимка строки приза этого заказа (её нет — приз не применён).
    const prizeName =
      order.items?.find((i) => i.giftSource === 'roulette')?.productSnapshot.name ?? null
    res.status(201).json(checkoutResponse(order, roulette, prizeName, account))
  } catch (err) {
    next(err)
  }
})
