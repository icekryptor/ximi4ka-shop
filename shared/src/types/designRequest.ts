// Запрос на изменение дизайн-системы (раздел админки «Дизайн-система»).
// Константы нужны и api (валидация), и web (форма): импортировать по подпути
// `@ximi4ka-shop/shared/types/designRequest` — shared не собирается в JS.

/** К какой части системы относится запрос. Порядок — как в форме. */
export const DESIGN_REQUEST_AREAS = [
  'tokens',
  'typography',
  'radius',
  'effects',
  'backgrounds',
  'schemes',
  'component',
  'other',
] as const
export type DesignRequestArea = (typeof DESIGN_REQUEST_AREAS)[number]

export const DESIGN_REQUEST_AREA_LABELS: Record<DesignRequestArea, string> = {
  tokens: 'Токены: цвет, отступы, тени',
  typography: 'Типографика',
  radius: 'Скругления',
  effects: 'Стекло, кнопки, эффекты',
  backgrounds: 'Флюидные фоны',
  schemes: 'Схемы продуктов',
  component: 'Компонент витрины',
  other: 'Другое',
}

export const DESIGN_REQUEST_STATUSES = ['new', 'accepted', 'rejected', 'done'] as const
export type DesignRequestStatus = (typeof DESIGN_REQUEST_STATUSES)[number]

export const DESIGN_REQUEST_STATUS_LABELS: Record<DesignRequestStatus, string> = {
  new: 'Новый',
  accepted: 'Принят',
  rejected: 'Отклонён',
  done: 'Сделан',
}

export const DESIGN_REQUEST_LIMITS = { title: 160, target: 160, body: 4000, resolution: 2000 }

export interface DesignRequestInput {
  area: DesignRequestArea
  /** Что именно менять: класс, токен или компонент (`x-fluid-plasma`, `--x-radius-card`). */
  target?: string | null
  title: string
  body: string
}

export interface DesignRequestDto {
  id: string
  area: DesignRequestArea
  target: string | null
  title: string
  body: string
  status: DesignRequestStatus
  /** Комментарий к решению: почему отклонён, в каком PR сделан. */
  resolution: string | null
  authorEmail: string
  createdAt: string
  updatedAt: string
}

export interface DesignRequestUpdate {
  status?: DesignRequestStatus
  resolution?: string | null
}
