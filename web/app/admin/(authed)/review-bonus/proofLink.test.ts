import { describe, it, expect } from 'vitest'
import { proofHref } from './proofLink'

describe('proofHref', () => {
  it('отдаёт http(s)-ссылку как есть', () => {
    expect(proofHref('https://reviews.yandex.ru/x')).toBe('https://reviews.yandex.ru/x')
    expect(proofHref('http://example.com/a')).toBe('http://example.com/a')
  })

  it.each(['javascript:alert(1)', 'Иван П.', '<img src=x>', 'data:text/html,hi', '', 'ftp://x.ru'])(
    'для «%s» ссылки нет',
    (proof) => {
      expect(proofHref(proof)).toBeNull()
    },
  )
})
