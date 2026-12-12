import { describe, expect, it } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import type { PartnerReport } from '@ximi4ka-shop/shared/types/promo'
import { PartnersReport } from './PartnersReport'

const period = { preset: 'month' as const, from: '2026-11-13', to: '2026-12-12' }

function report(overrides: Partial<PartnerReport['codes'][number]> = {}): PartnerReport {
  return {
    from: period.from,
    to: period.to,
    codes: [
      {
        code: 'MARKOVC',
        orders: [],
        rewardRub: 0,
        discountRub: 0,
        lifetimeRewardRub: 0,
        pendingOrders: 0,
        ...overrides,
      },
    ],
  }
}

describe('<PartnersReport>', () => {
  it('показывает сумму к выплате и заказы со ссылками', () => {
    render(
      <PartnersReport
        period={period}
        report={report({
          orders: [
            {
              id: 'o1',
              orderNumber: 'XM-2026-00300',
              status: 'paid',
              paidAt: '2026-12-10T09:00:00.000Z',
              totalRub: 14170,
              promoDiscountRub: 800,
              partnerRewardRub: 800,
            },
          ],
          rewardRub: 800,
          discountRub: 800,
          lifetimeRewardRub: 1200,
          pendingOrders: 2,
        })}
      />,
    )
    const card = screen.getByTestId('partner-MARKOVC')
    expect(within(card).getByTestId('partner-reward')).toHaveTextContent('800')
    expect(within(card).getByRole('link', { name: 'XM-2026-00300' })).toHaveAttribute(
      'href',
      '/admin/orders/o1',
    )
    expect(within(card).getByText(/1\s?200/)).toBeInTheDocument()
    expect(within(card).getByText(/Ещё не оплачено заказов с этим кодом: 2/)).toBeInTheDocument()
  })

  it('пустой период — понятное сообщение', () => {
    render(<PartnersReport period={period} report={report()} />)
    expect(screen.getByText(/оплаченных заказов с кодом нет/)).toBeInTheDocument()
  })
})
