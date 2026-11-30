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
    ['a\u200bb\u200cc\u200dd\u200ee\u200ff', 'abcdef'],
    ['a\u202ab\u202bc\u202cd\u202de\u202ef', 'abcdef'],
    ['a\u2060b\u2061c\u2062d\u2063e\u2064f', 'abcdef'],
    ['a\u2066b\u2067c\u2068d\u2069e', 'abcde'],
    ['a\ufeffb', 'ab'],
    ['строка 1\u2028строка 2\u2029строка 3', 'строка 1\nстрока 2\nстрока 3'],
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
