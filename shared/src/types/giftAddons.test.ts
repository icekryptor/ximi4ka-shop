import { describe, expect, it } from 'vitest'
import {
  GIFT_ADDON_SLUGS,
  GIFT_CARD_SLUG,
  GIFT_MESSAGE_MAX,
  GIFT_WRAP_SLUG,
  normalizeGiftMessage,
} from './giftAddons.js'

describe('слаги добавок', () => {
  it('открытка и упаковка, в этом порядке', () => {
    expect(GIFT_CARD_SLUG).toBe('otkrytka')
    expect(GIFT_WRAP_SLUG).toBe('podarochnaya-upakovka')
    expect(GIFT_ADDON_SLUGS).toEqual(['otkrytka', 'podarochnaya-upakovka'])
    expect(GIFT_MESSAGE_MAX).toBe(300)
  })
})

describe('normalizeGiftMessage', () => {
  it.each([
    ['  <b>С Новым</b> годом!  ', 'С Новым годом!'],
    ['Строка 1\nСтрока 2', 'Строка 1\nСтрока 2'],
    ['Строка 1\r\nСтрока 2', 'Строка 1\nСтрока 2'],
    ['a\u0000b', 'ab'],
    ['a\u0007b\u007fc', 'abc'],
    ['a\ud800b', 'ab'],
    ['', ''],
    ['   ', ''],
  ])('normalizeGiftMessage(%j) → %j', (raw, clean) => {
    expect(normalizeGiftMessage(raw)).toBe(clean)
  })

  it('режет до 300 кодовых точек и не рвёт эмодзи', () => {
    const out = normalizeGiftMessage('🎄'.repeat(301))
    expect(Array.from(out)).toHaveLength(300)
    expect(out).toBe('🎄'.repeat(300))
  })

  it('после обрезки не оставляет хвостовых пробелов', () => {
    const out = normalizeGiftMessage('a'.repeat(299) + '   bbb')
    expect(out).toBe('a'.repeat(299))
  })
})
