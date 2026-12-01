import type { DesignRequestArea } from '@ximi4ka-shop/shared'
import { DESIGN_REQUEST_AREAS } from '@ximi4ka-shop/shared/types/designRequest'

export const DESIGN_SYSTEM_BASE = '/admin/design-system'
export const DESIGN_LAB_BASE = `${DESIGN_SYSTEM_BASE}/lab`

export type DesignSystemTab = {
  href: string
  label: string
  /** Раздел запроса, который подставится в форму, если нажать «Предложить изменение» отсюда. */
  area: DesignRequestArea | null
}

export const DESIGN_SYSTEM_TABS: readonly DesignSystemTab[] = [
  { href: DESIGN_SYSTEM_BASE, label: 'Запросы', area: null },
  { href: DESIGN_LAB_BASE, label: 'Основы', area: 'tokens' },
  { href: `${DESIGN_LAB_BASE}/schemes`, label: 'Схемы продуктов', area: 'schemes' },
  { href: `${DESIGN_LAB_BASE}/backgrounds`, label: 'Фоны и скругления', area: 'backgrounds' },
]

/** Вкладка для адреса: точное совпадение, без учёта хвостового слэша. */
export function activeTab(pathname: string | null): DesignSystemTab {
  const path = (pathname ?? '').replace(/\/+$/, '')
  return DESIGN_SYSTEM_TABS.find((tab) => tab.href === path) ?? DESIGN_SYSTEM_TABS[0]
}

/** Ссылка на форму запроса с подставленным разделом. */
export function requestHref(area: DesignRequestArea | null): string {
  return area
    ? `${DESIGN_SYSTEM_BASE}?area=${area}#new-request`
    : `${DESIGN_SYSTEM_BASE}#new-request`
}

/** Раздел из адресной строки: чужие значения не принимаем. */
export function parseArea(value: string | string[] | undefined): DesignRequestArea | null {
  const raw = Array.isArray(value) ? value[0] : value
  return (DESIGN_REQUEST_AREAS as readonly string[]).includes(raw ?? '')
    ? (raw as DesignRequestArea)
    : null
}
