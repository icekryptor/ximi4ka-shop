import Link from 'next/link'
import type { PartnerReport } from '@ximi4ka-shop/shared/types/promo'
import { CHIP_ACTIVE, CHIP_IDLE } from '../StatsDashboard'
import type { PeriodPreset, StatsPeriod } from '../statsPeriod'
import { ORDER_STATUS_LABELS, formatDateTime, formatRub, isOrderStatus } from '../orders/orderUi'

const PRESETS: Array<{ value: Exclude<PeriodPreset, 'custom'>; label: string }> = [
  { value: 'week', label: 'Неделя' },
  { value: 'month', label: 'Месяц' },
  { value: 'quarter', label: '90 дней' },
]

const CARD = 'bg-white rounded-2xl border border-brand-border p-5'

export function PartnersReport({ report, period }: { report: PartnerReport; period: StatsPeriod }) {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-brand-text">Партнёры</h1>
        <p className="text-sm text-brand-text-secondary mt-1">
          Оплаченные заказы по партнёрским промокодам и вознаграждение к выплате. Дата — день оплаты
          по Москве; отменённые заказы не учитываются.
        </p>
      </div>

      <div className="flex flex-wrap items-end gap-2">
        {PRESETS.map((p) => {
          const active = period.preset === p.value
          return (
            <Link
              key={p.value}
              href={`/admin/partners?preset=${p.value}`}
              aria-current={active ? 'page' : undefined}
              className={active ? CHIP_ACTIVE : CHIP_IDLE}
            >
              {p.label}
            </Link>
          )
        })}
        <form
          key={`${period.from}_${period.to}`}
          method="get"
          action="/admin/partners"
          className="flex flex-wrap items-end gap-2 ml-2"
        >
          <input type="hidden" name="preset" value="custom" />
          <label className="text-sm text-brand-text-secondary">
            <span className="mr-1">С</span>
            <input
              type="date"
              name="from"
              defaultValue={period.from}
              required
              className="px-2 py-1 rounded-lg border border-brand-border bg-white text-brand-text"
            />
          </label>
          <label className="text-sm text-brand-text-secondary">
            <span className="mr-1">По</span>
            <input
              type="date"
              name="to"
              defaultValue={period.to}
              required
              className="px-2 py-1 rounded-lg border border-brand-border bg-white text-brand-text"
            />
          </label>
          <button type="submit" className={CHIP_IDLE}>
            Показать
          </button>
        </form>
      </div>

      {report.codes.map((c) => (
        <section key={c.code} className={CARD} data-testid={`partner-${c.code}`}>
          <h2 className="text-lg font-semibold text-brand-text">Промокод {c.code}</h2>
          <dl className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div>
              <dt className="text-xs text-brand-text-secondary">К выплате за период</dt>
              <dd
                className="text-2xl font-bold tabular-nums text-brand-text"
                data-testid="partner-reward"
              >
                {formatRub(c.rewardRub)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-brand-text-secondary">Оплаченных заказов</dt>
              <dd className="text-2xl font-bold tabular-nums text-brand-text">{c.orders.length}</dd>
            </div>
            <div>
              <dt className="text-xs text-brand-text-secondary">Скидка покупателям</dt>
              <dd className="text-2xl font-bold tabular-nums text-brand-text">
                {formatRub(c.discountRub)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-brand-text-secondary">Начислено за всё время</dt>
              <dd className="text-2xl font-bold tabular-nums text-brand-text">
                {formatRub(c.lifetimeRewardRub)}
              </dd>
            </div>
          </dl>
          {c.pendingOrders > 0 && (
            <p className="mt-3 text-sm text-brand-text-secondary">
              Ещё не оплачено заказов с этим кодом: {c.pendingOrders} — попадут в отчёт после
              оплаты.
            </p>
          )}

          {c.orders.length === 0 ? (
            <p className="mt-4 text-sm text-brand-text-secondary">
              За этот период оплаченных заказов с кодом нет.
            </p>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-brand-text-secondary border-b border-brand-border">
                    <th className="px-3 py-2 font-medium">Заказ</th>
                    <th className="px-3 py-2 font-medium">Оплачен</th>
                    <th className="px-3 py-2 font-medium">Статус</th>
                    <th className="px-3 py-2 font-medium text-right">Сумма</th>
                    <th className="px-3 py-2 font-medium text-right">Скидка</th>
                    <th className="px-3 py-2 font-medium text-right">Вознаграждение</th>
                  </tr>
                </thead>
                <tbody>
                  {c.orders.map((o) => (
                    <tr key={o.id} className="border-b border-brand-border last:border-0">
                      <td className="px-3 py-2">
                        <Link
                          href={`/admin/orders/${o.id}`}
                          className="text-brand-accent hover:underline"
                        >
                          {o.orderNumber}
                        </Link>
                      </td>
                      <td className="px-3 py-2 tabular-nums">{formatDateTime(o.paidAt)}</td>
                      <td className="px-3 py-2">
                        {isOrderStatus(o.status) ? ORDER_STATUS_LABELS[o.status] : o.status}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">{formatRub(o.totalRub)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        −{formatRub(o.promoDiscountRub)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums font-semibold">
                        {formatRub(o.partnerRewardRub)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ))}
    </div>
  )
}
