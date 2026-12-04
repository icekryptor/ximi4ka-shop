import { afterEach, describe, it, expect, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import * as api from '@/lib/accountApi'
import { LoginPanel } from './LoginPanel'

vi.mock('@/lib/accountApi', () => ({
  startEmailLogin: vi.fn(),
  verifyEmailLogin: vi.fn(),
  startTelegramLogin: vi.fn(),
  pollTelegramLogin: vi.fn(),
}))

afterEach(cleanup)

describe('LoginPanel', () => {
  const both = { email: true, telegram: true, telegramBot: 'ximi4ka_bot' }

  it('оба способа — переключатель, по умолчанию почта; текст согласия на месте', () => {
    render(<LoginPanel next="/account" config={both} />)
    expect(screen.getByLabelText('Email')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Почта' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.queryByRole('button', { name: 'Войти через Telegram' })).toBeNull()
    expect(screen.getByText(/условиями обработки персональных данных/)).toBeInTheDocument()
  })

  // Жалоба 04.12.2026: выбрав почту, нельзя было перейти на Telegram.
  it('с почты можно уйти на Telegram и вернуться — введённый адрес не теряется', () => {
    render(<LoginPanel next="/account" config={both} />)
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'a@b.ru' } })
    fireEvent.click(screen.getByRole('button', { name: 'Telegram' }))
    expect(screen.getByRole('button', { name: 'Войти через Telegram' })).toBeVisible()
    expect(screen.getByLabelText('Email')).not.toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Войти по почте' }))
    expect(screen.getByLabelText('Email')).toHaveValue('a@b.ru')
  })

  it('на шаге кода есть прямой переход на Telegram', async () => {
    vi.mocked(api.startEmailLogin).mockResolvedValue(undefined)
    render(<LoginPanel next="/account" config={both} />)
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'a@b.ru' } })
    fireEvent.click(screen.getByRole('button', { name: 'Получить код' }))
    await screen.findByLabelText('Код из письма')
    fireEvent.click(screen.getByRole('button', { name: 'Войти через Telegram' }))
    expect(screen.getByRole('button', { name: 'Telegram' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Войти через Telegram' })).toBeVisible()
  })

  it('«Запомнить меня» включена; снятая уходит в проверку кода', async () => {
    vi.mocked(api.startEmailLogin).mockResolvedValue(undefined)
    vi.mocked(api.verifyEmailLogin).mockResolvedValue({ ok: true })
    render(<LoginPanel next="/account" config={both} />)
    const remember = screen.getByRole('checkbox', { name: 'Запомнить меня' })
    expect(remember).toBeChecked()
    fireEvent.click(remember)
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'a@b.ru' } })
    fireEvent.click(screen.getByRole('button', { name: 'Получить код' }))
    fireEvent.change(await screen.findByLabelText('Код из письма'), { target: { value: '123456' } })
    fireEvent.click(screen.getByRole('button', { name: 'Войти' }))
    await vi.waitFor(() =>
      expect(api.verifyEmailLogin).toHaveBeenCalledWith('a@b.ru', '123456', false),
    )
  })

  it('аккаунт из чекаута — просим подтвердить почту, адрес подставлен', () => {
    render(<LoginPanel next="/account" config={both} pendingEmail="new@example.com" />)
    expect(screen.getByText(/Подтвердите почту/)).toBeInTheDocument()
    expect(screen.getByLabelText('Email')).toHaveValue('new@example.com')
    expect(screen.queryByRole('button', { name: 'Telegram' })).toBeNull()
  })

  it('бот выключен, почта включена — кнопки Telegram нет, форма почты есть', () => {
    render(
      <LoginPanel next="/account" config={{ email: true, telegram: false, telegramBot: null }} />,
    )
    expect(screen.queryByRole('button', { name: 'Войти через Telegram' })).toBeNull()
    expect(screen.getByLabelText('Email')).toBeInTheDocument()
  })

  it('оба способа выключены — сообщение о недоступности и кнопка поддержки, форм нет', () => {
    render(
      <LoginPanel next="/account" config={{ email: false, telegram: false, telegramBot: null }} />,
    )
    expect(screen.getByText(/Вход в личный кабинет временно недоступен/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /поддержку/ })).toBeInTheDocument()
    expect(screen.queryByLabelText('Email')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Войти через Telegram' })).toBeNull()
  })
})
