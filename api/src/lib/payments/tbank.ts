import type { Order } from '../../entities/Order.js'
import { generateToken, verifyToken } from './token.js'
import { tbankFetch } from './tbankTransport.js'
import {
  buildReceipt,
  parseReceiptConfig,
  type ReceiptConfig,
  type TBankReceipt,
} from './receipt.js'
import type {
  CreatePaymentResult,
  PaymentCheck,
  PaymentEvent,
  PaymentProvider,
  PaymentStatus,
} from './types.js'

// Т-Касса (Т-Банк, ex-Tinkoff Kassa) internet acquiring.
// Docs: https://developer.tbank.ru (Прием платежей): Init / GetState /
// NotificationURL webhooks; request signature — see token.ts.

export const TBANK_DEFAULT_API_URL = 'https://securepay.tinkoff.ru/v2/'

// fetch заворачивает сетевые/TLS-ошибки в TypeError('fetch failed') с
// исходной причиной в `cause` (например код SELF_SIGNED_CERT_IN_CHAIN) —
// сам err.message её не показывает, логируем отдельным аргументом, когда
// она есть (иначе строка лога заканчивалась бы литералом "undefined").
function logTbankError(message: string, err: unknown): void {
  const cause = (err as { cause?: unknown })?.cause
  if (cause !== undefined) {
    console.error(message, err, cause)
  } else {
    console.error(message, err)
  }
}

// Тексты из ответа банка (ErrorCode, Message, Details) попадают в лог. Details —
// пояснение, какой параметр не прошёл (для ErrorCode вроде 309 «Неверные
// параметры» одного Message мало). Это чужой текст, поэтому перед записью:
//   * вычёркиваем наши значения, если банк процитировал их в пояснении
//     (секрет заказа из адреса возврата, телефон, почта, пароль терминала);
//   * убираем управляющие и bidi-символы и схлопываем пробелы — лог остаётся
//     одной строкой и не рисует escape-последовательности;
//   * режем до MAX_BANK_TEXT_LENGTH — лог не растёт от чужого ответа.
const MAX_BANK_TEXT_LENGTH = 300

function formatBankText(value: unknown, secrets: Array<string | null | undefined> = []): string {
  if (typeof value !== 'string' && typeof value !== 'number') return '-'
  let text = String(value)
  for (const secret of secrets) {
    if (secret && secret.length >= 4) text = text.split(secret).join('[redacted]')
  }
  const line = text
    .replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_BANK_TEXT_LENGTH)
  return line.length > 0 ? line : '-'
}

// Provider payment statuses → our order-status domain.
//   AUTHORIZED — money reserved on the card (one-stage payments confirm
//   automatically, so treat as paid); CONFIRMED — written off.
//   REJECTED / CANCELED / DEADLINE_EXPIRED / AUTH_FAIL — terminal failures.
//   Everything else (NEW, FORM_SHOWED, AUTHORIZING, 3DS_*, CONFIRMING, ...)
//   is an intermediate state → pending.
export function mapTbankStatus(status: string): PaymentStatus {
  switch (status) {
    case 'AUTHORIZED':
    case 'CONFIRMED':
      return 'paid'
    case 'REJECTED':
    case 'CANCELED':
    case 'DEADLINE_EXPIRED':
    case 'AUTH_FAIL':
      return 'failed'
    default:
      return 'pending'
  }
}

// Для повторной оплаты (retry.ts): NEW и FORM_SHOWED — форма создана или открыта, денег
// не касались; прочие промежуточные статусы (AUTHORIZING, 3DS_CHECKING, …) — идёт списание.
export function classifyTbankStatus(status: string): PaymentCheck {
  const mapped = mapTbankStatus(status)
  if (mapped !== 'pending') return mapped
  return status === 'NEW' || status === 'FORM_SHOWED' ? 'open' : 'in_progress'
}

// OrderId повторной попытки оплаты — «<номер заказа>-r<метка>» (retry.ts); номер заказа
// без суффикса нужен вебхуку, когда платёж ещё не привязан к заказу по PaymentId.
const RETRY_ORDER_ID_SUFFIX = /-r[0-9a-z]+$/

export function orderNumberFromTbankOrderId(orderId: string): string {
  return orderId.replace(RETRY_ORDER_ID_SUFFIX, '')
}

export type Fetch = (input: string | URL, init?: RequestInit) => Promise<Response>

export interface TBankConfig {
  terminalKey: string
  password: string
  apiUrl: string
  notificationUrl?: string
  successUrl?: string
  failUrl?: string
  /**
   * Адрес витрины (WEB_ORIGIN). Если задан, покупатель после оплаты
   * возвращается на страницу своего заказа с секретом — там статус и трек
   * СДЭК; successUrl/failUrl тогда не используются.
   */
  returnOrigin?: string
  /** Слать ли Receipt (чек по 54-ФЗ). По умолчанию да; TBANK_SEND_RECEIPT=false выключает. */
  sendReceipt?: boolean
  /** СНО и ставка НДС для чека (TBANK_TAXATION, TBANK_RECEIPT_TAX). */
  receipt?: ReceiptConfig
  /**
   * По умолчанию — tbankFetch (доверяет корню Минцифры только для запросов
   * к Т-Банку). Параметр — точка расширения для тестов.
   */
  fetch?: Fetch
}

interface TBankInitResponse {
  Success?: boolean
  ErrorCode?: string
  Message?: string
  Details?: string
  PaymentId?: string | number
  PaymentURL?: string
  Status?: string
}

interface TBankGetStateResponse {
  Success?: boolean
  ErrorCode?: string
  Message?: string
  Status?: string
  PaymentId?: string | number
  OrderId?: string
}

export class TBankProvider implements PaymentProvider {
  readonly name = 'tbank' as const
  private readonly cfg: TBankConfig & { sendReceipt: boolean }

  constructor(cfg: Partial<TBankConfig> = {}) {
    const apiUrl = cfg.apiUrl ?? process.env.TBANK_API_URL ?? TBANK_DEFAULT_API_URL
    this.cfg = {
      terminalKey: cfg.terminalKey ?? process.env.TBANK_TERMINAL_KEY ?? '',
      password: cfg.password ?? process.env.TBANK_PASSWORD ?? '',
      // Trailing slash matters: new URL('Init', base) drops the last path
      // segment of a slashless base.
      apiUrl: apiUrl.endsWith('/') ? apiUrl : `${apiUrl}/`,
      notificationUrl: cfg.notificationUrl ?? process.env.TBANK_NOTIFICATION_URL,
      successUrl: cfg.successUrl ?? process.env.TBANK_SUCCESS_URL,
      failUrl: cfg.failUrl ?? process.env.TBANK_FAIL_URL,
      returnOrigin: (cfg.returnOrigin ?? process.env.WEB_ORIGIN ?? '').replace(/\/+$/, ''),
      sendReceipt:
        cfg.sendReceipt ??
        !['false', '0', 'off', 'no'].includes(
          (process.env.TBANK_SEND_RECEIPT ?? '').trim().toLowerCase(),
        ),
      receipt: cfg.receipt,
      // По умолчанию — tbankFetch: доверяет корню Минцифры только для
      // запросов к Т-Банку, а не глобально (см. tbankTransport.ts).
      fetch: cfg.fetch ?? tbankFetch,
    }
  }

  private get configured(): boolean {
    return this.cfg.terminalKey.length > 0 && this.cfg.password.length > 0
  }

  private async post<T>(method: string, params: Record<string, unknown>): Promise<T> {
    const body: Record<string, unknown> = {
      TerminalKey: this.cfg.terminalKey,
      ...params,
    }
    body.Token = generateToken(body, this.cfg.password)
    const doFetch = this.cfg.fetch ?? tbankFetch
    const res = await doFetch(new URL(method, this.cfg.apiUrl), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (!res.ok) {
      throw new Error(`tbank ${method} failed: HTTP ${res.status}`)
    }
    return (await res.json()) as T
  }

  // Init → PaymentURL. Amounts are in KOPECKS on the wire (we store rubles).
  // Returns null on any failure: checkout must degrade to manual follow-up
  // rather than lose the order.
  // opts.orderIdSuffix — для повторной оплаты (lib/payments/retry.ts): OrderId в Т-Банке
  // должен быть уникальным на операцию, поэтому новая попытка идёт как «<номер>-r…».
  // Вебхук находит заказ по PaymentId, а суффикс умеет отрезать (orderNumberFromTbankOrderId).
  async createPayment(
    order: Order,
    opts: { orderIdSuffix?: string } = {},
  ): Promise<CreatePaymentResult | null> {
    if (!this.configured) {
      console.error('tbank: TBANK_TERMINAL_KEY / TBANK_PASSWORD are not set — skipping Init')
      return null
    }
    try {
      const params: Record<string, unknown> = {
        Amount: order.totalRub * 100,
        OrderId: `${order.orderNumber}${opts.orderIdSuffix ?? ''}`,
        Description: `Заказ ${order.orderNumber} на ximi4ka.ru`,
        // DATA is a nested object — excluded from the Token by design.
        DATA: {
          Phone: order.customerPhone,
          ...(order.customerEmail ? { Email: order.customerEmail } : {}),
        },
      }
      // Терминал с онлайн-кассой требует чек; не собрался — Init не шлём
      // (catch ниже вернёт null и заказ уйдёт на ручное оформление).
      if (this.cfg.sendReceipt) {
        try {
          // СНО и НДС читаются здесь: неверное значение в env даёт отказ с
          // логом и ручное оформление, а не 500 в чекауте.
          params.Receipt = buildReceipt(order, this.cfg.receipt ?? parseReceiptConfig(process.env))
        } catch (err) {
          const reason = err instanceof Error ? err.message : String(err)
          console.error(
            `tbank: чек не собран для ${order.orderNumber} — Init не отправлен: ${reason}`,
          )
          return null
        }
      }
      if (this.cfg.notificationUrl) params.NotificationURL = this.cfg.notificationUrl
      if (this.cfg.returnOrigin) {
        const page = `${this.cfg.returnOrigin}/order/${encodeURIComponent(order.orderNumber)}`
        const t = encodeURIComponent(order.publicToken)
        // Секрет — во фрагменте (#t=): браузер не шлёт его ни серверу, ни
        // счётчикам Метрики/GA4, которые записывают адрес страницы.
        params.SuccessURL = `${page}?new=1#t=${t}`
        params.FailURL = `${page}?payment=failed#t=${t}`
      } else {
        if (this.cfg.successUrl) params.SuccessURL = this.cfg.successUrl
        if (this.cfg.failUrl) params.FailURL = this.cfg.failUrl
      }

      const body = await this.post<TBankInitResponse>('Init', params)
      if (!body.Success || body.PaymentId == null || !body.PaymentURL) {
        // params — только имена отправленных полей: по ним видно, чего не
        // хватало или что лишнее. Значения (телефон, почта, секрет заказа,
        // подпись) в лог не попадают.
        const receipt = params.Receipt as TBankReceipt | undefined
        const sent = Object.keys(params).concat(['TerminalKey', 'Token']).join(',')
        const secrets = [
          order.publicToken,
          order.publicToken ? encodeURIComponent(order.publicToken) : null,
          order.customerPhone,
          order.customerEmail,
          // Контакт, который реально ушёл в чек (телефон там нормализован).
          receipt?.Phone,
          receipt?.Phone?.replace(/^\+/, ''),
          receipt?.Email,
          this.cfg.password,
        ]
        const code = formatBankText(body.ErrorCode, secrets)
        const message = formatBankText(body.Message, secrets)
        const details = formatBankText(body.Details, secrets)
        console.error(
          `tbank: Init rejected for ${order.orderNumber}: ErrorCode=${code} Message=${message} Details=${details} params=${sent}`,
        )
        return null
      }
      return { externalId: String(body.PaymentId), paymentUrl: body.PaymentURL }
    } catch (err) {
      logTbankError(`tbank: Init request failed for ${order.orderNumber}`, err)
      return null
    }
  }

  // Notification webhook body: root-level scalars signed with the terminal
  // password (the Token field itself excluded). Respond 'OK' upstream —
  // Т-Касса retries anything else hourly for 24h, then daily for a month.
  verifyAndParseWebhook(body: unknown): PaymentEvent | null {
    if (!this.configured) return null
    if (typeof body !== 'object' || body === null || Array.isArray(body)) return null
    const record = body as Record<string, unknown>

    if (record.TerminalKey !== this.cfg.terminalKey) return null
    if (typeof record.Token !== 'string' || record.Token.length === 0) return null
    if (!verifyToken(record, this.cfg.password, record.Token)) return null

    const status = typeof record.Status === 'string' ? record.Status : ''
    const paymentId = record.PaymentId
    if (typeof paymentId !== 'string' && typeof paymentId !== 'number') return null

    return {
      externalId: String(paymentId),
      orderNumber:
        typeof record.OrderId === 'string' || typeof record.OrderId === 'number'
          ? String(record.OrderId)
          : null,
      status: mapTbankStatus(status),
      raw: record,
    }
  }

  async getStatus(externalId: string): Promise<PaymentStatus | 'unknown'> {
    const raw = await this.getRawState(externalId)
    return raw === null ? 'unknown' : mapTbankStatus(raw)
  }

  // Для повторной оплаты: различает открытую форму и идущее списание (classifyTbankStatus).
  async checkPayment(externalId: string): Promise<PaymentCheck> {
    const raw = await this.getRawState(externalId)
    return raw === null ? 'unknown' : classifyTbankStatus(raw)
  }

  // Статус платежа в словаре Т-Банка; null — банк не ответил.
  private async getRawState(externalId: string): Promise<string | null> {
    if (!this.configured) return null
    try {
      const body = await this.post<TBankGetStateResponse>('GetState', {
        PaymentId: externalId,
      })
      if (!body.Success || typeof body.Status !== 'string') return null
      return body.Status
    } catch (err) {
      logTbankError(`tbank: GetState failed for payment ${externalId}`, err)
      return null
    }
  }

  // Закрывает форму оплаты, которую покупатель бросил, перейдя на другой способ (retry.ts):
  // платёж NEW / FORM_SHOWED банк переводит в CANCELED, и старую форму уже не оплатить.
  // Вызывать только для таких платежей: у прошедшего платежа Cancel — это возврат денег.
  // Лучшее усилие: false с записью в лог, если банк отказал или не ответил.
  async cancelPayment(externalId: string): Promise<boolean> {
    if (!this.configured) return false
    try {
      const body = await this.post<TBankGetStateResponse>('Cancel', { PaymentId: externalId })
      if (body.Success && body.Status === 'CANCELED') return true
      console.error(
        `tbank: Cancel не закрыл платёж ${externalId}: Status=${formatBankText(body.Status)} ErrorCode=${formatBankText(body.ErrorCode)}`,
      )
      return false
    } catch (err) {
      logTbankError(`tbank: Cancel failed for payment ${externalId}`, err)
      return false
    }
  }
}
