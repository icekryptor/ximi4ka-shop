import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { AccountReviewBonus } from '@ximi4ka-shop/shared/types/coins'
import { ApiError } from '@/lib/api'
import { ReviewBonusCard } from './ReviewBonusCard'

const getReviewBonus = vi.hoisted(() => vi.fn())
const submitReviewBonus = vi.hoisted(() => vi.fn())
vi.mock('@/lib/accountApi', () => ({ getReviewBonus, submitReviewBonus }))
afterEach(() => {
  cleanup()
  getReviewBonus.mockReset()
  submitReviewBonus.mockReset()
})

const BONUS = { yandexUrl: 'https://yandex.ru/maps/org/ximi4ka/reviews', coins: 500 }
const state = (over: Partial<AccountReviewBonus> = {}): AccountReviewBonus => ({
  status: 'none',
  eligible: true,
  proof: null,
  rejectReason: null,
  coins: 500,
  ...over,
})

describe('ReviewBonusCard', () => {
  it('заголовок с числом из настроек', async () => {
    getReviewBonus.mockResolvedValue(state())
    render(<ReviewBonusCard bonus={BONUS} />)
    expect(
      await screen.findByRole('heading', { name: '500 химикоинов за отзыв в Яндексе' }),
    ).toBeInTheDocument()
  })

  it('не допущен: пояснение, без ссылки и формы', async () => {
    getReviewBonus.mockResolvedValue(state({ eligible: false }))
    render(<ReviewBonusCard bonus={BONUS} />)
    expect(
      await screen.findByText('Станет доступно после первого оплаченного заказа.'),
    ).toBeInTheDocument()
    expect(screen.queryByRole('link')).toBeNull()
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('none: приглашение, ссылка в новой вкладке, поле с подписью', async () => {
    getReviewBonus.mockResolvedValue(state())
    render(<ReviewBonusCard bonus={BONUS} />)
    expect(
      await screen.findByText(
        'Расскажите честно, как вам наборы, — подойдёт любой отзыв. После проверки начислим 500 химикоинов.',
      ),
    ).toBeInTheDocument()
    const link = screen.getByRole('link', { name: 'Написать отзыв в Яндексе' })
    expect(link).toHaveAttribute('href', BONUS.yandexUrl)
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    expect(
      screen.getByLabelText('Имя, под которым вы оставили отзыв, или ссылка на него'),
    ).toBeInTheDocument()
    expect(screen.queryByText('Не нашли отзыв.')).toBeNull()
  })

  it('кнопка отправки неактивна, пока в поле меньше 2 знаков', async () => {
    getReviewBonus.mockResolvedValue(state())
    render(<ReviewBonusCard bonus={BONUS} />)
    const input = await screen.findByLabelText(/Имя, под которым/)
    const send = screen.getByRole('button', { name: 'Отправить на проверку' })
    expect(send).toBeDisabled()
    fireEvent.change(input, { target: { value: ' а ' } })
    expect(send).toBeDisabled()
    fireEvent.change(input, { target: { value: 'Ив' } })
    expect(send).toBeEnabled()
  })

  it('отправка вызывает submitReviewBonus и показывает pending', async () => {
    getReviewBonus.mockResolvedValue(state())
    submitReviewBonus.mockResolvedValue(state({ status: 'pending', proof: 'Иван П.' }))
    render(<ReviewBonusCard bonus={BONUS} />)
    fireEvent.change(await screen.findByLabelText(/Имя, под которым/), {
      target: { value: 'Иван П.' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Отправить на проверку' }))
    expect(
      await screen.findByText(
        'Проверяем отзыв. Яндекс публикует отзывы после модерации, обычно это несколько дней.',
      ),
    ).toBeInTheDocument()
    expect(submitReviewBonus).toHaveBeenCalledWith('Иван П.')
    expect(screen.getByText('Вы указали: Иван П.')).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).toBeNull()
  })

  it('pending: «Поправить» раскрывает форму с текущим значением', async () => {
    getReviewBonus.mockResolvedValue(state({ status: 'pending', proof: 'Иван П.' }))
    render(<ReviewBonusCard bonus={BONUS} />)
    await screen.findByText('Вы указали: Иван П.')
    fireEvent.click(screen.getByRole('button', { name: 'Поправить' }))
    expect(screen.getByLabelText(/Имя, под которым/)).toHaveValue('Иван П.')
  })

  it('rejected: «Не нашли отзыв.» и причина, форма доступна', async () => {
    getReviewBonus.mockResolvedValue(
      state({ status: 'rejected', proof: 'Иван', rejectReason: 'Отзыва с таким именем нет' }),
    )
    render(<ReviewBonusCard bonus={BONUS} />)
    expect(await screen.findByText('Не нашли отзыв.')).toBeInTheDocument()
    expect(screen.getByText(/Отзыва с таким именем нет/)).toBeInTheDocument()
    expect(screen.getByLabelText(/Имя, под которым/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Написать отзыв в Яндексе' })).toBeInTheDocument()
  })

  it('rejected без причины: только «Не нашли отзыв.»', async () => {
    getReviewBonus.mockResolvedValue(state({ status: 'rejected', rejectReason: null }))
    render(<ReviewBonusCard bonus={BONUS} />)
    expect(await screen.findByText('Не нашли отзыв.')).toBeInTheDocument()
  })

  it('approved: одна строка благодарности, без формы', async () => {
    getReviewBonus.mockResolvedValue(state({ status: 'approved', proof: 'Иван' }))
    render(<ReviewBonusCard bonus={BONUS} />)
    expect(
      await screen.findByText('Спасибо за отзыв! 500 химикоинов начислены.'),
    ).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(screen.queryByRole('link')).toBeNull()
  })

  it('approved при eligible=false (заказ отменён позже): показано «Спасибо»', async () => {
    getReviewBonus.mockResolvedValue(state({ status: 'approved', eligible: false }))
    render(<ReviewBonusCard bonus={BONUS} />)
    expect(
      await screen.findByText('Спасибо за отзыв! 500 химикоинов начислены.'),
    ).toBeInTheDocument()
    expect(screen.queryByText(/Станет доступно/)).toBeNull()
  })

  it('pending при eligible=false: показано состояние проверки', async () => {
    getReviewBonus.mockResolvedValue(
      state({ status: 'pending', eligible: false, proof: 'Иван П.' }),
    )
    render(<ReviewBonusCard bonus={BONUS} />)
    expect(await screen.findByText(/Проверяем отзыв/)).toBeInTheDocument()
    expect(screen.queryByText(/Станет доступно/)).toBeNull()
  })

  it('rejected при eligible=false: только пояснение, без формы', async () => {
    getReviewBonus.mockResolvedValue(state({ status: 'rejected', eligible: false }))
    render(<ReviewBonusCard bonus={BONUS} />)
    expect(await screen.findByText(/Станет доступно/)).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).toBeNull()
  })

  it('404 review_bonus_disabled: «сейчас недоступен»', async () => {
    getReviewBonus.mockRejectedValue(new ApiError(404, 'review_bonus_disabled', 'off'))
    render(<ReviewBonusCard bonus={BONUS} />)
    expect(await screen.findByText('Бонус за отзыв сейчас недоступен.')).toBeInTheDocument()
  })

  it('другая ошибка загрузки: «Повторить» перезагружает', async () => {
    getReviewBonus.mockRejectedValueOnce(new Error('boom'))
    getReviewBonus.mockResolvedValue(state({ status: 'approved' }))
    render(<ReviewBonusCard bonus={BONUS} />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Не удалось загрузить')
    fireEvent.click(screen.getByRole('button', { name: 'Повторить' }))
    expect(await screen.findByText(/Спасибо за отзыв/)).toBeInTheDocument()
  })

  it('ошибка отправки: alert с текстом, ввод сохраняется', async () => {
    getReviewBonus.mockResolvedValue(state())
    submitReviewBonus.mockRejectedValue(new ApiError(429, 'rate_limited', 'Слишком часто'))
    render(<ReviewBonusCard bonus={BONUS} />)
    const input = await screen.findByLabelText(/Имя, под которым/)
    fireEvent.change(input, { target: { value: 'Иван П.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Отправить на проверку' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Слишком много попыток. Попробуйте через минуту.',
    )
    expect(screen.getByLabelText(/Имя, под которым/)).toHaveValue('Иван П.')
  })

  async function submitWith(err: unknown) {
    getReviewBonus.mockResolvedValue(state())
    submitReviewBonus.mockRejectedValue(err)
    render(<ReviewBonusCard bonus={BONUS} />)
    fireEvent.change(await screen.findByLabelText(/Имя, под которым/), {
      target: { value: 'Иван П.' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Отправить на проверку' }))
  }

  it('сетевая ошибка: русский текст, без «Failed to fetch»', async () => {
    await submitWith(new TypeError('Failed to fetch'))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Не удалось отправить. Попробуйте ещё раз.')
    expect(alert.textContent).not.toMatch(/Failed to fetch/)
    expect(screen.getByLabelText(/Имя, под которым/)).toHaveValue('Иван П.')
  })

  it('400: подсказка про длину', async () => {
    await submitWith(new ApiError(400, 'validation', 'Invalid request body'))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Проверьте, что вы указали: от 2 до 300 символов.')
    expect(alert.textContent).not.toMatch(/Invalid/)
  })

  it('no_paid_order и review_bonus_disabled: свои тексты', async () => {
    await submitWith(new ApiError(403, 'no_paid_order', 'x'))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Бонус доступен после первого оплаченного заказа.',
    )
    cleanup()
    await submitWith(new ApiError(404, 'review_bonus_disabled', 'x'))
    expect(await screen.findByRole('alert')).toHaveTextContent('Бонус за отзыв сейчас недоступен.')
  })

  it('409: без ошибки, карточка перечитывается и показывает approved', async () => {
    getReviewBonus.mockResolvedValueOnce(state())
    getReviewBonus.mockResolvedValue(state({ status: 'approved' }))
    submitReviewBonus.mockRejectedValue(new ApiError(409, 'already_approved', 'x'))
    render(<ReviewBonusCard bonus={BONUS} />)
    fireEvent.change(await screen.findByLabelText(/Имя, под которым/), {
      target: { value: 'Иван П.' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Отправить на проверку' }))
    expect(await screen.findByText(/Спасибо за отзыв/)).toBeInTheDocument()
    expect(getReviewBonus).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('ни в одном состоянии нет слов про звёзды, оценки и положительность', async () => {
    const states: AccountReviewBonus[] = [
      state({ eligible: false }),
      state(),
      state({ status: 'rejected', proof: 'x', rejectReason: 'Не нашли' }),
      state({ status: 'pending', proof: 'Иван П.' }),
      state({ status: 'approved' }),
    ]
    for (const s of states) {
      getReviewBonus.mockResolvedValue(s)
      const { container, unmount } = render(<ReviewBonusCard bonus={BONUS} />)
      await waitFor(() => expect(container.querySelector('section')).not.toBeNull())
      await screen.findByRole('heading')
      expect(container.textContent).not.toMatch(/звёзд|оценк|положительн|для детей/i)
      unmount()
    }
  })
})
