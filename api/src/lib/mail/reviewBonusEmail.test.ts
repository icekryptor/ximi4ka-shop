import { describe, expect, it } from 'vitest'
import { reviewBonusApprovedEmail, reviewBonusRejectedEmail } from './reviewBonusEmail.js'

const ORIGIN = 'https://ximi4ka.ru'

// Письма не должны намекать, что бонус — за хороший отзыв (спека: «за честный отзыв — любой»).
const RATING_WORDS = /звёзд|звезд|оценк|положительн/i

describe('письма о бонусе за отзыв', () => {
  it('подтверждение: тема, сумма, баланс, ссылка в кабинет', () => {
    const m = reviewBonusApprovedEmail({
      to: 'a@test.local',
      webOrigin: ORIGIN,
      coins: 500,
      balance: 1234,
    })
    expect(m.to).toBe('a@test.local')
    expect(m.subject).toBe('500 химикоинов за отзыв начислены')
    expect(m.text).toContain(
      'Спасибо за отзыв о Химичке в Яндексе! Мы начислили 500 химикоинов, на балансе сейчас 1234.',
    )
    expect(m.text).toContain(
      'Баланс и историю операций видно в личном кабинете: https://ximi4ka.ru/account',
    )
    expect(m.text).not.toContain('/catalog')
    expect(m.html).toContain('href="https://ximi4ka.ru/account"')
    expect(m.headers?.['Auto-Submitted']).toBe('auto-generated')
    expect(`${m.subject}\n${m.text}\n${m.html}`).not.toMatch(RATING_WORDS)
  })

  it('отклонение с причиной: причина в тексте и экранирована в html', () => {
    const m = reviewBonusRejectedEmail({
      to: 'a@test.local',
      webOrigin: ORIGIN,
      reason: '<b>x</b>',
    })
    expect(m.subject).toBe('Не нашли ваш отзыв в Яндексе')
    expect(m.text).toContain(
      'Мы не нашли ваш отзыв о Химичке в Яндексе, поэтому пока не начислили химикоины.',
    )
    expect(m.text).toContain('Причина: <b>x</b>')
    expect(m.text).toContain(
      'Если отзыв уже опубликован, поправьте заявку в личном кабинете: https://ximi4ka.ru/account',
    )
    expect(m.html).toContain('&lt;b&gt;x&lt;/b&gt;')
    expect(m.html).not.toContain('<b>x</b>')
    expect(`${m.subject}\n${m.text}\n${m.html}`).not.toMatch(RATING_WORDS)
  })

  it('отклонение без причины — без строки «Причина»', () => {
    const m = reviewBonusRejectedEmail({ to: 'a@test.local', webOrigin: ORIGIN, reason: null })
    expect(m.text).not.toContain('Причина')
    expect(m.html).not.toContain('Причина')
    expect(m.html).toContain('href="https://ximi4ka.ru/account"')
  })
})
