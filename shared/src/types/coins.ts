// Химикоины: баланс покупателя и кэшбек за оплаченные заказы. 1 химикоин = 1 ₽.
// Все суммы — целые; кэшбек округляется вниз. Файл самодостаточный (без импортов):
// потребители берут его по подпути @ximi4ka-shop/shared/types/coins.
export const DEFAULT_CASHBACK_PERCENT = 10

/** Бонус за отзыв в Яндексе, в химикоинах (1 химикоин = 1 ₽). Константа, не настройка. */
export const REVIEW_BONUS_COINS = 500

export type CoinTransactionKind =
  | 'order_cashback'
  | 'order_cashback_revoke'
  | 'admin_adjust'
  | 'review_bonus'

/** Кэшбек в целых химикоинах: сумма товаров вниз до рубля, затем процент вниз. */
export function cashbackCoins(goodsPaidRub: number, percent: number): number {
  if (!Number.isFinite(goodsPaidRub) || !Number.isFinite(percent)) return 0
  const goods = Math.floor(goodsPaidRub)
  if (goods <= 0 || percent <= 0) return 0
  return Math.floor((goods * percent) / 100)
}

/** Публичные настройки программы кэшбека. */
export interface PublicCoins {
  cashbackPercent: number
}

export type ReviewBonusStatus = 'pending' | 'approved' | 'rejected'

/** Публичные настройки бонуса за отзыв: ссылка на форму отзыва и сумма. */
export interface PublicReviewBonus {
  yandexUrl: string
  coins: number
}

/** Заявка покупателя на бонус за отзыв в кабинете. */
export interface AccountReviewBonus {
  status: ReviewBonusStatus | 'none'
  eligible: boolean // есть оплаченный заказ
  proof: string | null
  rejectReason: string | null
  coins: number // REVIEW_BONUS_COINS
}

/** Заявка в очереди админки. */
export interface AdminReviewBonusClaim {
  id: string
  customerId: string
  customerEmail: string | null
  customerTelegram: string | null
  customerName: string | null
  hasPaidOrder: boolean
  proof: string
  status: ReviewBonusStatus
  rejectReason: string | null
  reviewedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface AdminReviewBonusPage {
  items: AdminReviewBonusClaim[]
  total: number
  page: number
  pageSize: number
}
