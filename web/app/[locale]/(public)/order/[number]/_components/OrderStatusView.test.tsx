import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { PublicOrderStatus } from '@ximi4ka-shop/shared'
import { OrderStatusView } from './OrderStatusView'
import { rememberPendingPurchase, setMetrikaCounterId } from '@/lib/metrika'
import type { PublicOrderSpin, RouletteReelCard } from '@ximi4ka-shop/shared/types/roulette'

// Рулетка без прокрутки: результат сразу после ответа спина (R9 — LazyMotion настоящий).
vi.mock('framer-motion', async (importOriginal) => ({
  ...(await importOriginal<typeof import('framer-motion')>()),
  useReducedMotion: () => true,
}))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

function statusPayload(overrides: Partial<PublicOrderStatus> = {}): PublicOrderStatus {
  return {
    orderNumber: 'XM-2026-00042',
    status: 'pending',
    totalRub: 3399,
    paymentProvider: 'manual',
    createdAt: '2026-07-01T10:00:00.000Z',
    paidAt: null,
    ...overrides,
  }
}

// Fresh Response per call — a Response body can only be consumed once, and
// the polling flow re-fetches the same endpoint many times.
function fetchReturning(...payloads: Array<PublicOrderStatus | { notFound: true }>) {
  let call = 0
  return vi.fn(async () => {
    const payload = payloads[Math.min(call, payloads.length - 1)]
    call += 1
    if (payload && 'notFound' in payload) {
      return new Response(
        JSON.stringify({ error: { code: 'order_not_found', message: 'Заказ не найден' } }),
        { status: 404 },
      )
    }
    return new Response(JSON.stringify({ data: payload }), { status: 200 })
  })
}

describe('<OrderStatusView>', () => {
  beforeEach(() => {
    window.sessionStorage.clear()
  })

  it('shows the order number large and the meta rows after loading', async () => {
    vi.stubGlobal('fetch', fetchReturning(statusPayload()))
    render(<OrderStatusView orderNumber="XM-2026-00042" celebrate={false} />)

    expect(await screen.findByTestId('order-number')).toHaveTextContent('XM-2026-00042')
    expect(screen.getByTestId('order-status-label')).toHaveTextContent('Принят')
    expect(screen.getByTestId('order-total')).toHaveTextContent('3 399')
    expect(screen.getByTestId('order-date')).toHaveTextContent('01.07.2026')
  })

  it('renders the three timeline steps with the active one marked', async () => {
    vi.stubGlobal('fetch', fetchReturning(statusPayload({ paymentProvider: 'tbank' })))
    render(<OrderStatusView orderNumber="XM-2026-00042" celebrate={false} />)

    const timeline = await screen.findByTestId('order-timeline')
    const steps = timeline.querySelectorAll('li')
    expect(steps).toHaveLength(3)
    expect(steps[0]).toHaveTextContent('Создан')
    expect(steps[1]).toHaveTextContent('Ожидает оплаты')
    expect(steps[2]).toHaveTextContent('Оплачен')
    expect(steps[1]).toHaveAttribute('aria-current', 'step')
  })

  it('celebrate=true shows «Заказ принят!» with the what-happens-next block', async () => {
    vi.stubGlobal('fetch', fetchReturning(statusPayload()))
    render(<OrderStatusView orderNumber="XM-2026-00042" celebrate />)

    expect(await screen.findByRole('heading', { name: /заказ принят!/i })).toBeInTheDocument()
    expect(screen.getByText(/что дальше/i)).toBeInTheDocument()
  })

  it('manual + pending explains that a manager will call', async () => {
    vi.stubGlobal('fetch', fetchReturning(statusPayload()))
    render(<OrderStatusView orderNumber="XM-2026-00042" celebrate={false} />)

    expect(await screen.findByText(/менеджер свяжется/i)).toBeInTheDocument()
  })

  it('failed order shows the payment-error note', async () => {
    vi.stubGlobal(
      'fetch',
      fetchReturning(statusPayload({ status: 'failed', paymentProvider: 'tbank' })),
    )
    render(<OrderStatusView orderNumber="XM-2026-00042" celebrate={false} />)

    expect(await screen.findByTestId('order-status-label')).toHaveTextContent('Ошибка оплаты')
    expect(screen.getByText(/оплата не прошла/i)).toBeInTheDocument()
  })

  it('paid order shows the paid date', async () => {
    vi.stubGlobal(
      'fetch',
      fetchReturning(
        statusPayload({
          status: 'paid',
          paymentProvider: 'tbank',
          paidAt: '2026-07-02T08:30:00.000Z',
        }),
      ),
    )
    render(<OrderStatusView orderNumber="XM-2026-00042" celebrate={false} />)

    expect(await screen.findByTestId('order-status-label')).toHaveTextContent('Оплачен')
    expect(screen.getByTestId('order-paid-at')).toHaveTextContent('02.07.2026')
  })

  it('unknown order number shows «Заказ не найден» with a track link', async () => {
    vi.stubGlobal('fetch', fetchReturning({ notFound: true }))
    render(<OrderStatusView orderNumber="XM-0000-00000" celebrate={false} />)

    expect(await screen.findByText(/заказ не найден/i)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /отследить заказ/i })).toHaveAttribute(
      'href',
      '/orders/track',
    )
  })

  it('polls a pending tbank order every 5s and stops once it is paid', async () => {
    vi.useFakeTimers()
    const fetchMock = fetchReturning(
      statusPayload({ paymentProvider: 'tbank' }),
      statusPayload({
        paymentProvider: 'tbank',
        status: 'paid',
        paidAt: '2026-07-02T08:30:00.000Z',
      }),
    )
    vi.stubGlobal('fetch', fetchMock)
    render(<OrderStatusView orderNumber="XM-2026-00042" celebrate={false} />)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId('order-status-label')).toHaveTextContent('Ожидает оплаты')

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000)
    })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(screen.getByTestId('order-status-label')).toHaveTextContent('Оплачен')

    // Paid is terminal — the interval is torn down.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20000)
    })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('does not poll manual pending orders', async () => {
    vi.useFakeTimers()
    const fetchMock = fetchReturning(statusPayload())
    vi.stubGlobal('fetch', fetchMock)
    render(<OrderStatusView orderNumber="XM-2026-00042" celebrate={false} />)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0)
    })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30000)
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('gives up polling after 5 minutes', async () => {
    vi.useFakeTimers()
    const fetchMock = fetchReturning(statusPayload({ paymentProvider: 'tbank' }))
    vi.stubGlobal('fetch', fetchMock)
    render(<OrderStatusView orderNumber="XM-2026-00042" celebrate={false} />)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)

    // 5 минут поллинга — 60 запросов сверх первоначальной загрузки…
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5 * 60 * 1000)
    })
    expect(fetchMock).toHaveBeenCalledTimes(61)

    // …а дальше тишина.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60 * 1000)
    })
    expect(fetchMock).toHaveBeenCalledTimes(61)
  })

  it('sends the order secret with the status request', async () => {
    const fetchMock = fetchReturning(statusPayload())
    vi.stubGlobal('fetch', fetchMock)
    render(<OrderStatusView orderNumber="XM-2026-00042" celebrate={false} token="sec ret" />)
    await screen.findByTestId('order-status-label')
    expect(String((fetchMock.mock.calls[0] as unknown[])[0])).toContain(
      '/api/public/orders/XM-2026-00042/status?t=sec%20ret',
    )
  })

  it('shows the CDEK track number with a tracking link once it is assigned', async () => {
    vi.stubGlobal(
      'fetch',
      fetchReturning(
        statusPayload({
          status: 'paid',
          paidAt: '2026-07-02T08:30:00.000Z',
          shipment: {
            state: 'created',
            trackingNumber: '1234567890',
            trackingUrl: 'https://www.cdek.ru/ru/tracking?order_id=1234567890',
          },
        }),
      ),
    )
    render(<OrderStatusView orderNumber="XM-2026-00042" celebrate token="t" />)
    expect(await screen.findByTestId('order-track-number')).toHaveTextContent('1234567890')
    const link = screen.getByRole('link', { name: /Отследить на cdek\.ru/ })
    expect(link).toHaveAttribute('href', 'https://www.cdek.ru/ru/tracking?order_id=1234567890')
    expect(link).toHaveAttribute('target', '_blank')
  })

  it('shows download links for the materials of an order', async () => {
    vi.stubGlobal(
      'fetch',
      fetchReturning(
        statusPayload({
          status: 'paid',
          paymentProvider: 'tbank',
          paidAt: '2026-07-02T08:30:00.000Z',
          materials: [{ id: 'm1', title: 'Методичка «Химичка ОГЭ»', kind: 'file' }],
        }),
      ),
    )
    render(<OrderStatusView orderNumber="XM-2026-00042" celebrate={false} token="t" />)

    const link = await screen.findByRole('link', { name: /Методичка «Химичка ОГЭ»/ })
    expect(link.getAttribute('href')).toContain(
      '/api/public/orders/XM-2026-00042/materials/m1/download?t=t',
    )
  })

  it('shows no materials block when the list is empty or absent', async () => {
    vi.stubGlobal(
      'fetch',
      fetchReturning(statusPayload({ paymentProvider: 'tbank', materials: [] })),
    )
    render(<OrderStatusView orderNumber="XM-2026-00042" celebrate={false} token="t" />)
    await screen.findByTestId('order-status-label')
    expect(screen.queryByTestId('materials')).not.toBeInTheDocument()
  })

  it('keeps polling a paid order until CDEK assigns the track number', async () => {
    vi.useFakeTimers()
    const paid = { status: 'paid' as const, paidAt: '2026-07-02T08:30:00.000Z' }
    const fetchMock = fetchReturning(
      statusPayload({
        ...paid,
        shipment: { state: 'pending', trackingNumber: null, trackingUrl: null },
      }),
      statusPayload({
        ...paid,
        shipment: {
          state: 'created',
          trackingNumber: '1234567890',
          trackingUrl: 'https://www.cdek.ru/ru/tracking?order_id=1234567890',
        },
      }),
    )
    vi.stubGlobal('fetch', fetchMock)
    render(<OrderStatusView orderNumber="XM-2026-00042" celebrate={false} token="t" />)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(screen.getByTestId('order-track-pending')).toBeInTheDocument()

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000)
    })
    expect(screen.getByTestId('order-track-number')).toHaveTextContent('1234567890')

    await act(async () => {
      await vi.advanceTimersByTimeAsync(20000)
    })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('tells the buyer the payment did not go through after a failed return from the bank', async () => {
    vi.stubGlobal('fetch', fetchReturning(statusPayload({ paymentProvider: 'tbank' })))
    render(<OrderStatusView orderNumber="XM-2026-00042" celebrate={false} paymentFailed />)
    expect(await screen.findByTestId('order-payment-failed')).toHaveTextContent(/оплата не прошла/i)
  })

  it('does not promise emails or SMS in the not-found copy', async () => {
    vi.stubGlobal('fetch', fetchReturning({ notFound: true }))
    render(<OrderStatusView orderNumber="XM-2026-00404" celebrate={false} />)
    await screen.findByText('Заказ не найден')
    expect(screen.queryByText(/письме|SMS/)).toBeNull()
  })

  it('reads the order secret from the URL fragment', async () => {
    window.history.replaceState(null, '', '/order/XM-2026-00042?new=1#t=frag123')
    const fetchMock = fetchReturning(statusPayload())
    vi.stubGlobal('fetch', fetchMock)
    render(<OrderStatusView orderNumber="XM-2026-00042" celebrate />)
    await screen.findByTestId('order-status-label')
    expect(String((fetchMock.mock.calls[0] as unknown[])[0])).toContain('status?t=frag123')
    window.history.replaceState(null, '', '/')
  })
  it('Яндекс Пэй: опрашивает статус как онлайн-оплату и показывает «Оплатить»', async () => {
    vi.useFakeTimers()
    const fetchMock = fetchReturning(
      statusPayload({ paymentProvider: 'yandex_pay', paymentUrl: 'https://pay.ya.ru/l/abc' }),
      statusPayload({
        paymentProvider: 'yandex_pay',
        status: 'paid',
        paidAt: '2026-10-24T12:00:00.000Z',
      }),
    )
    vi.stubGlobal('fetch', fetchMock)
    render(<OrderStatusView orderNumber="XM-2026-00042" celebrate={false} token="tok123" />)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(screen.getByTestId('order-pay-link')).toHaveAttribute('href', 'https://pay.ya.ru/l/abc')
    expect(screen.getByText(/Ожидаем подтверждение оплаты/)).toBeInTheDocument()
    expect(screen.queryByText(/Менеджер свяжется/)).not.toBeInTheDocument()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000)
    })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(screen.getByTestId('order-status-label')).toHaveTextContent('Оплачен')
    expect(screen.queryByTestId('order-pay-link')).toBeNull()
  })

  it('CloudPayments: опрашивает статус как онлайн-оплату и показывает «Оплатить»', async () => {
    vi.useFakeTimers()
    const fetchMock = fetchReturning(
      statusPayload({
        paymentProvider: 'cloudpayments',
        paymentUrl: 'https://orders.cloudpayments.ru/d/gASGZ',
      }),
      statusPayload({
        paymentProvider: 'cloudpayments',
        status: 'paid',
        paidAt: '2026-10-27T12:00:00.000Z',
      }),
    )
    vi.stubGlobal('fetch', fetchMock)
    render(<OrderStatusView orderNumber="XM-2026-00042" celebrate={false} token="tok123" />)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(screen.getByTestId('order-pay-link')).toHaveAttribute(
      'href',
      'https://orders.cloudpayments.ru/d/gASGZ',
    )
    expect(screen.getByText(/Ожидаем подтверждение оплаты/)).toBeInTheDocument()
    expect(screen.queryByText(/Менеджер свяжется/)).not.toBeInTheDocument()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000)
    })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(screen.getByTestId('order-status-label')).toHaveTextContent('Оплачен')
    expect(screen.queryByTestId('order-pay-link')).toBeNull()
  })

  it('ссылку не на https кнопкой не показывает', async () => {
    vi.stubGlobal(
      'fetch',
      fetchReturning(
        statusPayload({ paymentProvider: 'yandex_pay', paymentUrl: 'javascript:alert(1)' }),
      ),
    )
    render(<OrderStatusView orderNumber="XM-2026-00042" celebrate={false} token="tok123" />)
    await screen.findByTestId('order-status-label')
    expect(screen.queryByTestId('order-pay-link')).toBeNull()
  })

  it('возврат с неудачной оплатой при ссылке Яндекса — предлагает оплатить ещё раз', async () => {
    vi.stubGlobal(
      'fetch',
      fetchReturning(
        statusPayload({ paymentProvider: 'yandex_pay', paymentUrl: 'https://pay.ya.ru/l/abc' }),
      ),
    )
    render(
      <OrderStatusView
        orderNumber="XM-2026-00042"
        celebrate={false}
        token="tok123"
        paymentFailed
      />,
    )
    expect(await screen.findByTestId('order-payment-failed')).toHaveTextContent(
      /нажмите «Оплатить»/,
    )
  })
})

describe('<OrderStatusView>: покупка для Метрики', () => {
  type W = Window & { ym?: unknown; dataLayer?: unknown[] }
  const w = window as W

  // Пакеты ecommerce без служебных { ecommerce: null } — сброса перед каждым событием.
  function packages(): unknown[] {
    return (w.dataLayer ?? []).filter((e) => (e as { ecommerce: unknown }).ecommerce !== null)
  }
  const products = [{ id: 'p1', name: 'Набор А', price: 1000, quantity: 3 }]

  beforeEach(() => {
    window.localStorage.clear()
    w.ym = vi.fn()
    w.dataLayer = []
    setMetrikaCounterId('777')
    rememberPendingPurchase('XM-2026-00042', products)
  })
  afterEach(() => {
    setMetrikaCounterId(null)
    delete w.ym
    delete w.dataLayer
  })

  it('шлёт purchase с номером, суммой заказа и товарами; при перезагрузке не повторяет', async () => {
    vi.stubGlobal('fetch', fetchReturning(statusPayload({ totalRub: 3399 })))
    const first = render(<OrderStatusView orderNumber="XM-2026-00042" celebrate />)
    await screen.findByTestId('order-status-label')

    expect(packages()).toEqual([
      {
        ecommerce: {
          currencyCode: 'RUB',
          purchase: { actionField: { id: 'XM-2026-00042', revenue: 3399 }, products },
        },
      },
    ])
    expect(w.ym).toHaveBeenCalledWith('777', 'reachGoal', 'purchase', {
      order_price: 3399,
      currency: 'RUB',
    })

    // «Перезагрузка» страницы: компонент монтируется заново, снимок снова на месте.
    first.unmount()
    rememberPendingPurchase('XM-2026-00042', products)
    render(<OrderStatusView orderNumber="XM-2026-00042" celebrate />)
    await screen.findByTestId('order-status-label')
    // Покупка уходит эффектом после отрисовки статуса — на медленном CI позже метки.
    await waitFor(() => expect(packages()).toHaveLength(1))
    expect(w.ym).toHaveBeenCalledTimes(1)
  })

  it('не шлёт покупку без ?new=1 (обычный просмотр статуса)', async () => {
    vi.stubGlobal('fetch', fetchReturning(statusPayload()))
    render(<OrderStatusView orderNumber="XM-2026-00042" celebrate={false} />)
    await screen.findByTestId('order-status-label')
    expect(packages()).toEqual([])
    expect(w.ym).not.toHaveBeenCalled()
  })

  it.each(['failed', 'cancelled'] as const)(
    'не шлёт покупку по заказу в статусе %s и удаляет снимок',
    async (status) => {
      vi.stubGlobal('fetch', fetchReturning(statusPayload({ status })))
      render(<OrderStatusView orderNumber="XM-2026-00042" celebrate />)
      await screen.findByTestId('order-status-label')
      expect(packages()).toEqual([])
      expect(w.ym).not.toHaveBeenCalled()
      expect(window.localStorage.getItem('ximi4ka-metrika-purchase:XM-2026-00042')).toBeNull()
    },
  )

  it('Т-Касса: pending (оплата не подтверждена) — покупка не уходит', async () => {
    vi.stubGlobal('fetch', fetchReturning(statusPayload({ paymentProvider: 'tbank' })))
    render(<OrderStatusView orderNumber="XM-2026-00042" celebrate />)
    await screen.findByTestId('order-status-label')
    expect(packages()).toEqual([])
    expect(w.ym).not.toHaveBeenCalled()
  })

  it('Т-Касса: pending → paid во время поллинга — покупка уходит один раз', async () => {
    vi.useFakeTimers()
    vi.stubGlobal(
      'fetch',
      fetchReturning(
        statusPayload({ paymentProvider: 'tbank', totalRub: 3399 }),
        statusPayload({
          paymentProvider: 'tbank',
          totalRub: 3399,
          status: 'paid',
          paidAt: '2026-07-01T10:01:00.000Z',
        }),
      ),
    )
    render(<OrderStatusView orderNumber="XM-2026-00042" celebrate />)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(packages()).toEqual([])

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000)
    })
    expect(packages()).toHaveLength(1)
    expect(w.ym).toHaveBeenCalledTimes(1)
    expect(w.ym).toHaveBeenCalledWith('777', 'reachGoal', 'purchase', {
      order_price: 3399,
      currency: 'RUB',
    })

    await act(async () => {
      await vi.advanceTimersByTimeAsync(20000)
    })
    expect(packages()).toHaveLength(1)
    expect(w.ym).toHaveBeenCalledTimes(1)
  })

  it('Т-Касса: заказ уже оплачен при загрузке — покупка уходит', async () => {
    vi.stubGlobal(
      'fetch',
      fetchReturning(
        statusPayload({
          paymentProvider: 'tbank',
          status: 'paid',
          paidAt: '2026-07-01T10:01:00.000Z',
        }),
      ),
    )
    render(<OrderStatusView orderNumber="XM-2026-00042" celebrate />)
    await screen.findByTestId('order-status-label')
    // Покупка уходит эффектом после отрисовки статуса — на медленном CI позже метки.
    await waitFor(() => expect(packages()).toHaveLength(1))
  })

  it('возврат из банка ?payment=failed: покупка не уходит, снимок остаётся для повторной оплаты', async () => {
    vi.stubGlobal('fetch', fetchReturning(statusPayload({ paymentProvider: 'tbank' })))
    render(<OrderStatusView orderNumber="XM-2026-00042" celebrate={false} paymentFailed />)
    await screen.findByTestId('order-payment-failed')
    expect(packages()).toEqual([])
    expect(w.ym).not.toHaveBeenCalled()
    expect(window.localStorage.getItem('ximi4ka-metrika-purchase:XM-2026-00042')).not.toBeNull()
  })

  it('без счётчика Метрики страница работает, событий нет', async () => {
    setMetrikaCounterId(null)
    vi.stubGlobal('fetch', fetchReturning(statusPayload()))
    render(<OrderStatusView orderNumber="XM-2026-00042" celebrate />)
    await screen.findByTestId('order-status-label')
    expect(packages()).toEqual([])
  })
  it('Яндекс Пэй: заказ ещё ждёт оплаты — покупка не уходит', async () => {
    vi.stubGlobal('fetch', fetchReturning(statusPayload({ paymentProvider: 'yandex_pay' })))
    render(<OrderStatusView orderNumber="XM-2026-00042" celebrate />)
    await screen.findByTestId('order-status-label')
    expect(packages()).toEqual([])
    expect(w.ym).not.toHaveBeenCalled()
  })

  it('Яндекс Пэй: заказ уже оплачен при загрузке — покупка уходит', async () => {
    vi.stubGlobal(
      'fetch',
      fetchReturning(
        statusPayload({
          paymentProvider: 'yandex_pay',
          status: 'paid',
          paidAt: '2026-10-24T12:00:00.000Z',
        }),
      ),
    )
    render(<OrderStatusView orderNumber="XM-2026-00042" celebrate />)
    await screen.findByTestId('order-status-label')
    // Покупка уходит эффектом после отрисовки статуса — на медленном CI позже метки.
    await waitFor(() => expect(packages()).toHaveLength(1))
  })
})

describe('<OrderStatusView>: рулетка', () => {
  const reel: RouletteReelCard[] = Array.from({ length: 50 }, (_, i) => ({
    slug: `r-${i}`,
    name: i === 44 ? 'Мини-химичка' : `Реактив ${i}`,
    imageUrl: null,
    tier: i === 44 ? 'epic' : 'common',
  }))
  const SPUN: PublicOrderSpin = {
    status: 'spun',
    reel,
    winIndex: 44,
    prize: reel[44],
    spunBy: 'customer',
  }
  const paid = (spin: PublicOrderSpin | null | undefined) =>
    statusPayload({
      status: 'paid',
      paymentProvider: 'tbank',
      paidAt: '2026-12-01T10:00:00.000Z',
      ...(spin === undefined ? {} : { spin }),
    })

  // GET статуса отдаёт payloads по очереди, POST спина — spinResult.
  function routedFetch(statusPayloads: PublicOrderStatus[], spinResult: PublicOrderSpin = SPUN) {
    let statusCall = 0
    return vi.fn(async (url: string | URL, init?: RequestInit) => {
      if (String(url).includes('/spin')) {
        expect(init?.method).toBe('POST')
        return new Response(JSON.stringify({ data: spinResult }), { status: 200 })
      }
      const payload = statusPayloads[Math.min(statusCall, statusPayloads.length - 1)]
      statusCall += 1
      return new Response(JSON.stringify({ data: payload }), { status: 200 })
    })
  }
  const statusCalls = (fetchMock: ReturnType<typeof routedFetch>) =>
    fetchMock.mock.calls.filter(([url]) => String(url).includes('/status')).length

  it('оплаченный заказ со спином и секретом — блок рулетки с кнопкой', async () => {
    vi.stubGlobal('fetch', routedFetch([paid({ status: 'pending' })]))
    render(<OrderStatusView orderNumber="XM-2026-00042" celebrate token="tok" />)

    expect(await screen.findByRole('heading', { name: /новогодняя рулетка/i })).toBeInTheDocument()
    expect(screen.getByTestId('roulette-spin')).toBeEnabled()
  })

  it('без спина (null или нет поля) — блока нет', async () => {
    vi.stubGlobal('fetch', routedFetch([paid(null)]))
    render(<OrderStatusView orderNumber="XM-2026-00042" celebrate={false} token="tok" />)
    await screen.findByTestId('order-status-label')
    expect(screen.queryByRole('heading', { name: /новогодняя рулетка/i })).not.toBeInTheDocument()
  })

  it('без секрета в адресе — блока нет, даже если api что-то прислал', async () => {
    vi.stubGlobal('fetch', routedFetch([paid({ status: 'pending' })]))
    render(<OrderStatusView orderNumber="XM-2026-00042" celebrate={false} />)
    await screen.findByTestId('order-status-label')
    expect(screen.queryByRole('heading', { name: /новогодняя рулетка/i })).not.toBeInTheDocument()
  })

  it('оплата ещё не подтверждена — блока нет', async () => {
    vi.stubGlobal(
      'fetch',
      routedFetch([statusPayload({ paymentProvider: 'tbank', spin: { status: 'pending' } })]),
    )
    render(<OrderStatusView orderNumber="XM-2026-00042" celebrate={false} token="tok" />)
    await screen.findByTestId('order-status-label')
    expect(screen.queryByRole('heading', { name: /новогодняя рулетка/i })).not.toBeInTheDocument()
  })

  it('после спина статус запрашивается заново, выигрыш остаётся на странице', async () => {
    const fetchMock = routedFetch([paid({ status: 'pending' }), paid(SPUN)])
    vi.stubGlobal('fetch', fetchMock)
    render(<OrderStatusView orderNumber="XM-2026-00042" celebrate token="tok" />)

    fireEvent.click(await screen.findByTestId('roulette-spin'))

    expect(await screen.findByTestId('roulette-win')).toHaveTextContent('Мини-химичка')
    await waitFor(() => expect(statusCalls(fetchMock)).toBe(2))
    const spinCall = fetchMock.mock.calls.find(([url]) => String(url).includes('/spin'))
    expect(String(spinCall?.[0])).toContain('/api/public/orders/XM-2026-00042/spin?t=tok')
    expect(screen.getByTestId('roulette-win')).toHaveTextContent('эпический')
  })

  it('спин уже выполнен при загрузке — сразу выигрыш, без запроса спина', async () => {
    const fetchMock = routedFetch([paid({ ...SPUN, spunBy: 'auto' })])
    vi.stubGlobal('fetch', fetchMock)
    render(<OrderStatusView orderNumber="XM-2026-00042" celebrate={false} token="tok" />)

    expect(await screen.findByTestId('roulette-win')).toHaveTextContent('Мини-химичка')
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/spin'))).toBe(false)
  })
})
