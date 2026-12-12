import { PARTNER_PROMO_CODES, normalizePromoCode } from '@ximi4ka-shop/shared/types/promo'

// Telegram-группы партнёров: туда @ximsite_bot (тот же TELEGRAM_BOT_TOKEN, что у
// рабочего чата) пишет об оплаченных заказах по коду этого партнёра — и только о
// них (решение владельца 13.12.2026). Покупателя партнёр не видит: ни имени, ни
// контактов, ни адреса — только номер заказа, состав и своё вознаграждение.
//
// id группы не секрет (без токена бота им не воспользоваться), поэтому он здесь,
// а не в app.env: новый партнёр — строка в этом списке и запись в PROMOS.

export interface PartnerTelegramChat {
  /** id Telegram-группы партнёра (бот магазина в ней состоит). */
  chatId: string
  /** Код так, как его выдали партнёру. */
  displayCode: string
}

const PARTNER_TELEGRAM_CHATS: Readonly<Record<string, PartnerTelegramChat>> = {
  // «УМСКУЛ vs ХИМИЧКА», партнёр Марков.
  MARKOVC: { chatId: '-1005614855136', displayCode: 'MarkovC' },
}

/** Чат партнёра для промокода заказа; null — у заказа нет партнёрского кода с чатом. */
export function partnerChatFor(promoCode: string | null | undefined): PartnerTelegramChat | null {
  if (!promoCode) return null
  const code = normalizePromoCode(promoCode)
  // Чат без действующего партнёрского кода не используем: снятый с PROMOS код
  // не должен продолжать слать заказы.
  if (!PARTNER_PROMO_CODES.includes(code)) return null
  return Object.hasOwn(PARTNER_TELEGRAM_CHATS, code) ? PARTNER_TELEGRAM_CHATS[code] : null
}
