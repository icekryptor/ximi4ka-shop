import Link from 'next/link'
import { cookies } from 'next/headers'
import type { AdminReviewBonusPage } from '@ximi4ka-shop/shared/types/coins'
import { AdminOnly } from '@/components/admin/AdminOnly'
import type { SiteSettings } from '@/lib/adminApi'
import { ADMIN_API_URL_SERVER } from '@/lib/adminAuth'
import { firstParam } from '../customers/customerUi'
import { ReviewBonusActions } from './ReviewBonusActions'
import { proofHref } from './proofLink'

type Status = 'pending' | 'approved' | 'rejected'

const TABS: Array<{ status: Status; label: string }> = [
  { status: 'pending', label: 'Ждут проверки' },
  { status: 'approved', label: 'Подтверждены' },
  { status: 'rejected', label: 'Отклонены' },
]

const dateFmt = new Intl.DateTimeFormat('ru-RU', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'Europe/Moscow',
})

function pageHref(status: Status, page: number): string {
  const params = new URLSearchParams({ status })
  if (page > 1) params.set('page', String(page))
  return `/admin/review-bonus?${params.toString()}`
}

async function adminGet<T>(path: string): Promise<T> {
  const store = await cookies()
  const res = await fetch(`${ADMIN_API_URL_SERVER}${path}`, {
    headers: { cookie: store.toString() },
    cache: 'no-store',
  })
  if (!res.ok) throw new Error(`Admin request ${path} failed: ${res.status}`)
  return ((await res.json()) as { data: T }).data
}

interface SearchParams {
  status?: string | string[]
  page?: string | string[]
}

// Очередь заявок на бонус за отзыв — только admin (см. orders/page.tsx).
export default async function AdminReviewBonusPage(
  props: Parameters<typeof ReviewBonusContent>[0],
) {
  return (
    <AdminOnly>
      <ReviewBonusContent {...props} />
    </AdminOnly>
  )
}

async function ReviewBonusContent({ searchParams }: { searchParams?: Promise<SearchParams> }) {
  const params = (await searchParams) ?? {}
  const rawStatus = firstParam(params.status)
  const status: Status = TABS.some((t) => t.status === rawStatus)
    ? (rawStatus as Status)
    : 'pending'
  const parsed = Math.trunc(Number(firstParam(params.page) ?? 1))
  const page = Number.isFinite(parsed) && parsed >= 1 ? Math.min(parsed, 100000) : 1

  const [data, settings] = await Promise.all([
    adminGet<AdminReviewBonusPage>(`/api/admin/review-bonus?status=${status}&page=${page}`),
    adminGet<SiteSettings>('/api/admin/settings'),
  ])
  const { items, total, pageSize } = data
  const from = (page - 1) * pageSize + 1
  const to = Math.min(page * pageSize, total)
  const yandexUrl = settings.reviewBonusYandexUrl

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-bold text-brand-text">Отзывы за химикоины</h1>
        {yandexUrl && (
          <a
            href={yandexUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-sm text-brand font-medium hover:underline"
          >
            Открыть отзывы в Яндексе
          </a>
        )}
      </div>

      <nav aria-label="Статус заявок" className="flex gap-2">
        {TABS.map((t) => (
          <Link
            key={t.status}
            href={pageHref(t.status, 1)}
            aria-current={t.status === status ? 'page' : undefined}
            className={
              t.status === status
                ? 'px-4 py-2 rounded-full bg-brand text-white text-sm font-semibold'
                : 'px-4 py-2 rounded-full bg-white border border-brand-border text-sm text-brand-text-secondary hover:bg-brand-bg-soft'
            }
          >
            {t.label}
          </Link>
        ))}
      </nav>

      <div className="bg-white rounded-2xl border border-brand-border overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-brand-bg-soft text-brand-text-secondary text-left">
            <tr>
              <th className="px-4 py-3 font-medium">Обновлена</th>
              <th className="px-4 py-3 font-medium">Покупатель</th>
              <th className="px-4 py-3 font-medium">Что прислал</th>
              <th className="px-4 py-3 font-medium">Действия</th>
            </tr>
          </thead>
          <tbody>
            {items.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-4 py-12 text-center text-brand-text-secondary">
                  Заявок нет.
                </td>
              </tr>
            ) : (
              items.map((c) => {
                const href = proofHref(c.proof)
                const who =
                  c.customerEmail ??
                  (c.customerTelegram ? `@${c.customerTelegram}` : null) ??
                  c.customerName ??
                  c.customerId
                return (
                  <tr key={c.id} className="border-t border-brand-border align-top">
                    <td className="px-4 py-3 whitespace-nowrap">
                      {dateFmt.format(new Date(c.updatedAt))}
                      {c.createdAt !== c.updatedAt && (
                        <div className="text-xs text-brand-text-secondary">
                          подана {dateFmt.format(new Date(c.createdAt))}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <Link
                        href={`/admin/customers/${c.customerId}`}
                        className="text-brand font-medium hover:underline"
                      >
                        {who}
                      </Link>
                      {!c.hasPaidOrder && (
                        <div className="text-xs text-red-600">нет оплаченных заказов</div>
                      )}
                    </td>
                    <td className="px-4 py-3 break-words max-w-xs">
                      {href ? (
                        <a
                          href={href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-brand hover:underline"
                        >
                          {c.proof}
                        </a>
                      ) : (
                        c.proof
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {c.status === 'pending' ? (
                        <ReviewBonusActions id={c.id} />
                      ) : c.status === 'rejected' ? (
                        <span className="text-brand-text-secondary">
                          {c.rejectReason ?? 'Без причины'}
                        </span>
                      ) : null}
                    </td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>

      <div className="flex items-center justify-between text-sm text-brand-text-secondary">
        <div>
          Всего: {total}.{' '}
          {total > 0 && items.length > 0 && (
            <>
              Показаны {from}–{to}.
            </>
          )}
        </div>
        <div className="flex gap-2">
          <PageLink disabled={page <= 1} href={pageHref(status, page - 1)} label="← Назад" />
          <PageLink
            disabled={page * pageSize >= total}
            href={pageHref(status, page + 1)}
            label="Вперёд →"
          />
        </div>
      </div>
    </div>
  )
}

function PageLink({ disabled, href, label }: { disabled: boolean; href: string; label: string }) {
  if (disabled) {
    return (
      <span className="px-3 py-1.5 rounded-full bg-brand-bg-soft text-brand-text-secondary/50 cursor-not-allowed">
        {label}
      </span>
    )
  }
  return (
    <Link
      href={href}
      className="px-3 py-1.5 rounded-full bg-white border border-brand-border hover:bg-brand-bg-soft"
    >
      {label}
    </Link>
  )
}
