import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ApiError } from '@/lib/api'

const refresh = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }))

const approve = vi.fn<(...args: unknown[]) => Promise<unknown>>()
const reject = vi.fn<(...args: unknown[]) => Promise<unknown>>()
vi.mock('@/lib/adminApi', async () => {
  const api = await import('@/lib/api')
  return {
    adminApproveReviewBonus: (...args: unknown[]) => approve(...args),
    adminRejectReviewBonus: (...args: unknown[]) => reject(...args),
    ApiError: api.ApiError,
  }
})

import { ReviewBonusActions } from './ReviewBonusActions'
import { REVIEW_BONUS_CHANGED } from '@/lib/reviewBonusEvents'

const changed = vi.fn()

describe('<ReviewBonusActions>', () => {
  beforeEach(() => {
    approve.mockReset()
    reject.mockReset()
    refresh.mockClear()
    changed.mockClear()
    window.addEventListener(REVIEW_BONUS_CHANGED, changed)
  })

  afterEach(() => {
    window.removeEventListener(REVIEW_BONUS_CHANGED, changed)
  })

  it('успех подтверждения и отклонения шлёт событие для счётчика меню', async () => {
    approve.mockResolvedValue({})
    const { unmount } = render(<ReviewBonusActions id="r1" />)
    fireEvent.click(screen.getByRole('button', { name: 'Подтвердить' }))
    await waitFor(() => expect(changed).toHaveBeenCalledTimes(1))
    unmount()
    reject.mockResolvedValue({})
    render(<ReviewBonusActions id="r2" />)
    fireEvent.click(screen.getByRole('button', { name: 'Отклонить' }))
    fireEvent.click(screen.getByRole('button', { name: 'Отклонить заявку' }))
    await waitFor(() => expect(changed).toHaveBeenCalledTimes(2))
  })

  it('«Подтвердить» вызывает API и обновляет страницу', async () => {
    approve.mockResolvedValue({})
    render(<ReviewBonusActions id="r1" />)
    fireEvent.click(screen.getByRole('button', { name: 'Подтвердить' }))
    await waitFor(() => expect(refresh).toHaveBeenCalled())
    expect(approve).toHaveBeenCalledWith('r1')
  })

  it('двойной клик по «Подтвердить» — один вызов, кнопки неактивны', async () => {
    let resolve!: (v: unknown) => void
    approve.mockReturnValue(new Promise((r) => (resolve = r)))
    render(<ReviewBonusActions id="r1" />)
    const btn = screen.getByRole('button', { name: 'Подтвердить' })
    fireEvent.click(btn)
    fireEvent.click(btn)
    expect(approve).toHaveBeenCalledTimes(1)
    expect(btn).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Отклонить' })).toBeDisabled()
    resolve({})
    await waitFor(() => expect(refresh).toHaveBeenCalled())
  })

  it('после успеха кнопки остаются неактивными, повторный клик не шлёт запрос', async () => {
    approve.mockResolvedValue({})
    render(<ReviewBonusActions id="r1" />)
    const btn = screen.getByRole('button', { name: 'Подтвердить' })
    fireEvent.click(btn)
    await waitFor(() => expect(refresh).toHaveBeenCalled())
    expect(btn).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Отклонить' })).toBeDisabled()
    fireEvent.click(btn)
    expect(approve).toHaveBeenCalledTimes(1)
  })

  it('«Отклонить» раскрывает причину; обрезанная причина уходит в API', async () => {
    reject.mockResolvedValue({})
    render(<ReviewBonusActions id="r1" />)
    expect(screen.queryByLabelText(/причина/i)).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Отклонить' }))
    fireEvent.change(screen.getByLabelText('Причина (увидит покупатель)'), {
      target: { value: '  Отзыв не найден  ' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Отклонить заявку' }))
    await waitFor(() => expect(reject).toHaveBeenCalledWith('r1', 'Отзыв не найден'))
    expect(refresh).toHaveBeenCalled()
  })

  it('пустая причина уходит как null; двойной клик — один вызов', async () => {
    reject.mockResolvedValue({})
    render(<ReviewBonusActions id="r1" />)
    fireEvent.click(screen.getByRole('button', { name: 'Отклонить' }))
    fireEvent.change(screen.getByLabelText(/причина/i), { target: { value: '   ' } })
    const btn = screen.getByRole('button', { name: 'Отклонить заявку' })
    fireEvent.click(btn)
    fireEvent.click(btn)
    await waitFor(() => expect(refresh).toHaveBeenCalled())
    expect(reject).toHaveBeenCalledTimes(1)
    expect(reject).toHaveBeenCalledWith('r1', null)
  })

  it('ошибка API — role="alert", страница не обновляется, кнопки снова активны', async () => {
    approve.mockRejectedValue(new ApiError(409, 'not_pending', 'Заявка уже обработана'))
    render(<ReviewBonusActions id="r1" />)
    fireEvent.click(screen.getByRole('button', { name: 'Подтвердить' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Заявка уже обработана')
    expect(refresh).not.toHaveBeenCalled()
    expect(changed).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Подтвердить' })).toBeEnabled()
  })
})
