import { cookies } from 'next/headers'
import type { DesignRequestDto } from '@ximi4ka-shop/shared'
import type { Paginated } from '@/lib/api'
import { ADMIN_API_URL_SERVER } from '@/lib/adminAuth'
import { fetchCurrentAdmin } from '@/lib/adminSession'
import { DesignRequestsBoard } from './DesignRequestsBoard'
import { parseArea } from './designSystemNav'

// Список запросов читается на сервере: api на другом origin, cookie
// пробрасываются вручную. no-store — чужие правки видны при обновлении.
async function fetchRequests(): Promise<DesignRequestDto[]> {
  const store = await cookies()
  const res = await fetch(`${ADMIN_API_URL_SERVER}/api/admin/design-requests?limit=200`, {
    headers: { cookie: store.toString() },
    cache: 'no-store',
  })
  if (!res.ok) throw new Error(`Design requests list failed: ${res.status}`)
  return ((await res.json()) as Paginated<DesignRequestDto>).data
}

export default async function DesignSystemPage({
  searchParams,
}: {
  searchParams?: Promise<{ area?: string | string[] }>
}) {
  const [requests, admin, params] = await Promise.all([
    fetchRequests(),
    fetchCurrentAdmin(),
    searchParams,
  ])
  return (
    <DesignRequestsBoard
      initialRequests={requests}
      canResolve={admin?.role === 'admin'}
      initialArea={parseArea(params?.area)}
    />
  )
}
