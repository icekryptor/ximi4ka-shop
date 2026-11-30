import type { OrderSource, OrderStatus, PaymentProvider } from '@ximi4ka-shop/shared'

// Russian labels + badge styling shared by the orders list and detail pages.

// 409 spin_pending: заказ ждёт спина рулетки (повтор СДЭК, «Отметить отправленным»).
export const SPIN_PENDING_MESSAGE =
  'Сначала рулетка: заказ уйдёт в СДЭК после спина покупателя или автоспина (обычно до 15 минут, при сбое — до часа)'

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  pending: 'Ожидает оплаты',
  paid: 'Оплачен',
  shipped: 'Отправлен',
  delivered: 'Получен',
  failed: 'Ошибка оплаты',
  cancelled: 'Отменён',
}

// Статус из адреса (?status=…) — только из известных; список берём из подписей,
// чтобы новый статус не выпал из фильтра.
export function isOrderStatus(value: string | undefined): value is OrderStatus {
  return value !== undefined && Object.hasOwn(ORDER_STATUS_LABELS, value)
}

export const ORDER_STATUS_BADGE_CLASSES: Record<OrderStatus, string> = {
  pending: 'bg-amber-100 text-amber-700',
  paid: 'bg-green-100 text-green-700',
  shipped: 'bg-blue-100 text-blue-700',
  delivered: 'bg-emerald-100 text-emerald-700',
  failed: 'bg-red-100 text-red-700',
  cancelled: 'bg-brand-bg-soft text-brand-text-secondary',
}

export const PAYMENT_PROVIDER_LABELS: Record<PaymentProvider, string> = {
  manual: 'Вручную',
  tbank: 'Т-Касса',
  ycp: 'Яндекс',
  yandex_pay: 'Сплит (Яндекс Пэй)',
  cloudpayments: 'CloudPayments (карта банка другой страны)',
}

export const DELIVERY_METHOD_LABELS: Record<string, string> = {
  cdek_pvz: 'СДЭК — пункт выдачи',
  cdek_courier: 'СДЭК — курьер',
  cdek_manual_cis: 'СДЭК — другая страна, адрес вручную',
}

export const HISTORY_ACTOR_LABELS: Record<string, string> = {
  tbank: 'Т-Касса',
  admin: 'Менеджер',
  reconcile: 'Сверка платежей',
  ycp: 'Яндекс',
  yandex_pay: 'Сплит (Яндекс Пэй)',
  cloudpayments: 'CloudPayments',
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  return new Date(iso).toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function formatRub(value: number): string {
  return `${value.toLocaleString('ru-RU')} ₽`
}

export const ORDER_SOURCE_LABELS: Record<OrderSource, string> = {
  site: 'Сайт',
  ycp: 'Яндекс',
}

// Отметка в списке заказов — только у заказов не с сайта.
export function orderSourceBadge(source: OrderSource | undefined): string | null {
  return source === 'ycp' ? ORDER_SOURCE_LABELS.ycp : null
}

// Проблема с доставкой, найденная слежением за СДЭК (orders.delivery_problem).
const DELIVERY_PROBLEM_LABELS: Record<string, string> = {
  cdek_not_delivered: 'СДЭК: посылка не вручена',
  cdek_tracking_timeout: 'СДЭК: 60 дней без вручения',
  cdek_partial_delivery: 'СДЭК: частичное вручение — решите вручную',
}

export function deliveryProblemLabel(problem: string | null | undefined): string | null {
  if (!problem) return null
  return DELIVERY_PROBLEM_LABELS[problem] ?? problem
}
