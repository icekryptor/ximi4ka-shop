'use client'

import { formatDayMonth } from '@ximi4ka-shop/shared/types/restock'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import type { PaymentProvider, PublicOrderStatus } from '@ximi4ka-shop/shared'
import { isPaidOrderStatus, type RetryPaymentMethod } from '@ximi4ka-shop/shared/types/order'
import { MaterialsDownloads } from '@/components/MaterialsDownloads'
import { CheckoutAccountNotice } from './CheckoutAccountNotice'
import { ApiError, getOrderStatus, retryOrderPayment } from '@/lib/api'
import { orderMaterialDownloadUrl } from '@/lib/materialUrls'
import { recallOrderToken, rememberOrderToken } from '@/lib/orderToken'
import { formatRub } from '@/lib/stockLabel'
import { forgetPendingPurchase, reportPurchaseOnce } from '@/lib/metrika'
import { readRouletteOutcome, rouletteOutcomeText } from '@/lib/rouletteOutcome'
import {
  ORDER_POLL_INTERVAL_MS,
  ORDER_POLL_MAX_ATTEMPTS,
  TRACK_POLL_MAX_ATTEMPTS,
  orderStatusLabel,
  orderTimelineSteps,
  type OrderTimelineStep,
} from '@/lib/orderStatus'

interface Props {
  orderNumber: string
  /** true при переходе с чекаута (?new=1) — праздничный хедер «Заказ принят!» */
  celebrate: boolean
  /**
   * Секрет заказа — без него api отдаёт только статус, а с ним ещё сумму, даты, трек СДЭК
   * и материалы. По умолчанию берётся из фрагмента адреса (#t=…): фрагмент не уходит ни
   * серверу, ни в Метрику/GA4. Нет во фрагменте — из браузера, где заказ оформляли
   * (lib/orderToken.ts): так работают старый возврат из банка на /success и форма
   * «Отследить заказ».
   */
  token?: string | null
  /** Возврат из банка по FailURL (?payment=failed). */
  paymentFailed?: boolean
  /** Переход на форму оплаты после «Оплатить» (Т-Касса, Яндекс Пэй). Параметр — для тестов. */
  onNavigateToPayment?: (url: string) => void
}

function goToPayment(url: string): void {
  window.location.assign(url)
}

function formatDate(iso: string): string {
  return new Intl.DateTimeFormat('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date(iso))
}

// Онлайн-оплата: статус приходит вебхуком провайдера, поэтому страница опрашивает
// статус, а покупка в Метрику уходит только после подтверждения оплаты.
function isOnlinePayment(provider: PaymentProvider | undefined): boolean {
  return provider === 'tbank' || provider === 'yandex_pay' || provider === 'cloudpayments'
}

// Ссылка «Оплатить» — только https: api отдаёт её для неоплаченного заказа CloudPayments,
// а POST /pay — для Т-Кассы и Яндекс Пэй.
// Заказ Т-Кассы или Яндекс Пэй можно оплатить ещё раз со страницы заказа — тем же способом
// или другим (POST /pay).
function isRetryProvider(provider: PaymentProvider | undefined): boolean {
  return provider === 'tbank' || provider === 'yandex_pay'
}

const METHOD_LABELS: Record<RetryPaymentMethod, string> = {
  tbank: 'Картой или СБП',
  yandex_split: 'Сплит — частями',
}

const RETRY_ERRORS: Record<string, string> = {
  payment_in_progress:
    'Оплата по прошлой форме ещё идёт — дождитесь её результата, страница обновится сама.',
  payment_method_unavailable: 'Этот способ оплаты сейчас недоступен — выберите другой.',
}
const RETRY_ERROR_DEFAULT =
  'Не получилось открыть оплату. Попробуйте через минуту или напишите нам.'

function safePaymentUrl(url: string | null | undefined): string | null {
  return typeof url === 'string' && /^https:\/\//.test(url) ? url : null
}

// Точка шага таймлайна: пройден — заполнена bone, активный — brand (или
// danger/success по тону), будущий — контур.
function stepDotClass(step: OrderTimelineStep): string {
  if (step.state === 'active') {
    if (step.tone === 'danger') return 'bg-[var(--color-stock-danger)]'
    if (step.tone === 'success') return 'bg-[var(--color-stock-success)]'
    return 'bg-[var(--color-lj-brand)]'
  }
  if (step.state === 'done') return 'bg-[var(--color-lj-bone)]'
  return 'border border-[var(--color-lj-bone-mute)] bg-transparent'
}

function stepLabelClass(step: OrderTimelineStep): string {
  if (step.state === 'active') {
    if (step.tone === 'danger') return 'text-[var(--color-stock-danger)]'
    if (step.tone === 'success') return 'text-[var(--color-stock-success)]'
    return 'text-[var(--color-lj-brand)]'
  }
  if (step.state === 'done') return 'text-[var(--color-lj-bone)]'
  return 'text-[var(--color-lj-bone-mute)]'
}

function MetaRow({
  label,
  children,
  testId,
}: {
  label: string
  children: React.ReactNode
  testId: string
}) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-3 border-b border-[var(--color-lj-rule-on-ink)]">
      <span className="font-lj-mono text-[length:var(--text-lj-mono-xs)] uppercase tracking-[0.08em] text-[var(--color-lj-bone-mute)]">
        {label}
      </span>
      <span
        data-testid={testId}
        className="font-lj-display text-lg tracking-[-0.02em] text-[var(--color-lj-bone)] font-semibold"
      >
        {children}
      </span>
    </div>
  )
}

function tokenFromHash(): string | null {
  if (typeof window === 'undefined') return null
  return new URLSearchParams(window.location.hash.slice(1)).get('t') || null
}

export function OrderStatusView({
  orderNumber,
  celebrate,
  token: tokenProp,
  paymentFailed,
  onNavigateToPayment = goToPayment,
}: Props) {
  // Секрет не влияет на разметку первого рендера — расхождения гидратации нет.
  const [token] = useState(() => tokenProp ?? tokenFromHash() ?? recallOrderToken(orderNumber))
  // Открыли по ссылке с секретом (письмо, кабинет) — запоминаем: потом этот браузер увидит
  // заказ целиком и через «Отследить заказ», где спрашивают только номер.
  useEffect(() => {
    if (token && tokenProp == null) rememberOrderToken(orderNumber, token)
  }, [orderNumber, token, tokenProp])
  const [order, setOrder] = useState<PublicOrderStatus | null>(null)
  const [error, setError] = useState<'not_found' | 'network' | null>(null)

  // Исход приза рулетки из чекаута этой вкладки — одна строка под «Что дальше». Хранилище
  // есть только в браузере: читаем после гидратации, чтобы разметка сервера совпала.
  const [rouletteLine, setRouletteLine] = useState<string | null>(null)
  useEffect(() => {
    if (!celebrate) return
    const stored = readRouletteOutcome(orderNumber)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRouletteLine(stored ? rouletteOutcomeText(stored) : null)
  }, [celebrate, orderNumber])

  // Первичная загрузка статуса.
  useEffect(() => {
    let cancelled = false
    getOrderStatus(orderNumber, token)
      .then((data) => {
        if (cancelled) return
        setOrder(data)
        setError(null)
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setError(err instanceof ApiError && err.status === 404 ? 'not_found' : 'network')
      })
    return () => {
      cancelled = true
    }
  }, [orderNumber, token])

  // Покупка для Метрики: после оформления (?new=1), когда заказ загружен.
  // Онлайн-оплата (Т-Касса, Яндекс Пэй) — только после подтверждения оплаты
  // (paid/shipped/delivered; пока pending, поллинг ждёт вебхук провайдера); ручной заказ —
  // сразу (pending тоже). Повторов нет (отметка по номеру заказа), а без снимка
  // состава из чекаута — страница открыта не тем браузером — ничего не уходит
  // (lib/metrika.ts). Провал/отмена — снимок больше не нужен.
  const status = order?.status
  const paid = status !== undefined && isPaidOrderStatus(status)
  // Т-Касса и Яндекс Пэй: неоплаченный заказ (отменили оплату на форме, карту отклонили,
  // Сплит не одобрили) можно оплатить ещё раз — тем же способом или другим: api выдаст новую
  // форму (POST /pay, нужен секрет заказа). Пока покупатель вернулся с формы после оплаты
  // (?new=1), заказ ждёт вебхук — кнопки нет, а failed после повторной оплаты опрашиваем,
  // как pending: из failed в paid его переведёт вебхук новой оплаты.
  const retryProvider = isRetryProvider(order?.paymentProvider)
  // paymentStarted === false — платёж при оформлении не создался: ждать нечего, сразу «Оплатить».
  // Опрос кончился (5 минут), а оплата так и не подтвердилась — тоже показываем «Оплатить».
  const [paymentPollExhausted, setPaymentPollExhausted] = useState(false)
  const awaitingResult =
    retryProvider &&
    celebrate &&
    !paymentFailed &&
    !paymentPollExhausted &&
    order?.paymentStarted !== false
  const canRetry =
    Boolean(token) &&
    retryProvider &&
    (status === 'pending' || status === 'failed') &&
    !awaitingResult
  // Выбор способа — когда их больше одного; по умолчанию тот, которым заказ оформлен.
  const paymentOptions = order?.paymentOptions ?? []
  const defaultMethod: RetryPaymentMethod =
    order?.paymentProvider === 'yandex_pay' ? 'yandex_split' : 'tbank'
  const [pickedMethod, setPickedMethod] = useState<RetryPaymentMethod | null>(null)
  const chosenMethod: RetryPaymentMethod | null =
    paymentOptions.length > 1
      ? pickedMethod && paymentOptions.includes(pickedMethod)
        ? pickedMethod
        : paymentOptions.includes(defaultMethod)
          ? defaultMethod
          : paymentOptions[0]
      : null
  const [retry, setRetry] = useState<'idle' | 'loading' | 'error'>('idle')
  const [retryError, setRetryError] = useState(RETRY_ERROR_DEFAULT)
  async function retryPayment() {
    if (!token) return
    setRetry('loading')
    try {
      const { paymentUrl } = await retryOrderPayment(orderNumber, token, chosenMethod ?? undefined)
      const url = safePaymentUrl(paymentUrl)
      if (!url) throw new Error('unsafe payment url')
      // Остаёмся в loading: страница уходит на форму оплаты.
      onNavigateToPayment(url)
    } catch (err) {
      if (err instanceof ApiError && err.code === 'already_paid') {
        setRetry('idle')
        getOrderStatus(orderNumber, token)
          .then(setOrder)
          .catch(() => setRetry('error'))
        return
      }
      setRetryError(
        (err instanceof ApiError && err.code && RETRY_ERRORS[err.code]) || RETRY_ERROR_DEFAULT,
      )
      setRetry('error')
    }
  }
  const purchasable =
    order !== null && (isOnlinePayment(order.paymentProvider) ? paid : status === 'pending' || paid)
  const totalRub = order?.totalRub
  useEffect(() => {
    // Неоплаченный заказ Т-Кассы или Яндекс Пэй ещё можно оплатить — снимок нужен для покупки
    // после оплаты.
    if (status === 'cancelled' || (status === 'failed' && !retryProvider)) {
      forgetPendingPurchase(orderNumber)
    }
  }, [status, retryProvider, orderNumber])
  useEffect(() => {
    if (!celebrate || !purchasable || totalRub === undefined) return
    reportPurchaseOnce(orderNumber, totalRub)
  }, [celebrate, purchasable, totalRub, orderNumber])

  // Поллинг каждые 5 секунд: пока онлайн-платёж в полёте (максимум 5 минут)
  // и пока СДЭК регистрирует оплаченный заказ и не выдал трек (до 15 минут).
  // Как только ждать нечего, pollMode → null и cleanup снимает интервал.
  const pollMode =
    (order?.status === 'pending' && isOnlinePayment(order.paymentProvider)) ||
    (order?.status === 'failed' && awaitingResult)
      ? 'payment'
      : order?.shipment?.state === 'pending'
        ? 'track'
        : null
  const payUrl = order?.status === 'pending' ? safePaymentUrl(order.paymentUrl) : null
  useEffect(() => {
    if (!pollMode) return
    const maxAttempts = pollMode === 'payment' ? ORDER_POLL_MAX_ATTEMPTS : TRACK_POLL_MAX_ATTEMPTS
    let attempts = 0
    const id = setInterval(() => {
      attempts += 1
      if (attempts > maxAttempts) {
        clearInterval(id)
        if (pollMode === 'payment') setPaymentPollExhausted(true)
        return
      }
      getOrderStatus(orderNumber, token)
        .then(setOrder)
        .catch(() => {
          // Транзиентная ошибка поллинга — молча ждём следующего тика.
        })
    }, ORDER_POLL_INTERVAL_MS)
    return () => clearInterval(id)
  }, [pollMode, orderNumber, token])

  if (error === 'not_found') {
    return (
      <section className="px-6 py-16 min-h-[70vh]">
        <div className="max-w-[var(--max-lj-narrow)] mx-auto flex flex-col items-start gap-6">
          <h1 className="font-lj-display text-[clamp(2rem,4vw,3.5rem)] leading-[0.95] tracking-[-0.045em] m-0 text-[var(--color-lj-ink)] font-bold">
            Заказ не найден
          </h1>
          <p className="text-lg text-[var(--color-lj-ink)] opacity-70 m-0 max-w-[48ch]">
            Проверьте номер — он выглядит как XM-2026-00042 и показан на странице после оформления
            заказа.
          </p>
          <Link
            href="/orders/track"
            className="inline-flex items-center gap-3 px-7 py-4 font-lj-mono text-[0.8125rem] font-medium uppercase tracking-[0.08em] rounded-full lj-cta-bright x-btn"
          >
            Отследить заказ →
          </Link>
        </div>
      </section>
    )
  }

  return (
    <section className="px-6 py-16 min-h-[70vh]">
      <div className="max-w-[var(--max-lj-narrow)] mx-auto">
        {celebrate ? (
          <header className="mb-12">
            <h1 className="font-lj-display text-[clamp(2.5rem,5vw,4rem)] leading-[0.95] tracking-[-0.045em] m-0 mb-6 text-[var(--color-lj-ink)] font-bold">
              Заказ <span className="text-[var(--color-lj-brand)]">принят!</span>
            </h1>
            <div className="max-w-[56ch]">
              <p className="font-lj-mono text-[length:var(--text-lj-mono-sm)] uppercase tracking-[0.08em] opacity-70 mb-3">
                Что дальше
              </p>
              <ol className="list-none p-0 m-0 flex flex-col gap-2 text-base text-[var(--color-lj-ink)]">
                <li>
                  <span className="text-[var(--color-lj-brand)]">01</span> — мы подтвердим заказ и
                  наличие наборов
                </li>
                <li>
                  <span className="text-[var(--color-lj-brand)]">02</span> — соберём и передадим
                  посылку в СДЭК
                </li>
                <li>
                  <span className="text-[var(--color-lj-brand)]">03</span> — трек-номер СДЭК
                  появится на этой странице, сохраните её
                </li>
              </ol>
              {rouletteLine && (
                <p
                  data-testid="order-roulette-outcome"
                  role="status"
                  className="x-glass x-glass-frost m-0 mt-6 rounded-[var(--x-radius-card)] border border-[var(--x-line)] px-4 py-3 font-sans text-[length:var(--x-text-small)] leading-[var(--x-leading-body)] text-[var(--x-ink)]"
                >
                  {rouletteLine}
                </p>
              )}
            </div>
            <CheckoutAccountNotice />
          </header>
        ) : (
          <header className="mb-12">
            <h1 className="font-lj-display text-[clamp(2.5rem,5vw,4rem)] leading-[0.95] tracking-[-0.045em] m-0 text-[var(--color-lj-ink)] font-bold">
              Статус заказа
            </h1>
          </header>
        )}

        {/* Ink instrument readout — приборная панель заказа. */}
        <div className="bg-[var(--color-lj-ink)] text-[var(--color-lj-bone)] p-8 sm:p-12 max-w-3xl">
          <div className="flex items-center justify-between font-lj-mono text-[length:var(--text-lj-mono-xs)] uppercase tracking-[0.08em] text-[var(--color-lj-bone-mute)] mb-6 pb-4 border-b border-[var(--color-lj-rule-on-ink)]">
            <span>ЗАКАЗ</span>
            <span>№</span>
          </div>

          <p
            data-testid="order-number"
            className="font-lj-display leading-none tracking-[-0.045em] text-[clamp(1.75rem,4.5vw,3.25rem)] m-0 mb-10 break-all font-semibold"
          >
            {orderNumber}
          </p>

          {order === null && error === null && (
            <p className="font-lj-mono text-[length:var(--text-lj-mono-sm)] uppercase tracking-[0.08em] text-[var(--color-lj-bone-mute)]">
              Загружаем статус…
            </p>
          )}

          {error === 'network' && (
            <p
              role="alert"
              className="font-lj-mono text-[length:var(--text-lj-mono-sm)] tracking-[0.04em] text-[var(--color-stock-danger)]"
            >
              Не удалось загрузить статус заказа. Обновите страницу или попробуйте позже.
            </p>
          )}

          {order && (
            <>
              <ol
                data-testid="order-timeline"
                className="list-none p-0 m-0 mb-10 grid grid-cols-3 gap-2"
              >
                {orderTimelineSteps(order.status, order.paymentProvider).map((step) => (
                  <li
                    key={step.label}
                    aria-current={step.state === 'active' ? 'step' : undefined}
                    className="flex flex-col gap-3"
                  >
                    <span className="flex items-center gap-2">
                      <span
                        className={`inline-block w-3 h-3 rounded-full shrink-0 ${stepDotClass(step)}`}
                      />
                      <span className="flex-1 h-px bg-[var(--color-lj-rule-on-ink)]" />
                    </span>
                    <span
                      className={`font-lj-mono text-[length:var(--text-lj-mono-xs)] uppercase tracking-[0.06em] ${stepLabelClass(step)}`}
                    >
                      {step.label}
                    </span>
                  </li>
                ))}
              </ol>

              <div className="flex flex-col mb-8">
                <MetaRow label="Статус" testId="order-status-label">
                  {orderStatusLabel(order.status, order.paymentProvider)}
                </MetaRow>
                {order.totalRub !== undefined && (
                  <MetaRow label="Сумма" testId="order-total">
                    {formatRub(order.totalRub)}
                  </MetaRow>
                )}
                {order.createdAt && (
                  <MetaRow label="Дата" testId="order-date">
                    {formatDate(order.createdAt)}
                  </MetaRow>
                )}
                {order.paidAt && (
                  <MetaRow label="Оплачен" testId="order-paid-at">
                    {formatDate(order.paidAt)}
                  </MetaRow>
                )}
                {order.preorderShipOn && (
                  <MetaRow label="Предзаказ" testId="order-preorder">
                    Отправим {formatDayMonth(order.preorderShipOn)}
                  </MetaRow>
                )}
                {order.shipment?.state === 'created' && order.shipment.trackingNumber && (
                  <MetaRow label="Трек СДЭК" testId="order-track-number">
                    {order.shipment.trackingNumber}
                  </MetaRow>
                )}
              </div>

              {order.shipment?.state === 'created' && order.shipment.trackingUrl && (
                <a
                  href={order.shipment.trackingUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-3 mb-8 px-7 py-4 font-lj-mono text-[0.8125rem] font-medium uppercase tracking-[0.08em] rounded-full lj-cta-bright x-btn"
                >
                  Отследить на cdek.ru →
                </a>
              )}

              {token && order.materials && order.materials.length > 0 && (
                <div className="mb-8">
                  <MaterialsDownloads
                    items={order.materials}
                    hrefFor={(id) => orderMaterialDownloadUrl(orderNumber, id, token)}
                  />
                </div>
              )}

              {payUrl && (
                <a
                  href={payUrl}
                  data-testid="order-pay-link"
                  className="inline-flex items-center gap-3 mb-8 px-7 py-4 font-lj-mono text-[0.8125rem] font-medium uppercase tracking-[0.08em] rounded-full lj-cta-bright x-btn"
                >
                  Оплатить →
                </a>
              )}
              {canRetry && chosenMethod && (
                <div
                  role="radiogroup"
                  aria-label="Способ оплаты"
                  data-testid="order-pay-method"
                  className="flex flex-wrap gap-2 mb-4"
                >
                  {paymentOptions.map((m) => {
                    const checked = m === chosenMethod
                    return (
                      <button
                        key={m}
                        type="button"
                        role="radio"
                        aria-checked={checked}
                        data-testid={`order-pay-method-${m}`}
                        disabled={retry === 'loading'}
                        onClick={() => {
                          setPickedMethod(m)
                          setRetry('idle')
                        }}
                        className={`min-h-11 px-5 py-2.5 rounded-full border font-lj-mono text-[0.8125rem] tracking-[0.04em] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-lj-brand-deep)] disabled:cursor-wait ${
                          checked
                            ? 'border-[var(--color-lj-bone)] bg-[var(--color-lj-bone)] text-[var(--color-lj-ink)]'
                            : 'border-[color-mix(in_srgb,var(--color-lj-bone)_35%,transparent)] text-[var(--color-lj-bone)] hover:border-[var(--color-lj-bone)]'
                        }`}
                      >
                        {METHOD_LABELS[m]}
                      </button>
                    )
                  })}
                </div>
              )}
              {canRetry && (
                <button
                  type="button"
                  onClick={() => void retryPayment()}
                  disabled={retry === 'loading'}
                  aria-busy={retry === 'loading'}
                  data-testid="order-retry-pay"
                  className="inline-flex items-center gap-3 mb-8 px-7 py-4 font-lj-mono text-[0.8125rem] font-medium uppercase tracking-[0.08em] rounded-full lj-cta-bright x-btn disabled:opacity-60 disabled:cursor-wait"
                >
                  {retry === 'loading' ? 'Открываем оплату…' : 'Оплатить →'}
                </button>
              )}
              <div aria-live="polite" className="flex flex-col gap-3">
                {order.totalRub === undefined && (
                  <p
                    data-testid="order-details-hidden"
                    className="text-base text-[var(--color-lj-bone)] opacity-80 m-0 max-w-[52ch]"
                  >
                    Сумма, трек-номер и материалы видны по ссылке на заказ из письма и в личном
                    кабинете.
                  </p>
                )}
                {retry === 'error' && (
                  <p
                    data-testid="order-retry-error"
                    className="text-base text-[var(--color-stock-danger)] m-0 max-w-[52ch]"
                  >
                    {retryError}
                  </p>
                )}
                {paymentFailed && order.status === 'pending' && (
                  <p
                    data-testid="order-payment-failed"
                    className="text-base text-[var(--color-stock-danger)] m-0 max-w-[52ch]"
                  >
                    {payUrl || canRetry
                      ? 'Оплата не прошла. Заказ сохранён — нажмите «Оплатить», чтобы попробовать ещё раз.'
                      : 'Оплата не прошла. Заказ сохранён — напишите нам, и мы пришлём новую ссылку на оплату.'}
                  </p>
                )}
                {order.shipment?.state === 'pending' && (
                  <p
                    data-testid="order-track-pending"
                    className="text-base text-[var(--color-lj-bone)] opacity-80 m-0 max-w-[52ch]"
                  >
                    Передаём заказ в СДЭК — трек-номер появится здесь через пару минут, страница
                    обновится сама.
                  </p>
                )}
                {order.shipment?.state === 'failed' && (
                  <p className="text-base text-[var(--color-lj-bone)] opacity-80 m-0 max-w-[52ch]">
                    Трек-номер сообщит менеджер, как только посылка будет передана в СДЭК.
                  </p>
                )}
                {order.status === 'pending' && order.paymentProvider === 'manual' && (
                  <p className="text-base text-[var(--color-lj-bone)] opacity-80 m-0 max-w-[52ch]">
                    Менеджер свяжется с вами в ближайшее время, чтобы подтвердить заказ и
                    договориться об оплате.
                  </p>
                )}
                {order.status === 'pending' &&
                  isOnlinePayment(order.paymentProvider) &&
                  !(paymentFailed && canRetry) && (
                    <p className="text-base text-[var(--color-lj-bone)] opacity-80 m-0 max-w-[52ch]">
                      {canRetry
                        ? paymentOptions.length > 1
                          ? 'Ждём оплату — страница обновится автоматически. Если форма оплаты закрылась или хотите заплатить иначе, выберите способ и нажмите «Оплатить».'
                          : 'Ждём оплату — страница обновится автоматически. Если форма оплаты закрылась, нажмите «Оплатить».'
                        : 'Ожидаем подтверждение оплаты — страница обновится автоматически.'}
                    </p>
                  )}
                {order.status === 'failed' && (
                  <p className="text-base text-[var(--color-lj-bone)] opacity-80 m-0 max-w-[52ch]">
                    {awaitingResult
                      ? 'Ожидаем подтверждение оплаты — страница обновится автоматически.'
                      : canRetry
                        ? 'Оплата не прошла или была отменена. Заказ сохранён — нажмите «Оплатить», чтобы попробовать ещё раз.'
                        : 'Оплата не прошла. Попробуйте оформить заказ ещё раз или напишите нам — поможем разобраться.'}
                  </p>
                )}
                {order.status === 'cancelled' && (
                  <p className="text-base text-[var(--color-lj-bone)] opacity-80 m-0 max-w-[52ch]">
                    Заказ отменён. Если это произошло по ошибке — свяжитесь с нами, мы всё
                    восстановим.
                  </p>
                )}
              </div>
            </>
          )}
        </div>

        <p className="mt-10">
          <Link
            href="/categories"
            className="font-lj-mono text-[length:var(--text-lj-mono-sm)] uppercase tracking-[0.08em] text-[var(--color-lj-ink)] opacity-70 hover:opacity-100 hover:text-[var(--color-lj-brand-deep)]"
          >
            ← Вернуться в каталог
          </Link>
        </p>
      </div>
    </section>
  )
}
