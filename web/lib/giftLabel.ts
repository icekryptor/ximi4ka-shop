import type { GiftSource } from '@ximi4ka-shop/shared/types/roulette'

/** Подпись вместо суммы для строки-подарка; `null` — позиция платная. */
export function giftLabel(item: {
  isGift?: boolean
  giftSource?: GiftSource | null
}): string | null {
  if (item.giftSource === 'roulette') return '🎰 приз рулетки'
  if (item.isGift) return '🎁 подарок'
  return null
}
