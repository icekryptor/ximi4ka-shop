import type { DeliveryMethod, DeliveryQuote } from '@ximi4ka-shop/shared'
import { HANDOVER_DAYS, moscowDate } from '@ximi4ka-shop/shared/types/deliveryDates'
import { restockDelayDays } from '@ximi4ka-shop/shared/types/restock'
import type { CdekClient } from '../cdek/client.js'
import { suggestCities } from '../cdek/locations.js'
import { packCart } from '../shipping/pack.js'
import {
  deliveryConfigFromEnv,
  quoteDelivery,
  tariffFor,
  type DeliveryConfig,
} from '../shipping/quote.js'
import { SHIPPING_RULES } from '../shipping/rates.js'
import { lookupPickupPoint } from './pickupPoints.js'
import { ycpGoodsTotal, ycpPackLines, type YcpLine } from './pricing.js'

// Сутки на сборку и дата по Москве — общие с чипом доставки на витрине.
export { HANDOVER_DAYS, moscowDate }

type Cdek = Pick<CdekClient, 'get' | 'post'>

export class DeadlineError extends Error {
  constructor() {
    super('СДЭК не ответил вовремя')
    this.name = 'DeadlineError'
  }
}

interface Deadline {
  at: number
  // Срок вышел: по часам или потому, что уже сработал таймер одного из вызовов
  // (таймер может прийти на миллисекунду раньше, чем Date.now() дойдёт до срока).
  fired: boolean
}

const isExpired = (d: Deadline) => d.fired || d.at - Date.now() <= 0

function race<T>(promise: Promise<T>, deadline: Deadline): Promise<T> {
  // Запрос уже ушёл: если он упадёт после срока, отказ не должен остаться
  // необработанным — иначе Node завершит процесс API.
  promise.catch(() => undefined)
  const left = deadline.at - Date.now()
  if (isExpired(deadline)) return Promise.reject(new DeadlineError())
  let timer: NodeJS.Timeout | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      deadline.fired = true
      reject(new DeadlineError())
    }, left)
  })
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

// Общий срок на все вызовы СДЭК одного запроса: подсказка города и калькулятор
// вместе укладываются в него. Клиент СДЭК сам ждёт до 10 секунд — без обёртки
// калькулятор съел бы весь лимит Яндекса в 5 секунд. Когда срок уже вышел,
// вызов в СДЭК не отправляем вовсе.
export function withDeadline(cdek: Cdek, ms: number): Cdek {
  const deadline: Deadline = { at: Date.now() + ms, fired: false }
  return {
    get: <T = unknown>(path: string, query?: Parameters<CdekClient['get']>[1]) =>
      isExpired(deadline)
        ? Promise.reject(new DeadlineError())
        : race(cdek.get<T>(path, query), deadline),
    post: <T = unknown>(path: string, body: unknown) =>
      isExpired(deadline)
        ? Promise.reject(new DeadlineError())
        : race(cdek.post<T>(path, body), deadline),
  }
}

export type YcpDeliveryTarget =
  | { method: 'pickup_point'; pickupPointId: string }
  | { method: 'courier'; locality: string; address: string }

export interface YcpDeliveryDateInterval {
  start_interval: { date: string }
  end_interval: { date: string }
  time_zone: number
}

export interface YcpDeliveryOption {
  id: string
  cost: number
  delivery_date_interval: YcpDeliveryDateInterval
}

export class UnknownPickupPointError extends Error {
  constructor(code: string) {
    super(`Пункт выдачи ${code} не найден`)
    this.name = 'UnknownPickupPointError'
  }
}

// Ориентировочный срок в пути, если СДЭК не назвал свой.
export const FALLBACK_PERIOD_DAYS = { min: 3, max: 7 } as const
export const MOSCOW_UTC_OFFSET = 3

const OPTION_PREFIX: Record<DeliveryMethod, string> = { cdek_pvz: 'pvz', cdek_courier: 'courier' }

// Детерминированный id варианта: способ, тариф и код города (0 — неизвестен).
// Яндекс вернёт его в /checkout как ycp_delivery_option_id — оттуда берём город.
export function ycpOptionId(
  method: DeliveryMethod,
  tariffCode: number,
  cityCode: number | null,
): string {
  return `${OPTION_PREFIX[method]}-${tariffCode}-${cityCode ?? 0}`
}

export function parseYcpOptionId(
  id: string | null | undefined,
): { method: DeliveryMethod; tariffCode: number; cityCode: number | null } | null {
  const m = /^(pvz|courier)-(\d{1,6})-(\d{1,9})$/.exec(id ?? '')
  if (!m) return null
  const cityCode = Number(m[3])
  return {
    method: m[1] === 'pvz' ? 'cdek_pvz' : 'cdek_courier',
    tariffCode: Number(m[2]),
    cityCode: cityCode > 0 ? cityCode : null,
  }
}

// delayDays — товар ещё не поступил на склад (shared/types/restock): срок сдвигается
// и у запасного интервала, когда СДЭК срок не назвал.
export function deliveryDateInterval(
  quote: Pick<DeliveryQuote, 'periodMin' | 'periodMax'>,
  now: Date,
  delayDays = 0,
): YcpDeliveryDateInterval {
  const min = (quote.periodMin ?? FALLBACK_PERIOD_DAYS.min) + delayDays
  const max = Math.max((quote.periodMax ?? FALLBACK_PERIOD_DAYS.max) + delayDays, min)
  return {
    start_interval: { date: moscowDate(now, HANDOVER_DAYS + min) },
    end_interval: { date: moscowDate(now, HANDOVER_DAYS + max) },
    time_zone: MOSCOW_UTC_OFFSET,
  }
}

// Та же фиксированная ставка, что берёт quoteDelivery, когда СДЭК молчит, —
// для ПВЗ, чей город неизвестен (кеш пунктов ещё не собран).
export function fallbackQuote(
  method: DeliveryMethod,
  subtotalRub: number,
  config: DeliveryConfig,
): DeliveryQuote {
  const rule = SHIPPING_RULES[method]
  const free = subtotalRub >= rule.freeFromRub
  return {
    method,
    tariffCode: tariffFor(method, config),
    customerPriceRub: free ? 0 : rule.priceRub,
    cdekPriceRub: null,
    periodMin: null,
    periodMax: null,
    free,
    source: 'fallback',
  }
}

async function resolveCityCode(cdek: Cdek, locality: string): Promise<number | null> {
  try {
    return (await suggestCities(cdek, locality))[0]?.code ?? null
  } catch {
    return null
  }
}

// Один вариант на запрос — тот способ, что выбрал покупатель. Цена — та же,
// что на сайте (quoteDelivery, порог бесплатной доставки по сумме за товары).
export async function ycpDeliveryOption(
  input: { target: YcpDeliveryTarget; lines: YcpLine[]; now: Date },
  deps: { cdek: Cdek; timeoutMs: number; config?: DeliveryConfig },
): Promise<YcpDeliveryOption> {
  const config = deps.config ?? deliveryConfigFromEnv()
  const cdek = withDeadline(deps.cdek, deps.timeoutMs)
  const subtotalRub = ycpGoodsTotal(input.lines)
  const packages = packCart(ycpPackLines(input.lines))
  const { target } = input
  let quote: DeliveryQuote
  let cityCode: number | null = null
  if (target.method === 'pickup_point') {
    const found = lookupPickupPoint(target.pickupPointId)
    if (found === 'unknown') throw new UnknownPickupPointError(target.pickupPointId)
    if (found === 'not_ready') {
      quote = fallbackQuote('cdek_pvz', subtotalRub, config)
    } else {
      cityCode = found.cityCode
      quote = await quoteDelivery(
        {
          destination: { method: 'cdek_pvz', cityCode, address: found.point.address },
          subtotalRub,
          packages,
        },
        { cdek, config, now: () => input.now },
      )
    }
  } else {
    cityCode = await resolveCityCode(cdek, target.locality)
    quote = await quoteDelivery(
      {
        destination: {
          method: 'cdek_courier',
          ...(cityCode ? { cityCode } : {}),
          address: `${target.locality}, ${target.address}`,
        },
        subtotalRub,
        packages,
      },
      { cdek, config, now: () => input.now },
    )
  }
  return {
    id: ycpOptionId(quote.method, quote.tariffCode, cityCode),
    cost: quote.customerPriceRub,
    delivery_date_interval: deliveryDateInterval(
      quote,
      input.now,
      restockDelayDays(
        input.lines.map((l) => l.product.slug),
        input.now,
      ),
    ),
  }
}
