import { PARTNER_PROMO_CODES, normalizePromoCode } from '@ximi4ka-shop/shared/types/promo'
import { partnerOrderText } from '../notifications/format.js'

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

// «УМСКУЛ vs ХИМИЧКА», партнёр Марков: оба его кода пишут в одну группу, в
// сообщении виден код заказа.
const MARKOV_CHAT = '-1005614855136'

const PARTNER_TELEGRAM_CHATS: Readonly<Record<string, PartnerTelegramChat>> = {
  MARKOVC: { chatId: MARKOV_CHAT, displayCode: 'MarkovC' },
  MARKOVO: { chatId: MARKOV_CHAT, displayCode: 'MarkovO' },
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

/**
 * Все действующие коды, заказы по которым уходят в эту группу (у партнёра их
 * может быть несколько) — для общего итога месяца в сообщении. Сам код заказа
 * тоже в списке.
 */
export function partnerGroupCodes(chatId: string): string[] {
  return PARTNER_PROMO_CODES.filter(
    (code) =>
      Object.hasOwn(PARTNER_TELEGRAM_CHATS, code) && PARTNER_TELEGRAM_CHATS[code].chatId === chatId,
  )
}

/**
 * Пробное сообщение в группу партнёра (scripts/partner-test-message.ts): тот же
 * формат, что у настоящего заказа, с пометкой «тест» и выдуманными цифрами — ни
 * БД, ни данных покупателей не касается.
 */
export function partnerTestText(chat: PartnerTelegramChat, now: Date): string {
  const month = new Intl.DateTimeFormat('ru-RU', { month: 'long', timeZone: 'Europe/Moscow' })
  const label = month.format(now)
  return [
    '🧪 <b>Тестовое сообщение — это не заказ</b>',
    'Так будут выглядеть уведомления об оплаченных заказах по вашему коду.',
    '',
    partnerOrderText({
      paidAt: now,
      displayCode: chat.displayCode,
      items: [{ name: 'Химичка 3.0', quantity: 1 }],
      promoDiscountRub: 200,
      rewardRub: 279,
      month: { label, rewardRub: 279, orders: 1 },
      group: partnerGroupCodes(chat.chatId).length > 1 ? { rewardRub: 558, orders: 2 } : undefined,
    }),
  ].join('\n')
}
