'use client'

import { useState, type ReactNode } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import type { RouletteSpinView, RouletteTier } from '@ximi4ka-shop/shared/types/roulette'
import { SUPPORT_URL } from '@/lib/contacts'
import { GIFT_THRESHOLD_RUB } from '@/lib/giftThreshold'
import { hasSignedInCookie } from '@/lib/signedInHint'
import { useRouletteMe } from '@/lib/useRouletteMe'
import { formatRub } from '@/lib/stockLabel'

export type PrizeRowState =
  | { kind: 'none' }
  | { kind: 'login' }
  | { kind: 'add'; remainingRub: number }
  | { kind: 'ready' }
  | { kind: 'expired' }
  | { kind: 'out_of_stock' }

/**
 * Что показать в корзине про приз рулетки. `totalRub` — товары после скидок, без добавок и
 * подарков (та же база, что у плашки подарка). Выключатель рулетки не смотрим: выпавший приз
 * действует свои 7 дней. «Будет в заказе» и «добавьте ещё» — только если спин привязан к
 * аккаунту (сервер применяет приз лишь вошедшему); одной читаемой cookie для этого мало.
 * `signedIn` влияет лишь на формулировку: вошёл, а спин не на аккаунте (привязка в пути или
 * браузер занят другим аккаунтом) — молчим, а не зовём входить.
 */
export function prizeRowState(
  spin: RouletteSpinView | null,
  totalRub: number,
  signedIn: boolean,
  nowMs: number,
): PrizeRowState {
  if (!spin || spin.claimed) return { kind: 'none' }
  if (Date.parse(spin.expiresAt) <= nowMs) return { kind: 'expired' }
  if (!spin.available) return { kind: 'out_of_stock' }
  if (!spin.attachedToAccount) return signedIn ? { kind: 'none' } : { kind: 'login' }
  if (totalRub < GIFT_THRESHOLD_RUB) {
    return { kind: 'add', remainingRub: GIFT_THRESHOLD_RUB - totalRub }
  }
  return { kind: 'ready' }
}

const TIER_DOT: Readonly<Record<RouletteTier, string>> = {
  common: 'bg-[var(--x-tier-common)]',
  uncommon: 'bg-[var(--x-tier-uncommon)]',
  rare: 'bg-[var(--x-tier-rare)]',
  epic: 'bg-[var(--x-tier-epic)]',
  legendary: 'bg-[var(--x-tier-legendary)]',
}

const LINK_CLASS =
  'underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--theme-accent)]'

/**
 * Строка приза рулетки в корзине и drawer. Клиентская: публичные страницы — ISR, а спин
 * знает только браузер (cookie), поэтому до ответа /me и без спина строки нет.
 */
export function RoulettePrizeRow({ totalRub }: { totalRub: number }) {
  const { me } = useRouletteMe({ refreshOnMount: true })
  const pathname = usePathname()
  const spin = me?.spin ?? null
  const signedIn = hasSignedInCookie()
  // «Сейчас» — на момент показа строки: drawer монтирует её при каждом открытии.
  const [nowMs] = useState(() => Date.now())
  const state = prizeRowState(spin, totalRub, signedIn, nowMs)
  if (!spin || state.kind === 'none') return null

  const name = spin.prize.name
  const loginHref = `/account/login?next=${encodeURIComponent(pathname || '/cart')}`
  const dot = (
    <span
      aria-hidden="true"
      data-tier-dot={spin.prize.tier}
      className={`mr-1.5 inline-block h-2 w-2 rounded-full align-middle ${TIER_DOT[spin.prize.tier]}`}
    />
  )

  let content: ReactNode
  switch (state.kind) {
    case 'add':
      content = (
        <>
          🎰 Ваш приз: {dot}
          {name} — добавьте ещё {formatRub(state.remainingRub)}
        </>
      )
      break
    case 'ready':
      content = (
        <>
          🎰 Приз {dot}
          {name} будет в заказе
        </>
      )
      break
    case 'login':
      content = (
        <>
          🎰{' '}
          <Link href={loginHref} className={LINK_CLASS}>
            Войдите, чтобы забрать приз
          </Link>
        </>
      )
      break
    case 'expired':
      content = <>Приз истёк</>
      break
    case 'out_of_stock':
      content = (
        <>
          Приз закончился на складе —{' '}
          <a href={SUPPORT_URL} target="_blank" rel="noopener noreferrer" className={LINK_CLASS}>
            напишите нам
          </a>
        </>
      )
      break
  }

  return (
    <div
      data-testid="roulette-prize-row"
      data-state={state.kind}
      className="x-glass x-glass-frost rounded-[var(--x-radius-card)] border border-[var(--x-line)] px-4 py-3 font-lj-body text-[length:var(--x-text-small)] leading-[1.3] text-[var(--x-ink)]"
    >
      {content}
    </div>
  )
}
