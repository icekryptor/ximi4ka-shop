import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { GiftAddon } from '@ximi4ka-shop/shared/types/giftAddons'
import { GiftAddonsBlock } from './GiftAddonsBlock'
import { resetGiftAddonsCacheForTests, useSelectedGiftAddons } from '@/lib/giftAddons'

const apiMock = vi.hoisted(() => ({ getGiftAddons: vi.fn() }))
vi.mock('@/lib/api', () => ({ getGiftAddons: apiMock.getGiftAddons }))

const CARD: GiftAddon = { id: 'c1', slug: 'otkrytka', name: 'Открытка', priceRub: 50 }
const WRAP: GiftAddon = {
  id: 'w1',
  slug: 'podarochnaya-upakovka',
  name: 'Подарочная упаковка',
  priceRub: 200,
}

const KEY = 'ximi4ka-shop-gift-addons'

beforeEach(() => {
  window.localStorage.clear()
  resetGiftAddonsCacheForTests()
  apiMock.getGiftAddons.mockReset()
})

afterEach(() => {
  cleanup()
})

function Probe() {
  const { addonsRub, giftMessage } = useSelectedGiftAddons()
  return (
    <output data-testid="probe">
      {addonsRub}|{giftMessage ?? '-'}
    </output>
  )
}

describe('GiftAddonsBlock', () => {
  it('нет добавок — блока нет', async () => {
    apiMock.getGiftAddons.mockResolvedValue([])
    const { container } = render(<GiftAddonsBlock />)
    await act(async () => {})
    expect(apiMock.getGiftAddons).toHaveBeenCalledTimes(1)
    expect(container).toBeEmptyDOMElement()
  })

  it('контроль: непустой список после загрузки блок показывает', async () => {
    apiMock.getGiftAddons.mockResolvedValue([CARD])
    const { container } = render(<GiftAddonsBlock />)
    await act(async () => {})
    expect(container).not.toBeEmptyDOMElement()
    expect(screen.getByText('Сделать подарком')).toBeInTheDocument()
  })

  it('ошибка api — блока нет', async () => {
    apiMock.getGiftAddons.mockRejectedValue(new Error('500'))
    const { container } = render(<GiftAddonsBlock />)
    await act(async () => {})
    expect(apiMock.getGiftAddons).toHaveBeenCalledTimes(1)
    expect(container).toBeEmptyDOMElement()
  })

  it('показывает заголовок, обе галочки и цены из ответа api', async () => {
    apiMock.getGiftAddons.mockResolvedValue([CARD, { ...WRAP, priceRub: 250 }])
    render(<GiftAddonsBlock />)
    expect(await screen.findByText('Сделать подарком')).toBeInTheDocument()
    const card = screen.getByRole('checkbox', { name: /Открытка/ })
    const wrap = screen.getByRole('checkbox', { name: /Подарочная упаковка/ })
    expect(card).not.toBeChecked()
    expect(wrap).not.toBeChecked()
    expect(card.closest('label')).toHaveTextContent(/50\s₽/)
    expect(wrap.closest('label')).toHaveTextContent(/250\s₽/)
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  })

  it('отметка открытки показывает поле с лимитом 300 и счётчиком', async () => {
    apiMock.getGiftAddons.mockResolvedValue([CARD, WRAP])
    render(<GiftAddonsBlock />)
    fireEvent.click(await screen.findByRole('checkbox', { name: /Открытка/ }))
    const field = screen.getByRole('textbox', { name: 'Текст открытки' })
    expect(field).toHaveAttribute('maxLength', '300')
    expect(screen.getByText('0/300')).toBeInTheDocument()
    expect(screen.getByText(/Напечатаем и вложим в посылку/)).toBeInTheDocument()
    fireEvent.change(field, { target: { value: 'Привет!' } })
    expect(screen.getByText('7/300')).toBeInTheDocument()
    expect(JSON.parse(window.localStorage.getItem(KEY) ?? '{}')).toEqual({
      card: true,
      wrap: false,
      message: 'Привет!',
    })
  })

  it('снятие галочки открытки прячет поле, текст в хранилище остаётся, но не уходит', async () => {
    apiMock.getGiftAddons.mockResolvedValue([CARD, WRAP])
    render(
      <>
        <GiftAddonsBlock />
        <Probe />
      </>,
    )
    fireEvent.click(await screen.findByRole('checkbox', { name: /Открытка/ }))
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Тебе' } })
    expect(screen.getByTestId('probe')).toHaveTextContent('50|Тебе')
    fireEvent.click(screen.getByRole('checkbox', { name: /Открытка/ }))
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.getByTestId('probe')).toHaveTextContent('0|-')
  })

  it('упаковка добавляет 200 ₽ к сумме добавок', async () => {
    apiMock.getGiftAddons.mockResolvedValue([CARD, WRAP])
    render(
      <>
        <GiftAddonsBlock />
        <Probe />
      </>,
    )
    fireEvent.click(await screen.findByRole('checkbox', { name: /Подарочная упаковка/ }))
    expect(screen.getByTestId('probe')).toHaveTextContent('200|-')
  })

  it('отметки из хранилища восстанавливаются', async () => {
    window.localStorage.setItem(
      KEY,
      JSON.stringify({ card: true, wrap: true, message: 'Сохранено' }),
    )
    apiMock.getGiftAddons.mockResolvedValue([CARD, WRAP])
    render(<GiftAddonsBlock />)
    expect(await screen.findByRole('checkbox', { name: /Открытка/ })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: /Подарочная упаковка/ })).toBeChecked()
    expect(screen.getByRole('textbox')).toHaveValue('Сохранено')
  })

  it('снятая с продажи открытка выпадает из выбора', async () => {
    window.localStorage.setItem(KEY, JSON.stringify({ card: true, wrap: true, message: 'Текст' }))
    apiMock.getGiftAddons.mockResolvedValue([WRAP])
    render(
      <>
        <GiftAddonsBlock />
        <Probe />
      </>,
    )
    expect(await screen.findByRole('checkbox', { name: /Подарочная упаковка/ })).toBeChecked()
    expect(screen.queryByRole('checkbox', { name: /Открытка/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.getByTestId('probe')).toHaveTextContent('200|-')
  })
})
