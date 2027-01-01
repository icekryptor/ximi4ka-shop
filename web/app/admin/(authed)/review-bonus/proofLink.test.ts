import { describe, it, expect } from 'vitest'
import { proofHref } from './proofLink'

describe('proofHref', () => {
  it.each([
    ['https://reviews.yandex.ru/x', 'https://reviews.yandex.ru/x'],
    ['  https://reviews.yandex.ru/x  ', 'https://reviews.yandex.ru/x'],
    ['http://example.com/a', 'http://example.com/a'],
    ['https:foo', 'https://foo/'],
    ['HTTPS://Example.com', 'https://example.com/'],
  ])('отдаёт нормализованную http(s)-ссылку: «%s»', (proof, expected) => {
    expect(proofHref(proof)).toBe(expected)
  })

  it.each(['javascript:alert(1)', 'Иван П.', '<img src=x>', 'data:text/html,hi', '', 'ftp://x.ru'])(
    'для «%s» ссылки нет',
    (proof) => {
      expect(proofHref(proof)).toBeNull()
    },
  )
})
