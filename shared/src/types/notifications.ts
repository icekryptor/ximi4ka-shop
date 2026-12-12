// Очередь уведомлений о заказах (docs/superpowers/specs/2026-09-25-order-notifications-design.md).
// email — письма покупателю (трек СДЭК), не менеджерам.
// partner — оплаченный заказ по коду партнёра в Telegram-группу этого партнёра
// (api/src/lib/partners/telegram.ts); другие заказы туда не уходят.
export type NotificationChannel = 'sheets' | 'telegram' | 'email' | 'partner'

export type OrderEventKey =
  | 'created'
  | 'status:paid'
  | 'status:shipped'
  | 'status:delivered'
  | 'status:cancelled'
  | 'status:failed'
  // Сигналы менеджеру по заказам из Яндекса (YCP): оплата при получении и
  // отмена оплаченного (или уже отправленного) заказа.
  | 'ycp:on_delivery'
  | 'ycp:cancel_after_ship'
  // СДЭК выдал трек-номер — письмо покупателю.
  | 'cdek:track'
  // Заказ не создан в СДЭК (отказ по данным или сутки повторов) — сигнал менеджеру.
  | 'cdek:failed'
  // Заказ оплачен после отказа или отмены, а приз рулетки, который он вернул, уже ушёл
  // в другой заказ или истёк — в заказе осталась строка приза, решает менеджер.
  | 'roulette:double_prize'
  // Вторая оплата уже оплаченного заказа (покупатель оплатил старую форму после смены
  // способа оплаты или повторной оплаты) — менеджеру вернуть лишний платёж.
  | 'payment:duplicate'

export interface OrderNotificationDto {
  channel: NotificationChannel
  eventKey: OrderEventKey
  attempts: number
  nextAttemptAt: string
  sentAt: string | null
  failedAt: string | null
  lastError: string | null
}
