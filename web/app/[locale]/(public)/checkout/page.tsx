'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type {
  CheckoutPaymentMethod,
  CheckoutRequest,
  PublicCloudPayments,
  PublicYandexPay,
} from '@ximi4ka-shop/shared'
import { paymentSurchargeRub } from '@ximi4ka-shop/shared/types/payment'
import { findPromo, promoAmounts, type Promo } from '@ximi4ka-shop/shared/types/promo'
import { getMeOrNull } from '@/lib/accountApi'
import { saveCheckoutAccountNotice } from '@/lib/checkoutAccountNotice'
import { loadAttribution, safeLocalStorage } from '@/lib/attribution'
import { refreshCartPrices, useCart } from '@/lib/cart'
import { wholesaleLineTotals } from '@/lib/wholesale'
import {
  giftRemainingRub,
  saveGiftChoice,
  saveGiftMode,
  useGiftChoice,
  useGiftMode,
} from '@/lib/gift'
import { CartSummaryWithCashback } from '@/components/cart/CartSummaryWithCashback'
import { ApiError, quoteShipping, submitCheckout, type ShippingQuoteResponse } from '@/lib/api'
import { formatRub } from '@/lib/stockLabel'
import { rateLimitWaitText } from '@/lib/rateLimitWait'
import { METRIKA_GOALS, reachGoal, rememberPendingPurchase } from '@/lib/metrika'
import { rememberRouletteOutcome } from '@/lib/rouletteOutcome'
import { CdekDelivery } from '@/components/checkout/CdekDelivery'
import { CisDelivery } from '@/components/checkout/CisDelivery'
import { PromoCodeField } from '@/components/checkout/PromoCodeField'
import { CheckoutEtaChip } from '@/components/delivery/CheckoutEtaChip'
import {
  activePreorder,
  formatDayMonth,
  type Preorder,
  restockDelayDays,
} from '@ximi4ka-shop/shared/types/restock'
import { PaymentMethodField } from '@/components/checkout/PaymentMethodField'
import { CisPaymentMethodField } from '@/components/checkout/CisPaymentMethodField'
import { loadPublicYandexPay, reloadPublicYandexPay } from '@/lib/yandexPay'
import { rememberOrderToken } from '@/lib/orderToken'
import {
  isCloudPaymentsPreviewRequested,
  loadCloudPaymentsAdminPreview,
  loadPublicCloudPayments,
  reloadPublicCloudPayments,
} from '@/lib/cloudPayments'
import { ERROR_CLASS, FIELD_CLASS, LABEL_CLASS } from '@/components/checkout/fieldStyles'
import { useCdekDelivery } from '@/components/checkout/useCdekDelivery'
import { useCisDelivery } from '@/components/checkout/useCisDelivery'
import {
  clearIdempotencyKey,
  formatPhoneInput,
  getOrCreateIdempotencyKey,
  internationalPhoneDigits,
  normalizeTelegramHandle,
  phoneDigits,
  redirectTo,
  validateCheckoutForm,
  validateCisCheckoutForm,
  type CheckoutFormErrors,
  type CheckoutFormFields,
} from '@/lib/checkout'

const INITIAL_FIELDS: CheckoutFormFields = {
  name: '',
  phone: '',
  email: '',
  telegram: '',
  comment: '',
}

// CloudPayments для блока ЕАЭС. На проде в режиме «Тест» публичное значение — null; с
// ?cp_test=1 в адресе спрашиваем админ-превью (cookie сессии админки): способ видит только
// вошедший администратор. preview — показать пометку о тестовом режиме.
interface CheckoutCloudPayments {
  value: PublicCloudPayments | null
  preview: boolean
}

async function resolveCloudPayments(
  publicValue: PublicCloudPayments | null,
): Promise<CheckoutCloudPayments> {
  if (publicValue !== null || !isCloudPaymentsPreviewRequested(window.location.search)) {
    return { value: publicValue, preview: false }
  }
  const value = await loadCloudPaymentsAdminPreview()
  return { value, preview: value !== null }
}

export default function CheckoutPage() {
  const router = useRouter()
  const { items, totals, itemCount, clear } = useCart()
  const [giftChoice] = useGiftChoice()
  // Подарок открыт от порога; сервер перепроверяет, здесь — чтобы не слать и не
  // показывать выбор, оставшийся от большей корзины.
  const gift = giftChoice && giftRemainingRub(totals.totalRub) === 0 ? giftChoice : null
  // Приз рулетки или реактив — к заказу что-то одно. Корзина сама сбрасывает реактив, когда
  // выбран приз; режим уходит вместе с реактивом, сервер по нему решает, кому уступить.
  const [giftMode] = useGiftMode()
  const [hydrated, setHydrated] = useState(false)
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setHydrated(true), [])

  // Цель «начало оформления»: раз за заход на страницу, когда в корзине есть
  // товары (пустой чекаут оформлением не считается).
  const checkoutReported = useRef(false)
  useEffect(() => {
    if (!hydrated || items.length === 0 || checkoutReported.current) return
    checkoutReported.current = true
    reachGoal(METRIKA_GOALS.beginCheckout, { items_count: itemCount, cart_total: totals.totalRub })
  }, [hydrated, items.length, itemCount, totals.totalRub])

  const [promo, setPromo] = useState<Promo | null>(null)
  const [promoError, setPromoError] = useState<string | null>(null)
  const [fields, setFields] = useState<CheckoutFormFields>(INITIAL_FIELDS)
  const [errors, setErrors] = useState<CheckoutFormErrors>({})
  const [serverError, setServerError] = useState<string | null>(null)
  // Предзаказ: оплата сейчас, отправка позже — покупатель подтверждает дату.
  // Часы устройства могут врать: если сервер ответил, что предзаказ идёт, верим ему.
  const [serverPreorder, setServerPreorder] = useState<Preorder | null>(null)
  const preorder = serverPreorder ?? activePreorder()
  const [preorderAccepted, setPreorderAccepted] = useState(false)
  const [preorderError, setPreorderError] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  // Яндекс Пэй из публичных настроек: null — недоступен, блока выбора нет и чекаут как
  // раньше. По умолчанию — Т-Банк.
  const [yandexPay, setYandexPay] = useState<PublicYandexPay | null>(null)
  const [paymentMethod, setPaymentMethod] = useState<CheckoutPaymentMethod>('tbank')
  useEffect(() => {
    let cancelled = false
    void loadPublicYandexPay().then((value) => {
      if (!cancelled) setYandexPay(value)
    })
    return () => {
      cancelled = true
    }
  }, [])
  // CloudPayments для блока ЕАЭС: null — недоступен, выбора нет, оплата через Т-Банк.
  // preview — тестовый режим, видимый только админу (?cp_test=1).
  const [cloudState, setCloudState] = useState<CheckoutCloudPayments>({
    value: null,
    preview: false,
  })
  const cloudPayments = cloudState.value
  const cloudPaymentsPreview = cloudState.preview
  useEffect(() => {
    let cancelled = false
    void loadPublicCloudPayments()
      .then(resolveCloudPayments)
      .then((resolved) => {
        if (!cancelled) setCloudState(resolved)
      })
    return () => {
      cancelled = true
    }
  }, [])
  // Ловушка для ботов: людям поле не видно, формы-спамеры заполняют всё подряд.
  const [trap, setTrap] = useState('')
  // Заказ создан, браузер уходит на шлюз или на страницу заказа. Корзина к этому
  // моменту уже очищена, и без отдельного состояния на секунду-две мелькало бы
  // «Корзина пуста». payment — идём на оплату, order — открываем страницу заказа.
  const [placed, setPlaced] = useState<'payment' | 'order' | null>(null)
  // Кнопка «Назад» со шлюза возвращает страницу из bfcache вместе с её
  // состоянием: сбрасываем «переходим», корзина при этом честно пуста.
  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return
      setPlaced(null)
      // Ключ идемпотентности уже сброшен: новая отправка создаст новый заказ.
      setSubmitting(false)
    }
    window.addEventListener('pageshow', onPageShow)
    return () => window.removeEventListener('pageshow', onPageShow)
  }, [])

  // Город, способ, пункт или адрес курьера и цены — в блоке доставки (спека §5).
  const delivery = useCdekDelivery(items)
  // Куда везём: Россия (виджет и пикеры СДЭК) или Беларусь, Казахстан, Армения,
  // Киргизия (город из списка, адрес пункта вручную; отправку оформляет оператор).
  const [region, setRegion] = useState<'ru' | 'cis'>('ru')
  const cis = useCisDelivery()
  const isCis = region === 'cis'
  // Россия — Т-Банк или Сплит; ЕАЭС — Т-Банк или CloudPayments. Нет выбора — Т-Банк.
  const showPaymentChoice = yandexPay !== null && !isCis
  const showCisPaymentChoice = cloudPayments !== null && isCis
  const selectedMethod: CheckoutPaymentMethod =
    showPaymentChoice || showCisPaymentChoice ? paymentMethod : 'tbank'

  // Вошедшему покупателю — контакты и доставка из профиля; гостю — подсказка
  // войти. undefined — ещё не знаем (подсказку не мигаем).
  const [signedIn, setSignedIn] = useState<boolean | undefined>(undefined)
  // Галочка «Создать личный кабинет» — только гостю; аккаунт заводится по почте.
  const [createAccount, setCreateAccount] = useState(true)
  const applyLastDelivery = delivery.applyLastDelivery
  useEffect(() => {
    if (!hydrated) return
    let cancelled = false
    getMeOrNull().then((me) => {
      if (cancelled) return
      setSignedIn(me !== null)
      if (!me) return
      setFields((prev) => ({
        ...prev,
        name: prev.name || me.name || '',
        // Маска телефона — российская: чужой номер из профиля не подставляем,
        // иначе formatPhoneInput исказит его до неверного +7.
        phone:
          prev.phone ||
          (me.phone && /^\+7\d{10}$/.test(me.phone) ? formatPhoneInput(me.phone) : ''),
        email: prev.email || me.email || '',
        telegram: prev.telegram || (me.telegramUsername ? `@${me.telegramUsername}` : ''),
      }))
      if (me.lastDelivery) applyLastDelivery(me.lastDelivery)
    })
    return () => {
      cancelled = true
    }
    // Один раз после гидратации; applyLastDelivery меняется каждый рендер.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated])

  // Места отправления и тарифы — для карты СДЭК: по ним она считает цены на
  // пунктах. Не загрузились — карты нет, а список и курьер работают (§5.2).
  const [shipping, setShipping] = useState<ShippingQuoteResponse | null>(null)

  const cartKey = items.map((i) => `${i.productId}:${i.quantity}`).join(',')
  useEffect(() => {
    if (!hydrated || cartKey === '') return
    let cancelled = false
    quoteShipping({ items: items.map((i) => ({ productId: i.productId, quantity: i.quantity })) })
      .then((data) => {
        if (!cancelled) setShipping(data)
      })
      .catch(() => {
        // Без мест карта не покажется; цены способов считает блок доставки.
      })
    return () => {
      cancelled = true
    }
    // items меняются вместе с cartKey
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, cartKey])

  const quote = delivery.quote
  const cisShippingRub = isCis ? cis.shippingRub(totals.totalRub) : null
  const hasShippingPrice = isCis ? cisShippingRub !== null : quote !== null
  const shippingRub = isCis ? (cisShippingRub ?? 0) : (quote?.customerPriceRub ?? 0)
  // Промо — с сумм строк после оптовых скидок, тем же расчётом, что на сервере.
  // Доставка (и порог бесплатной) выше считаются от суммы до промокода.
  const lineTotals = wholesaleLineTotals(items)
  const promoRub = promo
    ? promoAmounts(
        promo,
        items.map((i) => ({
          slug: i.slug,
          quantity: i.quantity,
          lineTotalRub: lineTotals.get(i.slug) ?? i.priceRub * i.quantity,
        })),
      ).discountRub
    : 0
  // Надбавку считает сервер; здесь та же функция только для показа до оформления.
  const surchargePercent = cloudPayments?.surchargePercent ?? 0
  const surchargeRub =
    selectedMethod === 'cloudpayments'
      ? paymentSurchargeRub(totals.totalRub - promoRub + shippingRub, surchargePercent)
      : 0
  const totalRub = totals.totalRub - promoRub + shippingRub + surchargeRub

  // Маска и проверка телефона у регионов разные: введённый номер при смене
  // региона не переносим (иначе чужой номер молча превратится в +7…), а
  // сообщения прежнего региона сбрасываем.
  function changeRegion(next: 'ru' | 'cis') {
    if (next === region) return
    setRegion(next)
    // Способы у регионов разные: Сплит не едет в ЕАЭС, CloudPayments — в Россию.
    setPaymentMethod('tbank')
    setField('phone', '')
    setErrors((prev) => ({ ...prev, phone: undefined, email: undefined }))
    setServerError(null)
  }

  function applyPromo(code: string) {
    const found = findPromo(code)
    setPromo(found)
    setPromoError(found ? null : 'Промокод не найден')
  }

  function setField<K extends keyof CheckoutFormFields>(key: K, value: CheckoutFormFields[K]) {
    setFields((prev) => ({ ...prev, [key]: value }))
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (submitting) return

    const validation = isCis
      ? validateCisCheckoutForm(fields, {
          country: cis.country,
          city: cis.city,
          address: cis.address,
          taxId: cis.taxId,
        })
      : validateCheckoutForm(fields, {
          city: delivery.city,
          method: delivery.method,
          point: delivery.point,
          courier: delivery.courier,
          quoteStatus: delivery.quotes[delivery.method].status,
        })
    setErrors(validation)
    const needsPreorderConsent = preorder !== null && !preorderAccepted
    setPreorderError(needsPreorderConsent)
    const destination = isCis ? cis.destination : delivery.destination
    if (Object.keys(validation).length > 0 || !destination || needsPreorderConsent) return

    const email = fields.email.trim()
    const telegram = normalizeTelegramHandle(fields.telegram)
    const comment = fields.comment.trim()
    const attribution = loadAttribution(safeLocalStorage(), new Date())
    const payload: CheckoutRequest = {
      items: items.map((i) => ({ productId: i.productId, quantity: i.quantity })),
      goodsTotalRub: totals.totalRub,
      ...(preorder ? { preorderAccepted: true } : {}),
      ...(gift ? { giftProductId: gift.productId, giftChoice: giftMode } : {}),
      ...(promo ? { promoCode: promo.code } : {}),
      ...(showPaymentChoice || showCisPaymentChoice ? { paymentMethod: selectedMethod } : {}),
      customer: {
        name: fields.name.trim(),
        phone: `+${isCis ? internationalPhoneDigits(fields.phone) : phoneDigits(fields.phone)}`,
        ...(email !== '' ? { email } : {}),
        ...(telegram ? { telegram } : {}),
      },
      delivery: {
        ...destination,
        ...(comment !== '' ? { comment } : {}),
      },
      ...(trap !== '' ? { hp_check: trap } : {}),
      ...(attribution ? { attribution } : {}),
      ...(signedIn === false && createAccount && email !== '' ? { createAccount: true } : {}),
    }

    setSubmitting(true)
    setServerError(null)
    try {
      // The key survives failed attempts (sessionStorage): a retry re-sends
      // the same one, so the server never creates a duplicate order.
      const result = await submitCheckout(payload, getOrCreateIdempotencyKey())
      clearIdempotencyKey()
      saveCheckoutAccountNotice(result.account)
      // Исход приза рулетки — для строки на странице заказа (имя приза — из ответа сервера).
      rememberRouletteOutcome(result.orderNumber, result.roulette, result.rouletteName ?? null)
      // Состав заказа — для события purchase на странице заказа (корзина
      // сейчас очистится); персональных данных в снимке нет.
      rememberPendingPurchase(
        result.orderNumber,
        items.map((i) => ({
          id: i.productId,
          name: i.name,
          price: i.priceRub,
          quantity: i.quantity,
        })),
      )
      // Секрет заказа — в этот браузер: старые платёжные ссылки возвращают на /success без
      // него, а форма «Отследить заказ» спрашивает только номер (lib/orderToken.ts).
      rememberOrderToken(result.orderNumber, result.publicToken)
      setPlaced(result.paymentUrl ? 'payment' : 'order')
      clear()
      saveGiftChoice(null)
      saveGiftMode(null)
      if (result.paymentUrl) {
        redirectTo(result.paymentUrl)
      } else {
        // Секрет заказа — во фрагменте (#t=): по нему страница покажет трек
        // СДЭК, а счётчики аналитики фрагмент не записывают.
        router.push(
          `/order/${result.orderNumber}?new=1#t=${encodeURIComponent(result.publicToken)}`,
        )
      }
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === 'bot_suspected') {
          // Скорее всего автозаполнение тронуло скрытое поле: чистим его, иначе
          // повтор снова упрётся в отказ. Текст сервера уже начинается с «Не удалось…».
          setTrap('')
          setServerError(`${err.message}.`)
        } else if (err.code === 'rate_limited') {
          // Лимит считается по IP: за одним адресом мобильного оператора бывает много
          // покупателей, поэтому подсказываем сменить сеть, а не только ждать.
          const wait = rateLimitWaitText(err.details)
          setServerError(
            `Слишком много попыток оформить заказ с вашего интернет-адреса. Попробуйте ${
              wait ?? 'позже'
            } или переключитесь на другую сеть (например, с мобильного интернета на Wi‑Fi).`,
          )
        } else if (err.code === 'promo_invalid') {
          // Сервер не знает код (список разошёлся с витриной): снимаем скидку,
          // чтобы покупатель увидел настоящую сумму до повторной отправки.
          setPromo(null)
          setPromoError(`${err.message}. Скидка снята, проверьте сумму и оформите заказ ещё раз.`)
        } else if (err.code === 'payment_method_unavailable') {
          // Яндекс или CloudPayments выключили, пока покупатель заполнял форму:
          // объясняем, переключаем на Т-Банк и перечитываем настройки мимо HTTP-кеша —
          // выключенный способ пропадёт из выбора сам.
          setServerError(`${err.message}. Выберите другой способ оплаты и оформите заказ ещё раз.`)
          setPaymentMethod('tbank')
          void reloadPublicYandexPay().then(setYandexPay)
          void reloadPublicCloudPayments().then(resolveCloudPayments).then(setCloudState)
        } else if (err.code === 'delivery_point_unknown') {
          // Пункт закрылся, пока покупатель оформлял (§4.3): ошибка у поля
          // «Пункт получения», выбор сброшен, список города грузится заново.
          delivery.rejectPoint(err.message)
        } else if (
          err.code === 'delivery_city_unavailable' ||
          err.code === 'delivery_unavailable' ||
          err.code === 'email_required'
        ) {
          // Цена в форме устарела: пересчёт покажет «недоступно» и не даст
          // оформить заказ повторно с той же доставкой.
          if (err.code === 'delivery_unavailable') delivery.retryQuotes()
          // Список городов, правило про email или ответ СДЭК (тариф стал
          // недоступен после расчёта) разошлись с сервером: показываем его текст.
          setServerError(`${err.message}.`)
        } else if (err.code === 'price_changed') {
          // Скидка закончилась или цена выросла: показываем новую сумму до повтора.
          setServerError(`${err.message}.`)
          void refreshCartPrices()
          delivery.retryQuotes()
        } else if (err.code === 'preorder_not_accepted') {
          setServerPreorder(err.details as Preorder)
          setPreorderAccepted(false)
          setServerError(`${err.message}.`)
        } else if (err.status === 409) {
          // Наличие/доступность товаров изменились между корзиной и сабмитом.
          setServerError(`${err.message}. Обновите корзину и попробуйте ещё раз.`)
        } else {
          setServerError(`Не удалось оформить заказ: ${err.message}`)
        }
      } else {
        setServerError(
          'Не удалось связаться с сервером. Проверьте подключение и попробуйте ещё раз.',
        )
      }
      setSubmitting(false)
    }
  }

  return (
    <section className="px-6 py-16 min-h-[80vh]">
      <div className="max-w-[var(--max-lj-narrow)] mx-auto">
        <h1 className="font-lj-display text-[clamp(2.5rem,5vw,4rem)] leading-[0.95] tracking-[-0.045em] mb-12 text-[var(--color-lj-ink)] font-bold">
          Оформление заказа
        </h1>

        {!hydrated ? (
          <div className="min-h-[40vh]" />
        ) : placed ? (
          <p role="status" className="text-xl text-[var(--color-lj-ink)] opacity-70">
            {placed === 'payment'
              ? 'Заказ оформлен. Переходим к оплате…'
              : 'Заказ оформлен. Открываем страницу заказа…'}
          </p>
        ) : items.length === 0 ? (
          <div className="flex flex-col items-start gap-6">
            <p className="text-xl text-[var(--color-lj-ink)] opacity-70">Корзина пуста</p>
            <Link
              href="/categories"
              className="inline-flex items-center gap-3 px-7 py-4 font-lj-mono text-[0.8125rem] font-medium uppercase tracking-[0.08em] rounded-full lj-cta-bright x-btn"
            >
              Открыть каталог →
            </Link>
          </div>
        ) : (
          <>
            {/* Ловушка для ботов: вынесена за экран и не берёт фокус. Стоит ВНЕ формы: браузеры
                заполняют поля той формы, где курсор, и YaBrowser принимал её за поле имени (первый
                клик получал bot_suspected); своя пустая форма отделяет её и от поиска в шапке. Менеджеры паролей autocomplete="off" игнорируют,
                поэтому у поля нейтральное имя и data-атрибуты 1Password, LastPass, Bitwarden, Dashlane. */}
            <form
              aria-hidden="true"
              onSubmit={(e) => e.preventDefault()}
              className="absolute -left-[9999px] h-px w-px overflow-hidden"
            >
              <input
                type="text"
                name="hp_check"
                tabIndex={-1}
                autoComplete="off"
                data-1p-ignore
                data-lpignore="true"
                data-bwignore
                data-form-type="other"
                value={trap}
                onChange={(e) => setTrap(e.target.value)}
              />
            </form>
            <form
              onSubmit={handleSubmit}
              noValidate
              className="grid grid-cols-1 lg:grid-cols-[1.2fr_1fr] gap-12 items-start"
            >
              {/* ---- Левая колонка: данные покупателя и доставка ---- */}
              <div className="flex flex-col gap-8">
                {signedIn === false && (
                  <p className="text-sm opacity-70">
                    <Link href="/account/login?next=/checkout" className="underline">
                      Войдите
                    </Link>
                    , чтобы заказ сохранился в личном кабинете.
                  </p>
                )}

                <div className="flex flex-col gap-2">
                  <label htmlFor="checkout-name" className={LABEL_CLASS}>
                    Имя *
                  </label>
                  <input
                    id="checkout-name"
                    type="text"
                    autoComplete="name"
                    value={fields.name}
                    onChange={(e) => setField('name', e.target.value)}
                    aria-invalid={errors.name ? true : undefined}
                    className={FIELD_CLASS}
                  />
                  {errors.name && <p className={ERROR_CLASS}>{errors.name}</p>}
                </div>

                <div className="flex flex-col gap-2">
                  <label htmlFor="checkout-phone" className={LABEL_CLASS}>
                    Телефон *
                  </label>
                  <input
                    id="checkout-phone"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    placeholder={isCis ? '+375 29 123-45-67' : '+7 (___) ___-__-__'}
                    value={fields.phone}
                    onChange={(e) =>
                      setField(
                        'phone',
                        isCis
                          ? e.target.value.replace(/[^\d+()\-\s]/g, '')
                          : formatPhoneInput(e.target.value),
                      )
                    }
                    aria-invalid={errors.phone ? true : undefined}
                    className={FIELD_CLASS}
                  />
                  {errors.phone && <p className={ERROR_CLASS}>{errors.phone}</p>}
                </div>

                <div className="flex flex-col gap-2">
                  <label htmlFor="checkout-email" className={LABEL_CLASS}>
                    Email{isCis ? ' *' : ''}
                  </label>
                  <input
                    id="checkout-email"
                    type="email"
                    autoComplete="email"
                    value={fields.email}
                    onChange={(e) => setField('email', e.target.value)}
                    aria-invalid={errors.email ? true : undefined}
                    className={FIELD_CLASS}
                  />
                  {errors.email && <p className={ERROR_CLASS}>{errors.email}</p>}
                  {signedIn === false && (
                    <label className="flex items-start gap-3 text-sm text-[var(--color-lj-ink)] cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={createAccount}
                        onChange={(e) => setCreateAccount(e.target.checked)}
                        className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-lj-brand)]"
                      />
                      <span>
                        Создать личный кабинет — заказ и его статус будут в нём
                        {createAccount && fields.email.trim() === '' && (
                          <span className="block opacity-60">
                            Укажите почту — кабинет заведём на неё
                          </span>
                        )}
                      </span>
                    </label>
                  )}
                </div>

                <div className="flex flex-col gap-2">
                  <label htmlFor="checkout-telegram" className={LABEL_CLASS}>
                    Telegram
                  </label>
                  <input
                    id="checkout-telegram"
                    type="text"
                    autoComplete="off"
                    placeholder="@username — если удобнее написать туда"
                    value={fields.telegram}
                    onChange={(e) => setField('telegram', e.target.value)}
                    aria-invalid={errors.telegram ? true : undefined}
                    className={FIELD_CLASS}
                  />
                  {errors.telegram && <p className={ERROR_CLASS}>{errors.telegram}</p>}
                </div>

                <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
                  <legend className={`${LABEL_CLASS} mb-2`}>Куда доставить</legend>
                  {(
                    [
                      ['ru', 'Россия'],
                      ['cis', 'Беларусь, Казахстан, Армения, Киргизия'],
                    ] as const
                  ).map(([value, label]) => (
                    <label
                      key={value}
                      className="flex cursor-pointer items-center gap-3 font-lj-body text-base text-[var(--color-lj-ink)]"
                    >
                      <input
                        type="radio"
                        name="checkout-region"
                        value={value}
                        checked={region === value}
                        onChange={() => changeRegion(value)}
                        className="accent-[var(--color-lj-ink)]"
                      />
                      {label}
                    </label>
                  ))}
                </fieldset>

                {isCis ? (
                  <CisDelivery delivery={cis} errors={errors} foreignCards={showCisPaymentChoice} />
                ) : (
                  <CdekDelivery delivery={delivery} shipping={shipping} errors={errors} />
                )}

                <div className="flex flex-col gap-2">
                  <label htmlFor="checkout-comment" className={LABEL_CLASS}>
                    Комментарий к заказу
                  </label>
                  <textarea
                    id="checkout-comment"
                    rows={3}
                    value={fields.comment}
                    onChange={(e) => setField('comment', e.target.value)}
                    className={`${FIELD_CLASS} resize-y`}
                  />
                </div>
              </div>

              {/* ---- Правая колонка: сводка заказа ---- */}
              <aside className="border border-[var(--color-lj-rule)] p-6 flex flex-col gap-5 lg:sticky lg:top-24 lg:max-h-[calc(100dvh-7rem)] lg:overflow-y-auto">
                <h2 className="font-lj-mono text-[length:var(--text-lj-mono-sm)] uppercase tracking-[0.08em] opacity-70 m-0 font-semibold">
                  Ваш заказ
                </h2>

                <ul className="list-none p-0 m-0 flex flex-col">
                  {items.map((item) => (
                    <li
                      key={item.productId}
                      className="flex items-baseline justify-between gap-4 py-3 border-b border-[var(--color-lj-rule)]"
                    >
                      <span className="font-lj-body text-base text-[var(--color-lj-ink)] min-w-0 truncate">
                        {item.name}
                        <span className="font-lj-mono text-[length:var(--text-lj-mono-xs)] opacity-60">
                          {' '}
                          × {item.quantity}
                        </span>
                      </span>
                      <span className="font-lj-display text-base tracking-[-0.02em] text-[var(--color-lj-ink)] whitespace-nowrap font-semibold">
                        {formatRub(item.priceRub * item.quantity)}
                      </span>
                    </li>
                  ))}
                  {gift && (
                    <li
                      data-testid="summary-gift"
                      className="flex items-baseline justify-between gap-4 py-3 border-b border-[var(--color-lj-rule)]"
                    >
                      <span className="font-lj-body text-base text-[var(--color-lj-ink)] min-w-0 truncate">
                        {gift.name}
                        <span className="font-lj-mono text-[length:var(--text-lj-mono-xs)] opacity-60">
                          {' '}
                          × 1
                        </span>
                      </span>
                      <span className="font-lj-mono text-[length:var(--text-lj-mono-xs)] uppercase tracking-[0.06em] text-[var(--color-lj-brand-deep)] font-[700] whitespace-nowrap">
                        🎁 подарок
                      </span>
                    </li>
                  )}
                </ul>

                <PromoCodeField
                  applied={promo}
                  noEffect={promo !== null && promoRub === 0}
                  error={promoError}
                  onApply={applyPromo}
                  onRemove={() => {
                    setPromo(null)
                    setPromoError(null)
                  }}
                />

                <div className="flex flex-col gap-2">
                  <CartSummaryWithCashback
                    totals={totals}
                    itemCount={itemCount}
                    cashbackBaseRub={totals.totalRub - promoRub}
                    signedIn={signedIn ?? null}
                  >
                    {promo && promoRub > 0 && (
                      <div
                        data-testid="summary-promo"
                        className="flex justify-between gap-4 font-lj-mono text-[length:var(--text-lj-mono-sm)] uppercase tracking-[0.06em] text-[var(--color-lj-brand-deep)]"
                      >
                        <span>Промокод {promo.code}</span>
                        <span className="whitespace-nowrap">−{formatRub(promoRub)}</span>
                      </div>
                    )}
                  </CartSummaryWithCashback>
                  <div className="flex justify-between font-lj-mono text-[length:var(--text-lj-mono-sm)] uppercase tracking-[0.06em] opacity-70">
                    <span>Доставка</span>
                    <span data-testid="summary-shipping">
                      {hasShippingPrice
                        ? shippingRub === 0
                          ? 'Бесплатно'
                          : formatRub(shippingRub)
                        : '—'}
                    </span>
                  </div>
                  {surchargeRub > 0 && (
                    <div className="flex justify-between font-lj-mono text-[length:var(--text-lj-mono-sm)] uppercase tracking-[0.06em] opacity-70">
                      <span>Надбавка за оплату картой ({surchargePercent}%)</span>
                      <span data-testid="summary-payment-surcharge" className="whitespace-nowrap">
                        {formatRub(surchargeRub)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between border-t border-[var(--color-lj-rule)] pt-4 font-lj-display text-2xl tracking-[-0.04em] text-[var(--color-lj-ink)] font-semibold">
                    <span>Итого</span>
                    <span data-testid="summary-total">{formatRub(totalRub)}</span>
                  </div>
                  {/* Срок — рядом с итогом, как в корзине. В ЕАЭС отправку оформляет
                      оператор: срока СДЭК там нет. */}
                  {!isCis && (
                    <CheckoutEtaChip
                      period={quote}
                      delayDays={restockDelayDays(items.map((i) => i.slug))}
                    />
                  )}
                </div>

                {/* Способ оплаты — прямо над кнопкой: внизу левой колонки его было не найти. */}
                {showPaymentChoice && (
                  <div className="border-t border-[var(--color-lj-rule)] pt-5">
                    <PaymentMethodField
                      value={selectedMethod}
                      onChange={setPaymentMethod}
                      merchantId={yandexPay?.merchantId ?? null}
                      totalRub={totalRub}
                    />
                  </div>
                )}
                {showCisPaymentChoice && (
                  <div className="border-t border-[var(--color-lj-rule)] pt-5">
                    {cloudPaymentsPreview && (
                      <p className="font-lj-mono text-[length:var(--text-lj-mono-xs)] uppercase tracking-[0.06em] text-[var(--color-lj-brand-deep)] m-0 mb-3">
                        Тестовый режим CloudPayments — видно только администратору
                      </p>
                    )}
                    <CisPaymentMethodField
                      value={selectedMethod}
                      onChange={setPaymentMethod}
                      surchargePercent={surchargePercent}
                    />
                  </div>
                )}

                {serverError && (
                  <p role="alert" className={ERROR_CLASS}>
                    {serverError}
                  </p>
                )}

                {preorder && (
                  <div className="flex flex-col gap-2">
                    <label className="flex cursor-pointer items-start gap-3 rounded-[12px] bg-[color-mix(in_oklch,var(--color-lj-brand)_12%,transparent)] px-4 py-3 font-lj-body text-[0.9375rem] leading-[1.4] text-[var(--color-lj-ink)]">
                      <input
                        type="checkbox"
                        checked={preorderAccepted}
                        aria-invalid={preorderError}
                        aria-describedby={preorderError ? 'preorder-error' : undefined}
                        onChange={(e) => {
                          setPreorderAccepted(e.target.checked)
                          setPreorderError(false)
                        }}
                        className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-lj-brand)]"
                      />
                      <span>
                        Это предзаказ со скидкой {preorder.percent}%. Понимаю, что заказ отправят{' '}
                        <strong className="font-semibold whitespace-nowrap">
                          {formatDayMonth(preorder.shipOn)}
                        </strong>
                      </span>
                    </label>
                    {preorderError && (
                      <p id="preorder-error" role="alert" className={ERROR_CLASS}>
                        Подтвердите дату отправки
                      </p>
                    )}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting || (!isCis && delivery.quoting)}
                  className="inline-flex items-center justify-center gap-3 px-8 py-4 font-lj-mono text-[0.8125rem] font-medium uppercase tracking-[0.08em] rounded-full lj-cta-bright x-btn disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {submitting
                    ? 'Оформляем…'
                    : preorder
                      ? 'Оформить предзаказ →'
                      : 'Оформить заказ →'}
                </button>

                <p className="font-lj-mono text-[length:var(--text-lj-mono-xs)] uppercase tracking-[0.06em] opacity-50 m-0">
                  Нажимая кнопку, вы соглашаетесь с условиями обработки персональных данных
                </p>
              </aside>
            </form>
          </>
        )}
      </div>
    </section>
  )
}
