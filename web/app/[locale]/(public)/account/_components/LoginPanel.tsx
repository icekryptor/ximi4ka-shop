'use client'

import { useState } from 'react'
import type { AuthConfig } from '@ximi4ka-shop/shared'
import { startEmailLogin, startTelegramLogin, verifyEmailLogin } from '@/lib/accountApi'
import { redirectTo } from '@/lib/checkout'
import { EmailCodeForm } from './EmailCodeForm'
import { SupportButton } from './SupportButton'
import { TelegramConnect } from './TelegramConnect'

type Method = 'email' | 'telegram'

// Полная перезагрузка, а не router.push: серверный layout кабинета должен
// увидеть только что выставленную cookie сессии.
//
// Способы входа — переключателем сверху, а не двумя секциями подряд: жалоба
// 04.12.2026 — выбрав почту, покупатель не находил, как уйти на Telegram (на
// телефоне секция Telegram уезжала под клавиатуру и форму кода). Обе формы
// остаются смонтированными: переключение туда-обратно не теряет введённый адрес
// и отправленный код. Из шага «код» есть прямой переход на Telegram.
//
// pendingEmail — вошли аккаунтом из чекаута, почта не подтверждена: просим код.
export function LoginPanel({
  next,
  config,
  pendingEmail = null,
}: {
  next: string
  config: AuthConfig
  pendingEmail?: string | null
}) {
  const [method, setMethod] = useState<Method>(config.email ? 'email' : 'telegram')
  const [remember, setRemember] = useState(true)
  const done = () => redirectTo(next)

  if (!config.email && !config.telegram) {
    return (
      <div className="flex flex-col gap-4">
        <p className="opacity-70">
          Вход в личный кабинет временно недоступен. Если нужна помощь с заказом — напишите в
          поддержку.
        </p>
        <SupportButton />
      </div>
    )
  }

  const both = config.email && config.telegram

  return (
    <div className="flex flex-col gap-8">
      {pendingEmail && (
        <p className="m-0 text-[var(--color-lj-ink)]">
          Подтвердите почту <b>{pendingEmail}</b>: пришлём код — и в кабинете появятся все ваши
          заказы на этот адрес.
        </p>
      )}

      {both && !pendingEmail && (
        <div
          role="group"
          aria-label="Способ входа"
          className="grid grid-cols-2 gap-1 p-1 rounded-full border border-[var(--color-lj-rule)]"
        >
          <MethodButton active={method === 'email'} onClick={() => setMethod('email')}>
            Почта
          </MethodButton>
          <MethodButton active={method === 'telegram'} onClick={() => setMethod('telegram')}>
            Telegram
          </MethodButton>
        </div>
      )}

      {config.email && (
        <section hidden={method !== 'email'} className="flex flex-col gap-4">
          <EmailCodeForm
            start={startEmailLogin}
            verify={(email, code) => verifyEmailLogin(email, code, remember)}
            onDone={done}
            initialEmail={pendingEmail ?? ''}
            onUseTelegram={both && !pendingEmail ? () => setMethod('telegram') : undefined}
          />
        </section>
      )}

      {config.telegram && !pendingEmail && (
        <section hidden={method !== 'telegram'} className="flex flex-col gap-4">
          <p className="m-0 opacity-80">
            Откроем чат с ботом Химички — нажмите там «Старт» и «Подтвердить». Без писем и кодов.
          </p>
          <TelegramConnect
            label="Войти через Telegram"
            start={startTelegramLogin}
            onDone={done}
            remember={remember}
          />
          {config.email && (
            <button
              type="button"
              onClick={() => setMethod('email')}
              className="self-start underline underline-offset-4 opacity-70 hover:opacity-100 bg-transparent border-0 p-0 cursor-pointer text-inherit"
            >
              Войти по почте
            </button>
          )}
        </section>
      )}

      <label className="flex items-center gap-3 text-[var(--color-lj-ink)] cursor-pointer select-none">
        <input
          type="checkbox"
          checked={remember}
          onChange={(e) => setRemember(e.target.checked)}
          className="h-4 w-4 shrink-0 accent-[var(--color-lj-brand)]"
        />
        <span>Запомнить меня</span>
      </label>

      <p className="font-lj-mono text-[length:var(--text-lj-mono-xs)] uppercase tracking-[0.06em] opacity-50 m-0">
        Регистрироваться отдельно не нужно — аккаунт появится при первом входе. Продолжая, вы
        соглашаетесь с условиями обработки персональных данных.
      </p>
    </div>
  )
}

function MethodButton({
  active,
  onClick,
  children,
}: {
  active: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`rounded-full px-4 py-2.5 font-semibold transition-colors cursor-pointer border-0 ${
        active
          ? 'bg-[var(--color-lj-ink)] text-[var(--color-lj-cream)]'
          : 'bg-transparent text-[var(--color-lj-ink)] opacity-70 hover:opacity-100'
      }`}
    >
      {children}
    </button>
  )
}
