import { cookies } from 'next/headers'
import type { PartnerReport } from '@ximi4ka-shop/shared/types/promo'
import { ADMIN_API_URL_SERVER } from '@/lib/adminAuth'
import { fetchCurrentAdmin } from '@/lib/adminSession'
import { resolvePeriod } from '../statsPeriod'
import { PartnersReport } from './PartnersReport'

// Тот же паттерн, что у «Трафика»: cookie пробрасываем вручную (api на другом
// origin), cache: 'no-store'.
async function fetchReport(from: string, to: string): Promise<PartnerReport> {
  const store = await cookies()
  const params = new URLSearchParams({ from, to })
  const res = await fetch(`${ADMIN_API_URL_SERVER}/api/admin/partners?${params.toString()}`, {
    headers: { cookie: store.toString() },
    cache: 'no-store',
  })
  if (!res.ok) throw new Error(`Admin partners failed: ${res.status}`)
  return ((await res.json()) as { data: PartnerReport }).data
}

interface SearchParams {
  preset?: string
  from?: string
  to?: string
}

export default async function AdminPartnersPage({
  searchParams,
}: {
  searchParams?: Promise<SearchParams>
}) {
  // Роль сверяем до запроса: layout не остановит параллельный рендер страницы.
  const admin = await fetchCurrentAdmin()
  if (admin?.role !== 'admin') {
    return (
      <div className="bg-white rounded-2xl border border-brand-border p-6 max-w-xl">
        <h1 className="text-xl font-bold text-brand-text mb-2">Партнёры</h1>
        <p className="text-brand-text-secondary">Раздел доступен только администратору.</p>
      </div>
    )
  }

  // По умолчанию — месяц: выплаты партнёрам обычно считают помесячно.
  const params = (await searchParams) ?? {}
  const period = resolvePeriod({ preset: 'month', ...params }, new Date())

  let report: PartnerReport
  try {
    report = await fetchReport(period.from, period.to)
  } catch (err) {
    console.error('Admin partners failed', err)
    return (
      <div className="bg-white rounded-2xl border border-brand-border p-6 max-w-xl">
        <h1 className="text-xl font-bold text-brand-text mb-2">Партнёры</h1>
        <p className="text-brand-text-secondary">
          Не удалось загрузить отчёт. Обновите страницу или попробуйте позже.
        </p>
      </div>
    )
  }

  return <PartnersReport report={report} period={period} />
}
