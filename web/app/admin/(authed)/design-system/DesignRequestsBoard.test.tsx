import { describe, expect, it, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import type { DesignRequestDto } from '@ximi4ka-shop/shared'
import { DesignRequestsBoard } from './DesignRequestsBoard'

const create = vi.hoisted(() => vi.fn())
const update = vi.hoisted(() => vi.fn())
vi.mock('@/lib/adminApi', () => ({
  adminCreateDesignRequest: create,
  adminUpdateDesignRequest: update,
}))

const existing: DesignRequestDto = {
  id: 'r1',
  area: 'radius',
  target: '--x-radius-card',
  title: 'Карточки слишком круглые',
  body: 'На мобильном 20px съедает фото набора.',
  status: 'new',
  resolution: null,
  authorEmail: 'owner@example.test',
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
}

beforeEach(() => {
  create.mockReset()
  update.mockReset()
})

describe('DesignRequestsBoard', () => {
  it('подставляет раздел стенда и отправляет запрос', async () => {
    create.mockResolvedValue({ ...existing, id: 'r2', area: 'backgrounds', title: 'Новый запрос' })
    render(
      <DesignRequestsBoard initialRequests={[]} canResolve={false} initialArea="backgrounds" />,
    )

    expect(screen.getByLabelText('Раздел системы')).toHaveValue('backgrounds')
    fireEvent.change(screen.getByLabelText('Коротко'), { target: { value: 'Новый запрос' } })
    fireEvent.change(screen.getByLabelText('Что не так и как должно быть'), {
      target: { value: 'Описание длиннее десяти символов' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Отправить запрос' }))

    expect(create).toHaveBeenCalledWith({
      area: 'backgrounds',
      target: '',
      title: 'Новый запрос',
      body: 'Описание длиннее десяти символов',
    })
    expect(await screen.findByRole('status')).toHaveTextContent('Запрос сохранён')
    expect(screen.getByRole('heading', { name: 'Новый запрос' })).toBeInTheDocument()
  })

  it('показывает ошибку api и не теряет введённое', async () => {
    create.mockRejectedValue(new Error('Недостаточно прав'))
    render(<DesignRequestsBoard initialRequests={[]} canResolve={false} initialArea={null} />)
    fireEvent.change(screen.getByLabelText('Коротко'), { target: { value: 'Заголовок' } })
    fireEvent.change(screen.getByLabelText('Что не так и как должно быть'), {
      target: { value: 'Достаточно длинный текст' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Отправить запрос' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Недостаточно прав')
    expect(screen.getByLabelText('Коротко')).toHaveValue('Заголовок')
  })

  it('редактор не видит кнопок решения, администратор меняет статус', async () => {
    const { unmount } = render(
      <DesignRequestsBoard initialRequests={[existing]} canResolve={false} initialArea={null} />,
    )
    expect(screen.queryByRole('button', { name: 'Принят' })).not.toBeInTheDocument()
    unmount()

    update.mockResolvedValue({ ...existing, status: 'accepted' })
    render(<DesignRequestsBoard initialRequests={[existing]} canResolve initialArea={null} />)
    const card = screen.getByRole('heading', { name: existing.title }).closest('li')!
    fireEvent.click(within(card).getByRole('button', { name: 'Принят' }))
    expect(update).toHaveBeenCalledWith('r1', { status: 'accepted', resolution: '' })
    expect(await within(card).findByText('Принят', { selector: 'span' })).toBeInTheDocument()
  })

  it('фильтр по статусу прячет остальные запросы', async () => {
    render(
      <DesignRequestsBoard
        initialRequests={[existing, { ...existing, id: 'r3', title: 'Готовый', status: 'done' }]}
        canResolve={false}
        initialArea={null}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Сделан · 1' }))
    expect(screen.queryByRole('heading', { name: existing.title })).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Готовый' })).toBeInTheDocument()
  })
})
