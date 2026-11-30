// Добавки к заказу (открытка и подарочная упаковка) и очистка текста открытки.

export const GIFT_CARD_SLUG = 'otkrytka'
export const GIFT_WRAP_SLUG = 'podarochnaya-upakovka'
export const GIFT_ADDON_SLUGS: readonly string[] = [GIFT_CARD_SLUG, GIFT_WRAP_SLUG]

/** Максимум кодовых точек в тексте открытки. */
export const GIFT_MESSAGE_MAX = 300

export interface GiftAddon {
  id: string
  slug: string
  name: string
  priceRub: number
}

/** Чистый текст открытки: без HTML-тегов, управляющих символов и одиноких суррогатов, ≤ 300 кодовых точек. */
export function normalizeGiftMessage(raw: string): string {
  const cleaned = raw
    .replace(/\r\n?/g, '\n')
    .replace(/<[^>]*>/g, '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g, '')
    .replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '')
    .trim()
  return Array.from(cleaned).slice(0, GIFT_MESSAGE_MAX).join('').trim()
}
