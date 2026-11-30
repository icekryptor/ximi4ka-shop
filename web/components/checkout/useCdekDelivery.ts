'use client'

import { useEffect, useRef, useState } from 'react'
import type {
  CdekCity,
  CdekCityPoints,
  CdekPoint,
  DeliveryDestination,
  DeliveryMethod,
  DeliveryQuote,
  LastDelivery,
} from '@ximi4ka-shop/shared'
import { ApiError, getCdekPoints, quoteShipping } from '@/lib/api'
import { CITY_STORAGE_KEY, loadSavedCity, saveCity } from '@/lib/deliveryCity'
import {
  EMPTY_COURIER_ADDRESS,
  courierDestination,
  isPostalCode,
  pvzDestination,
  quoteDestination,
  type CourierAddress,
  type WidgetOffice,
} from '@/lib/shipping'

// Город доставки — общий с чипом срока на витрине (lib/deliveryCity).
export { CITY_STORAGE_KEY, loadSavedCity, saveCity }
// Пересчёт курьера по полному адресу ждёт, пока покупатель допечатает: на
// каждую букву в СДЭК не ходим.
export const COURIER_REQUOTE_DELAY_MS = 400

const METHODS: readonly DeliveryMethod[] = ['cdek_pvz', 'cdek_courier']
const EMPTY_POINTS: CdekPoint[] = []

export type LoadStatus = 'idle' | 'loading' | 'ready' | 'error'

export interface QuoteView {
  // unavailable — СДЭК ответил, что так не везёт (delivery_unavailable):
  // цены нет, оформить этим способом нельзя.
  status: LoadStatus | 'unavailable'
  quote: DeliveryQuote | null
  // Идёт пересчёт курьера по полному адресу: цена по городу уже не та, что
  // спишет сервер.
  refining: boolean
  // Текст сервера для unavailable.
  unavailableMessage?: string
}

// Ответ расчёта: цена, отказ СДЭК с текстом сервера или null — ошибка (сеть,
// сервер): её можно повторить.
type QuoteOutcome = DeliveryQuote | { unavailable: string } | null

function failedOutcome(err: unknown): QuoteOutcome {
  return err instanceof ApiError && err.code === 'delivery_unavailable'
    ? { unavailable: err.message }
    : null
}

function viewOf(outcome: QuoteOutcome): QuoteView {
  if (outcome === null) return { status: 'error', quote: null, refining: false }
  if ('unavailable' in outcome) {
    return {
      status: 'unavailable',
      quote: null,
      refining: false,
      unavailableMessage: outcome.unavailable,
    }
  }
  return { status: 'ready', quote: outcome, refining: false }
}

export interface CdekDeliveryModel {
  city: CdekCity | null
  method: DeliveryMethod
  pointsStatus: LoadStatus
  points: CdekPoint[]
  // Центр последнего загруженного города: пока грузится список нового (или
  // покупатель перепечатывает город), карта стоит на месте.
  cityLocation: [number, number] | null
  // Список пунктов уже загружался в этом визите — карта не пропадает, пока
  // покупатель меняет город.
  pointsSeen: boolean
  point: CdekPoint | null
  courier: CourierAddress
  quotes: Record<DeliveryMethod, QuoteView>
  // Расчёт выбранного способа — для сводки и кнопки «Оформить».
  quote: DeliveryQuote | null
  quoting: boolean
  // «Куда везём» для заказа; null — чего-то не хватает. Для курьера — ровно
  // тот destination, по которому посчитана цена.
  destination: DeliveryDestination | null
  mapNotice: string | null
  pointError: string | null
  setCity: (city: CdekCity | null) => void
  setMethod: (method: DeliveryMethod) => void
  setPoint: (point: CdekPoint) => void
  setCourier: (address: CourierAddress) => void
  chooseOnMap: (office: WidgetOffice) => void
  retryPoints: () => void
  retryQuotes: () => void
  rejectPoint: (message: string) => void
  // Доставка из прошлого заказа вошедшего покупателя (спека кабинета §6).
  applyLastDelivery: (last: LastDelivery) => void
}

// Ответ засчитывается только под своим ключом (город и попытка, для цен ещё и
// корзина, для курьера — полный адрес): поздний ответ по прошлому городу или
// адресу не перетрёт новый.
const pointsKeyOf = (cityCode: number, attempt: number) => `${cityCode}#${attempt}`
const quotesKeyOf = (cityCode: number, cartKey: string, attempt: number) =>
  `${cityCode}#${cartKey}#${attempt}`

interface PointsResult {
  key: string
  data: CdekCityPoints | null // null — СДЭК или сеть не ответили
}

interface QuotesResult {
  key: string
  byMethod: Partial<Record<DeliveryMethod, QuoteOutcome>>
}

interface CourierQuoteResult {
  key: string
  quote: QuoteOutcome
}

// Состояние блока «Доставка» чекаута (спека §5): город → способ → пункт или
// адрес курьера. Пункты и цены грузятся при выборе города; смена города
// сбрасывает пункт, но не адрес курьера (§5.1). Цена курьера по полному
// адресу пересчитывается, чтобы совпасть с тем, что спишет сервер.
export function useCdekDelivery(
  items: { productId: string; quantity: number }[],
): CdekDeliveryModel {
  const [city, setCityState] = useState<CdekCity | null>(loadSavedCity)
  const [method, setMethodState] = useState<DeliveryMethod>('cdek_pvz')
  const [point, setPointState] = useState<CdekPoint | null>(null)
  const [courier, setCourierState] = useState<CourierAddress>(EMPTY_COURIER_ADDRESS)
  const [mapNotice, setMapNotice] = useState<string | null>(null)
  const [pointError, setPointError] = useState<string | null>(null)
  const [pointsAttempt, setPointsAttempt] = useState(0)
  const [quotesAttempt, setQuotesAttempt] = useState(0)
  const [pointsResult, setPointsResult] = useState<PointsResult | null>(null)
  const [quotesResult, setQuotesResult] = useState<QuotesResult | null>(null)
  const [courierQuote, setCourierQuote] = useState<CourierQuoteResult | null>(null)
  const [pendingPointCode, setPendingPointCode] = useState<string | null>(null)
  // Покупатель уже что-то выбрал руками — applyLastDelivery(...) (доставка из
  // прошлого заказа, приходит асинхронно после входа) больше не имеет права
  // ничего менять, иначе она перетрёт выбор, сделанный, пока профиль грузился.
  const userTouchedRef = useRef(false)

  const cityCode = city?.code ?? null
  const cityName = city?.name ?? ''
  const cartKey = items.map((i) => `${i.productId}:${i.quantity}`).join(',')

  // Полный адрес курьера — тот же destination, что уйдёт в заказ. Индекс, если
  // введён, должен быть из 6 цифр: с недописанным индексом не пересчитываем.
  const postalCode = courier.postalCode.trim()
  const courierFull =
    city && courier.street.trim() !== '' && (postalCode === '' || isPostalCode(postalCode))
      ? courierDestination(city, courier)
      : null
  const courierKey =
    courierFull && cartKey !== ''
      ? `${JSON.stringify(courierFull)}#${cartKey}#${quotesAttempt}`
      : null

  // Свежие корзина, адрес, город и адрес курьера — для отложенных запросов и
  // для applyLastDelivery, которая не должна читать их из своего замыкания
  // (оно «застывает» на состоянии того рендера, где эффект чекаута один раз
  // подписался на неё).
  const latestRef = useRef({ items, courierFull, city, courier })
  useEffect(() => {
    latestRef.current = { items, courierFull, city, courier }
  })

  useEffect(() => {
    if (cityCode === null) return
    const key = pointsKeyOf(cityCode, pointsAttempt)
    const controller = new AbortController()
    getCdekPoints(cityCode, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setPointsResult({ key, data })
      })
      .catch(() => {
        if (!controller.signal.aborted) setPointsResult({ key, data: null })
      })
    return () => controller.abort()
  }, [cityCode, pointsAttempt])

  useEffect(() => {
    if (cityCode === null || cartKey === '') return
    const key = quotesKeyOf(cityCode, cartKey, quotesAttempt)
    const lines = latestRef.current.items.map((i) => ({
      productId: i.productId,
      quantity: i.quantity,
    }))
    let cancelled = false
    const record = (m: DeliveryMethod, quote: QuoteOutcome) => {
      if (cancelled) return
      setQuotesResult((prev) => ({
        key,
        byMethod: { ...(prev?.key === key ? prev.byMethod : {}), [m]: quote },
      }))
    }
    // Цена ПВЗ зависит только от города, поэтому оба способа считаем сразу
    // после выбора города (§5.1, п. 2). Считает по-прежнему только сервер.
    for (const m of METHODS) {
      quoteShipping({
        items: lines,
        destination: quoteDestination(m, { code: cityCode, name: cityName }),
      })
        .then((data) => record(m, data.quote))
        .catch((err: unknown) => record(m, failedOutcome(err)))
    }
    return () => {
      cancelled = true
    }
  }, [cityCode, cityName, cartKey, quotesAttempt])

  // Курьера сервер считает по полному адресу (postal_code и address в
  // to_location), и цена может отличаться от расчёта по городу. Показываем и
  // требуем для оформления ровно ту, что спишет сервер.
  useEffect(() => {
    if (courierKey === null) return
    const key = courierKey
    let cancelled = false
    const timer = setTimeout(() => {
      const { items: current, courierFull: destination } = latestRef.current
      if (!destination) return
      quoteShipping({
        items: current.map((i) => ({ productId: i.productId, quantity: i.quantity })),
        destination,
      })
        .then((data) => {
          if (!cancelled) setCourierQuote({ key, quote: data.quote })
        })
        .catch((err: unknown) => {
          if (!cancelled) setCourierQuote({ key, quote: failedOutcome(err) })
        })
    }, COURIER_REQUOTE_DELAY_MS)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [courierKey])

  const pointsKey = cityCode === null ? null : pointsKeyOf(cityCode, pointsAttempt)
  const pointsHit = pointsKey !== null && pointsResult?.key === pointsKey ? pointsResult : null
  const pointsStatus: LoadStatus =
    pointsKey === null ? 'idle' : !pointsHit ? 'loading' : pointsHit.data ? 'ready' : 'error'
  const points = pointsHit?.data?.points ?? EMPTY_POINTS
  // Последний ответ, даже по прошлому городу: карта не прыгает в Москву, пока
  // грузится новый список.
  const cityLocation = pointsResult?.data?.city.location ?? null
  const pointsSeen = pointsResult?.data != null

  // Пункт из прошлого заказа выбираем, когда загрузится список города; если
  // пункт закрылся — покупатель просто выберет другой.
  useEffect(() => {
    if (!pendingPointCode || pointsStatus !== 'ready') return
    const found = points.find((p) => p.code === pendingPointCode)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (found && !point) setPointState(found)
    setPendingPointCode(null)
  }, [pendingPointCode, pointsStatus, points, point])

  const quotesKey =
    cityCode === null || cartKey === '' ? null : quotesKeyOf(cityCode, cartKey, quotesAttempt)
  const quotesHit =
    quotesKey !== null && quotesResult?.key === quotesKey ? quotesResult.byMethod : null
  const cityQuoteView = (m: DeliveryMethod): QuoteView => {
    if (quotesKey === null) return { status: 'idle', quote: null, refining: false }
    const q = quotesHit?.[m]
    if (q === undefined) return { status: 'loading', quote: null, refining: false }
    return viewOf(q)
  }
  const courierView: QuoteView =
    courierKey === null
      ? cityQuoteView('cdek_courier')
      : courierQuote?.key !== courierKey
        ? { status: 'loading', quote: null, refining: true }
        : viewOf(courierQuote.quote)
  const quotes: Record<DeliveryMethod, QuoteView> = {
    cdek_pvz: cityQuoteView('cdek_pvz'),
    cdek_courier: courierView,
  }

  const destination: DeliveryDestination | null = !city
    ? null
    : method === 'cdek_pvz'
      ? point
        ? pvzDestination(city, point)
        : null
      : courierFull

  // Город/пункт меняются одинаково, вызывает ли их покупатель или
  // applyLastDelivery — разница только в том, что второе не должно считаться
  // «рукой покупателя» (см. userTouchedRef ниже), поэтому логика вынесена в
  // applyCityState и applyLastDelivery дёргает её напрямую.
  function applyCityState(next: CdekCity | null) {
    setCityState(next)
    // Смена города сбрасывает пункт; адрес курьера не трогает (§5.1).
    setPointState(null)
    setPointError(null)
    setMapNotice(null)
    saveCity(next)
  }

  function setCity(next: CdekCity | null) {
    userTouchedRef.current = true
    applyCityState(next)
  }

  function setMethod(next: DeliveryMethod) {
    userTouchedRef.current = true
    setMethodState(next)
  }

  function setPoint(next: CdekPoint) {
    userTouchedRef.current = true
    setPointState(next)
    setPointError(null)
    setMapNotice(null)
  }

  function setCourier(next: CourierAddress) {
    userTouchedRef.current = true
    setCourierState(next)
  }

  // Карта → список (§5.2): пункт с карты ставится, только если он есть в
  // списке города, иначе заказ ушёл бы с пунктом, которого сервер не знает.
  function chooseOnMap(office: WidgetOffice) {
    userTouchedRef.current = true
    if (!city) {
      setMapNotice('Сначала выберите город — пункт появится в списке')
      return
    }
    if (pointsStatus === 'loading') {
      setMapNotice('Список ещё загружается — попробуйте через секунду')
      return
    }
    const found = points.find((p) => p.code === office.code)
    if (found) {
      setPoint(found)
      return
    }
    setMapNotice(
      office.city_code !== city.code
        ? 'Этот пункт в другом городе — смените город'
        : 'Этот пункт нельзя выбрать — найдите другой в списке',
    )
  }

  // Сервер не нашёл пункт при оформлении (§4.3, §6): выбор сброшен, ошибка у
  // поля, список города грузится заново.
  function rejectPoint(message: string) {
    setPointState(null)
    setPointError(message)
    setPointsAttempt((n) => n + 1)
  }

  function applyLastDelivery(last: LastDelivery) {
    // Покупатель уже сам что-то выбрал (пока профиль грузился) — его выбор
    // важнее прошлого заказа, и applyLastDelivery ничего не трогает.
    if (userTouchedRef.current) return
    if (!last.cityCode) return
    // Читаем город/курьера из ref, а не из замыкания: applyLastDelivery
    // вызывается один раз из эффекта чекаута, и обычное city/courier тут —
    // застывшее значение того рендера, на котором эффект подписался.
    const current = latestRef.current
    if (!current.city && !last.cityName) return
    // Город из localStorage приоритетнее: покупатель мог выбрать новый.
    if (!current.city && last.cityName) {
      applyCityState({ code: last.cityCode, name: last.cityName, fullName: last.cityName })
    } else if (current.city && current.city.code !== last.cityCode) {
      return
    }
    setMethodState(last.method)
    if (last.method === 'cdek_pvz' && last.deliveryPointCode)
      setPendingPointCode(last.deliveryPointCode)
    if (
      last.method === 'cdek_courier' &&
      last.courierStreet &&
      current.courier.street.trim() === ''
    ) {
      setCourierState({
        street: last.courierStreet,
        apartment: '',
        postalCode: last.postalCode ?? '',
      })
    }
  }

  return {
    city,
    method,
    pointsStatus,
    points,
    cityLocation,
    pointsSeen,
    point,
    courier,
    quotes,
    quote: quotes[method].quote,
    quoting: quotes[method].status === 'loading',
    destination,
    mapNotice,
    pointError,
    setCity,
    setMethod,
    setPoint,
    setCourier,
    chooseOnMap,
    retryPoints: () => setPointsAttempt((n) => n + 1),
    retryQuotes: () => setQuotesAttempt((n) => n + 1),
    rejectPoint,
    applyLastDelivery,
  }
}
