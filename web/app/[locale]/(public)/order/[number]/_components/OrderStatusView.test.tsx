import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import type { PublicOrderStatus } from '@ximi4ka-shop/shared'
import { OrderStatusView } from './OrderStatusView'
import { rememberPendingPurchase, setMetrikaCounterId } from '@/lib/metrika'
import { rememberRouletteOutcome } from '@/lib/rouletteOutcome'
import { recallOrderToken, rememberOrderToken } from '@/lib/orderToken'

// Рулетка без прокрутки: результат сразу после ответа спина (R9 — LazyMotion настоящий).
vi.mock('framer-motion', async (importOriginal) => ({
  ...(await importOriginal<typeof import('framer-motion')>()),
  useReducedMotion: () => true,
}))

// Секреты заказов, запомненные прошлыми тестами (lib/orderToken.ts), не должны
// подставляться в запросы следующих.
beforeEach(() => {
  for (const key of Object.keys(window.localStorage)) {
    if (key.startsWith('ximi4ka-order-token:')) window.localStorage.removeItem(key)
  }
})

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

  it('после чекаута с призом — одна строка «🎰 Приз рулетки «X» поедет с заказом»', async () => {
    vi.stubGlobal('fetch', fetchReturning(statusPayload()))
    rememberRouletteOutcome('XM-2026-00042', 'applied', 'Три кислоты')
    render(<OrderStatusView orderNumber="XM-2026-00042" celebrate />)

    const line = await screen.findByTestId('order-roulette-outcome')
    expect(line).toHaveTextContent('🎰 Приз рулетки «Три кислоты» поедет с заказом')
    expect(screen.getAllByTestId('order-roulette-outcome')).toHaveLength(1)
    expect(line.className).toContain('rounded-[var(--x-radius-card)]')
    expect(line.className).not.toMatch(/lj-|#[0-9a-f]{3,6}\b|rounded-\[\d/)
  })

  it('phone_used — «Приз рулетки не добавлен: на этот номер уже оформлен заказ с призом»', async () => {
    vi.stubGlobal('fetch', fetchReturning(statusPayload()))
    rememberRouletteOutcome('XM-2026-00042', 'phone_used', 'Три кислоты')
    render(<OrderStatusView orderNumber="XM-2026-00042" celebrate />)

    expect(await screen.findByTestId('order-roulette-outcome')).toHaveTextContent(
      'Приз рулетки не добавлен: на этот номер уже оформлен заказ с призом',
    )
  })

  it('below_threshold, нет записи или не с чекаута (без ?new=1) — строки нет', async () => {
    vi.stubGlobal('fetch', fetchReturning(statusPayload()))
    rememberRouletteOutcome('XM-2026-00042', 'below_threshold', null)
    const first = render(<OrderStatusView orderNumber="XM-2026-00042" celebrate />)
    await screen.findByTestId('order-status-label')
    expect(screen.queryByTestId('order-roulette-outcome')).not.toBeInTheDocument()
    first.unmount()

    rememberRouletteOutcome('XM-2026-00042', 'applied', 'Три кислоты')
    render(<OrderStatusView orderNumber="XM-2026-00042" celebrate={false} />)
    await screen.findByTestId('order-status-label')
    expect(screen.queryByTestId('order-roulette-outcome')).not.toBeInTheDocument()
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

  // Вернулся с формы (?new=1), а подтверждения за 5 минут так и нет — кнопка «Оплатить»
  // появляется, страница не ждёт вечно.
  it('после 5 минут ожидания подтверждения показывает «Оплатить»', async () => {
    vi.useFakeTimers()
    const fetchMock = fetchReturning(statusPayload({ paymentProvider: 'tbank' }))
    vi.stubGlobal('fetch', fetchMock)
    render(<OrderStatusView orderNumber="XM-2026-00042" celebrate token="tok123" />)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(screen.queryByTestId('order-retry-pay')).toBeNull()

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5 * 60 * 1000 + 5000)
    })
    expect(screen.getByTestId('order-retry-pay')).toBeInTheDocument()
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

  it('reads the order secret from the URL fragment and remembers it in this browser', async () => {
    window.history.replaceState(null, '', '/order/XM-2026-00042?new=1#t=frag123')
    const fetchMock = fetchReturning(statusPayload())
    vi.stubGlobal('fetch', fetchMock)
    render(<OrderStatusView orderNumber="XM-2026-00042" celebrate />)
    await screen.findByTestId('order-status-label')
    expect(String((fetchMock.mock.calls[0] as unknown[])[0])).toContain('status?t=frag123')
    expect(recallOrderToken('XM-2026-00042')).toBe('frag123')
    window.history.replaceState(null, '', '/')
  })

  it('без секрета в адресе берёт запомненный при оформлении (старый /success, «Отследить заказ»)', async () => {
    rememberOrderToken('XM-2026-00042', 'stored42')
    const fetchMock = fetchReturning(statusPayload())
    vi.stubGlobal('fetch', fetchMock)
    render(<OrderStatusView orderNumber="XM-2026-00042" celebrate />)
    await screen.findByTestId('order-status-label')
    expect(String((fetchMock.mock.calls[0] as unknown[])[0])).toContain('status?t=stored42')
  })

  it('чужой заказ без секрета: только статус — без суммы и дат, с подсказкой про ссылку', async () => {
    const fetchMock = fetchReturning({ orderNumber: 'XM-2026-00042', status: 'pending' })
    vi.stubGlobal('fetch', fetchMock)
    render(<OrderStatusView orderNumber="XM-2026-00042" celebrate={false} />)

    expect(await screen.findByTestId('order-status-label')).toHaveTextContent('Принят')
    expect(String((fetchMock.mock.calls[0] as unknown[])[0])).not.toContain('?t=')
    expect(screen.queryByTestId('order-total')).not.toBeInTheDocument()
    expect(screen.queryByTestId('order-date')).not.toBeInTheDocument()
    expect(screen.queryByTestId('order-paid-at')).not.toBeInTheDocument()
    expect(screen.queryByTestId('order-retry-pay')).not.toBeInTheDocument()
    expect(screen.getByTestId('order-details-hidden')).toHaveTextContent(/по ссылке на заказ/)
    const steps = screen.getByTestId('order-timeline').querySelectorAll('li')
    expect(steps[1]).toHaveTextContent('Принят')
  })

  it('с секретом подсказки про скрытые подробности нет', async () => {
    vi.stubGlobal('fetch', fetchReturning(statusPayload()))
    render(<OrderStatusView orderNumber="XM-2026-00042" celebrate={false} token="tok123" />)
    await screen.findByTestId('order-total')
    expect(screen.queryByTestId('order-details-hidden')).not.toBeInTheDocument()
  })
  it('Яндекс Пэй: опрашивает статус как онлайн-оплату и показывает «Оплатить»', async () => {
    vi.useFakeTimers()
    const fetchMock = fetchReturning(
      statusPayload({ paymentProvider: 'yandex_pay', paymentOptions: ['tbank', 'yandex_split'] }),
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
    expect(screen.getByTestId('order-retry-pay')).toBeInTheDocument()
    expect(screen.getByText(/Ждём оплату/)).toBeInTheDocument()
    expect(screen.queryByText(/Менеджер свяжется/)).not.toBeInTheDocument()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000)
    })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(screen.getByTestId('order-status-label')).toHaveTextContent('Оплачен')
    expect(screen.queryByTestId('order-retry-pay')).toBeNull()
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
        statusPayload({ paymentProvider: 'cloudpayments', paymentUrl: 'javascript:alert(1)' }),
      ),
    )
    render(<OrderStatusView orderNumber="XM-2026-00042" celebrate={false} token="tok123" />)
    await screen.findByTestId('order-status-label')
    expect(screen.queryByTestId('order-pay-link')).toBeNull()
  })

  it('возврат с неудачной оплатой Яндекса — предлагает оплатить ещё раз', async () => {
    vi.stubGlobal('fetch', fetchReturning(statusPayload({ paymentProvider: 'yandex_pay' })))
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

// Т-Касса: покупатель отменил оплату на форме банка — заказ можно оплатить ещё раз.
describe('<OrderStatusView>: повторная оплата Т-Кассы', () => {
  const PAY_URL = 'https://securepay.tinkoff.ru/new/abc'

  // GET статуса отдаёт по очереди statuses; POST /pay — payResponse.
  function bankFetch(
    statuses: PublicOrderStatus[],
    payResponse: { status: number; body: unknown } = {
      status: 200,
      body: { data: { paymentUrl: PAY_URL } },
    },
  ) {
    let call = 0
    return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'POST') {
        return new Response(JSON.stringify(payResponse.body), { status: payResponse.status })
      }
      const payload = statuses[Math.min(call, statuses.length - 1)]
      call += 1
      return new Response(JSON.stringify({ data: payload }), { status: 200 })
    })
  }

  beforeEach(() => {
    window.sessionStorage.clear()
  })

  it('заказ «не оплачен» с секретом — кнопка «Оплатить» ведёт на новую форму банка', async () => {
    const fetchMock = bankFetch([statusPayload({ status: 'failed', paymentProvider: 'tbank' })])
    vi.stubGlobal('fetch', fetchMock)
    const navigate = vi.fn()
    render(
      <OrderStatusView
        orderNumber="XM-2026-00042"
        celebrate={false}
        token="tok123"
        paymentFailed
        onNavigateToPayment={navigate}
      />,
    )

    const button = await screen.findByTestId('order-retry-pay')
    expect(screen.getByText(/нажмите «Оплатить»/)).toBeInTheDocument()
    await act(async () => {
      button.click()
    })

    await waitFor(() => expect(navigate).toHaveBeenCalledWith(PAY_URL))
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST')!
    expect(String(post[0])).toContain('/api/public/orders/XM-2026-00042/pay')
    expect(JSON.parse(post[1]!.body as string)).toEqual({ t: 'tok123' })
  })

  it('pending после возврата по FailURL — тоже кнопка', async () => {
    vi.stubGlobal('fetch', bankFetch([statusPayload({ paymentProvider: 'tbank' })]))
    render(
      <OrderStatusView
        orderNumber="XM-2026-00042"
        celebrate={false}
        token="tok123"
        paymentFailed
      />,
    )
    expect(await screen.findByTestId('order-retry-pay')).toBeInTheDocument()
    expect(screen.getByTestId('order-payment-failed')).toHaveTextContent(/нажмите «Оплатить»/)
  })

  it('без секрета заказа кнопки нет — прежний текст', async () => {
    vi.stubGlobal(
      'fetch',
      bankFetch([statusPayload({ status: 'failed', paymentProvider: 'tbank' })]),
    )
    render(<OrderStatusView orderNumber="XM-2026-00042" celebrate={false} />)
    await screen.findByTestId('order-status-label')
    expect(screen.queryByTestId('order-retry-pay')).toBeNull()
    expect(screen.getByText(/напишите нам/)).toBeInTheDocument()
  })

  it('возврат с формы банка после оплаты (?new=1) — кнопки нет, ждём подтверждение', async () => {
    vi.stubGlobal('fetch', bankFetch([statusPayload({ paymentProvider: 'tbank' })]))
    render(<OrderStatusView orderNumber="XM-2026-00042" celebrate token="tok123" />)
    await screen.findByTestId('order-status-label')
    expect(screen.queryByTestId('order-retry-pay')).toBeNull()
  })

  it('Init в банке при оформлении не прошёл (?new=1, платежа нет) — кнопка есть', async () => {
    vi.stubGlobal(
      'fetch',
      bankFetch([statusPayload({ paymentProvider: 'tbank', paymentStarted: false })]),
    )
    render(<OrderStatusView orderNumber="XM-2026-00042" celebrate token="tok123" />)
    expect(await screen.findByTestId('order-retry-pay')).toBeInTheDocument()
  })

  it('повторная оплата прошла, заказ ещё failed до вебхука — опрашиваем до paid', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    vi.stubGlobal(
      'fetch',
      bankFetch([
        statusPayload({ status: 'failed', paymentProvider: 'tbank' }),
        statusPayload({ status: 'paid', paymentProvider: 'tbank', paidAt: '2026-07-01T10:05:00Z' }),
      ]),
    )
    render(<OrderStatusView orderNumber="XM-2026-00042" celebrate token="tok123" />)
    await screen.findByText(/ожидаем подтверждение оплаты/i)
    expect(screen.queryByTestId('order-retry-pay')).toBeNull()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000)
    })
    expect(await screen.findByTestId('order-paid-at')).toBeInTheDocument()
  })

  it('банк говорит «уже оплачен» — показываем свежий статус', async () => {
    vi.stubGlobal(
      'fetch',
      bankFetch(
        [
          statusPayload({ status: 'failed', paymentProvider: 'tbank' }),
          statusPayload({
            status: 'paid',
            paymentProvider: 'tbank',
            paidAt: '2026-07-01T10:05:00Z',
          }),
        ],
        { status: 409, body: { error: { code: 'already_paid', message: 'Заказ уже оплачен' } } },
      ),
    )
    const navigate = vi.fn()
    render(
      <OrderStatusView
        orderNumber="XM-2026-00042"
        celebrate={false}
        token="tok123"
        onNavigateToPayment={navigate}
      />,
    )
    const button = await screen.findByTestId('order-retry-pay')
    await act(async () => {
      button.click()
    })
    expect(await screen.findByTestId('order-paid-at')).toBeInTheDocument()
    expect(navigate).not.toHaveBeenCalled()
  })

  it('банк недоступен — сообщение об ошибке, кнопка остаётся', async () => {
    vi.stubGlobal(
      'fetch',
      bankFetch([statusPayload({ status: 'failed', paymentProvider: 'tbank' })], {
        status: 503,
        body: { error: { code: 'payment_unavailable', message: 'x' } },
      }),
    )
    render(<OrderStatusView orderNumber="XM-2026-00042" celebrate={false} token="tok123" />)
    const button = await screen.findByTestId('order-retry-pay')
    await act(async () => {
      button.click()
    })
    expect(await screen.findByTestId('order-retry-error')).toHaveTextContent(/не получилось/i)
    expect(screen.getByTestId('order-retry-pay')).not.toBeDisabled()
  })
})

// Смена способа оплаты: на странице неоплаченного заказа — Т-Касса или Сплит.
describe('<OrderStatusView>: выбор способа оплаты', () => {
  const SPLIT_URL = 'https://pay.yandex.ru/l/split'

  function payFetch(
    status: PublicOrderStatus,
    payResponse: { status: number; body: unknown } = {
      status: 200,
      body: { data: { paymentUrl: SPLIT_URL } },
    },
  ) {
    return vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) =>
      init?.method === 'POST'
        ? new Response(JSON.stringify(payResponse.body), { status: payResponse.status })
        : new Response(JSON.stringify({ data: status }), { status: 200 }),
    )
  }

  it('два способа — выбор; по умолчанию способ заказа, переключение уходит в POST', async () => {
    const fetchMock = payFetch(
      statusPayload({
        status: 'failed',
        paymentProvider: 'tbank',
        paymentOptions: ['tbank', 'yandex_split'],
      }),
    )
    vi.stubGlobal('fetch', fetchMock)
    const navigate = vi.fn()
    render(
      <OrderStatusView
        orderNumber="XM-2026-00042"
        celebrate={false}
        token="tok123"
        onNavigateToPayment={navigate}
      />,
    )

    const card = await screen.findByTestId('order-pay-method-tbank')
    const split = screen.getByTestId('order-pay-method-yandex_split')
    expect(screen.getByRole('radiogroup', { name: 'Способ оплаты' })).toBeInTheDocument()
    expect(card).toHaveAttribute('aria-checked', 'true')
    expect(split).toHaveAttribute('aria-checked', 'false')
    expect(card).toHaveTextContent('Картой или СБП')
    expect(split).toHaveTextContent('Сплит — частями')

    await act(async () => {
      split.click()
    })
    expect(split).toHaveAttribute('aria-checked', 'true')
    await act(async () => {
      screen.getByTestId('order-retry-pay').click()
    })

    await waitFor(() => expect(navigate).toHaveBeenCalledWith(SPLIT_URL))
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST')!
    expect(JSON.parse(post[1]!.body as string)).toEqual({ t: 'tok123', method: 'yandex_split' })
  })

  it('заказ Сплита — по умолчанию выбран Сплит', async () => {
    vi.stubGlobal(
      'fetch',
      payFetch(
        statusPayload({ paymentProvider: 'yandex_pay', paymentOptions: ['tbank', 'yandex_split'] }),
      ),
    )
    render(<OrderStatusView orderNumber="XM-2026-00042" celebrate={false} token="tok123" />)
    expect(await screen.findByTestId('order-pay-method-yandex_split')).toHaveAttribute(
      'aria-checked',
      'true',
    )
  })

  it('один способ — выбора нет, POST без method', async () => {
    const fetchMock = payFetch(
      statusPayload({ status: 'failed', paymentProvider: 'tbank', paymentOptions: ['tbank'] }),
    )
    vi.stubGlobal('fetch', fetchMock)
    const navigate = vi.fn()
    render(
      <OrderStatusView
        orderNumber="XM-2026-00042"
        celebrate={false}
        token="tok123"
        onNavigateToPayment={navigate}
      />,
    )
    const button = await screen.findByTestId('order-retry-pay')
    expect(screen.queryByTestId('order-pay-method')).toBeNull()
    await act(async () => {
      button.click()
    })
    await waitFor(() => expect(navigate).toHaveBeenCalled())
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST')!
    expect(JSON.parse(post[1]!.body as string)).toEqual({ t: 'tok123' })
  })

  it('по старой форме идёт списание — объясняем, что нужно дождаться', async () => {
    vi.stubGlobal(
      'fetch',
      payFetch(
        statusPayload({ paymentProvider: 'tbank', paymentOptions: ['tbank', 'yandex_split'] }),
        {
          status: 409,
          body: { error: { code: 'payment_in_progress', message: 'x' } },
        },
      ),
    )
    render(<OrderStatusView orderNumber="XM-2026-00042" celebrate={false} token="tok123" />)
    const split = await screen.findByTestId('order-pay-method-yandex_split')
    await act(async () => {
      split.click()
    })
    await act(async () => {
      screen.getByTestId('order-retry-pay').click()
    })
    expect(await screen.findByTestId('order-retry-error')).toHaveTextContent(
      /прошлой форме ещё идёт/,
    )
  })

  it('возврат после оплаты Сплитом (?new=1) — ни выбора, ни кнопки, ждём подтверждение', async () => {
    vi.stubGlobal(
      'fetch',
      payFetch(
        statusPayload({
          paymentProvider: 'yandex_pay',
          paymentStarted: true,
          paymentOptions: ['tbank', 'yandex_split'],
        }),
      ),
    )
    render(<OrderStatusView orderNumber="XM-2026-00042" celebrate token="tok123" />)
    expect(await screen.findByText(/Ожидаем подтверждение оплаты/)).toBeInTheDocument()
    expect(screen.queryByTestId('order-retry-pay')).toBeNull()
    expect(screen.queryByTestId('order-pay-method')).toBeNull()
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
      // снимок удаляет эффект после отрисовки статуса — под нагрузкой CI он может
      // отработать позже, чем findByTestId: ждём, а не проверяем мгновенно
      await waitFor(() =>
        expect(window.localStorage.getItem('ximi4ka-metrika-purchase:XM-2026-00042')).toBeNull(),
      )
    },
  )

  it('Т-Касса: failed, но можно оплатить ещё раз — снимок остаётся для покупки после оплаты', async () => {
    vi.stubGlobal(
      'fetch',
      fetchReturning(statusPayload({ status: 'failed', paymentProvider: 'tbank' })),
    )
    render(<OrderStatusView orderNumber="XM-2026-00042" celebrate={false} token="tok123" />)
    await screen.findByTestId('order-retry-pay')
    expect(packages()).toEqual([])
    expect(window.localStorage.getItem('ximi4ka-metrika-purchase:XM-2026-00042')).not.toBeNull()
  })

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
