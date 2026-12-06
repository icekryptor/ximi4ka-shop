'use client'

import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import { useReducedMotion } from 'framer-motion'
import { X } from 'lucide-react'
import {
  ROULETTE_TIER_LABELS,
  isRouletteDigitalPrize,
  type RouletteSpinView,
} from '@ximi4ka-shop/shared/types/roulette'
import { ApiError, spinRoulette } from '@/lib/api'
import { openCartDrawer } from '@/lib/cart'
import { SUPPORT_URL } from '@/lib/contacts'
import { GIFT_THRESHOLD_RUB } from '@/lib/giftThreshold'
import { RULES_PATH, formatPrizeDeadline } from '@/lib/roulette'
import { preloadReelImages } from '@/lib/reelPreload'
import { useRouletteMe } from '@/lib/useRouletteMe'
import { RouletteGarland, RouletteSnow } from './RouletteDecor'
import { RouletteReel, WinCard } from './RouletteReel'

const FOCUSABLE = 'a[href], button:not([disabled]):not([tabindex="-1"])'
const FAIL_TEXT = 'Не получилось — попробуйте ещё раз'
/** Ответы спина, текст которых сервер пишет для покупателя. */
const SERVER_TEXT_STATUSES = new Set([404, 409, 429, 503])

/** Текст ошибки спина: свой текст сервера (тело с кодом) или наш общий. */
function spinErrorText(err: unknown): string {
  // code 'unknown' — тело не JSON (прокси, HTML-страница ошибки): message там технический.
  if (err instanceof ApiError && SERVER_TEXT_STATUSES.has(err.status) && err.code !== 'unknown') {
    return err.message
  }
  return FAIL_TEXT
}
const THRESHOLD = `${GIFT_THRESHOLD_RUB} ₽`

type Local =
  | { phase: 'idle' }
  | { phase: 'loading' }
  | { phase: 'error'; message: string }
  | { phase: 'spinning'; view: RouletteSpinView }

/** «Крутить» — лаймовая кнопка-контракцент; ссылки-действия выглядят так же. */
const COUNTER_BTN =
  'x-btn x-btn-counter inline-flex items-center justify-center gap-2 rounded-full bg-[var(--theme-counter)] px-7 py-3.5 font-sans text-[length:var(--x-text-body)] font-semibold text-[var(--theme-on-counter)] no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--x-on-night)] disabled:cursor-not-allowed disabled:opacity-60'

/** Вторичное действие на ночи — прозрачная капсула со светлой рамкой. */
const GHOST_BTN =
  'inline-flex items-center justify-center rounded-full border border-[var(--x-on-night-2)] bg-transparent px-6 py-3 font-sans text-[length:var(--x-text-small)] font-semibold text-[var(--x-on-night)] transition-colors duration-[var(--x-dur-fast)] hover:border-[var(--x-on-night)] hover:bg-[color-mix(in_oklch,var(--x-on-night)_10%,transparent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--x-on-night)]'

const BODY_TEXT =
  'm-0 font-sans text-[length:var(--x-text-small)] leading-[var(--x-leading-body)] text-[var(--x-on-night)]'

function isExpired(spin: RouletteSpinView): boolean {
  return new Date(spin.expiresAt).getTime() <= Date.now()
}

/**
 * Текст под карточкой выигрыша и в aria-live — по состоянию приза. «Закреплён» решает
 * только attachedToAccount (R9), не CSRF-cookie: она бывает устаревшей. Нефизический приз
 * (доступ к платформе) не едет в посылке — доступ открывает менеджер после оплаты.
 */
function prizeTexts(spin: RouletteSpinView) {
  const date = formatPrizeDeadline(spin.expiresAt)
  const digital = isRouletteDigitalPrize(spin.prize.slug)
  const won = `Выпало: ${spin.prize.name} · ${ROULETTE_TIER_LABELS[spin.prize.tier]}.`
  if (spin.claimed) {
    const text = 'Приз уже в вашем заказе.'
    return { kind: 'claimed', text, live: `${won} ${text}` } as const
  }
  if (isExpired(spin)) {
    const text = `Приз истёк: забрать его можно было до ${date}.`
    return { kind: 'expired', text, live: `${won} ${text}` } as const
  }
  if (!spin.available) {
    const text = digital
      ? 'Приз сейчас недоступен — напишите нам.'
      : 'Приз закончился на складе — напишите нам.'
    return { kind: 'unavailable', text, live: `${won} ${text}` } as const
  }
  if (spin.attachedToAccount) {
    const tail = digital
      ? 'после оплаты менеджер откроет вам доступ к платформе.'
      : 'и он поедет с посылкой.'
    const text = `Приз закреплён за вами до ${date}. Оформите заказ от ${THRESHOLD} — ${tail}`
    return { kind: 'attached', text, live: `${won} ${text}` } as const
  }
  const text = `Приз ваш, если до ${date} оформите заказ от ${THRESHOLD}. Войдите или зарегистрируйтесь, чтобы закрепить приз.`
  return { kind: 'login', text, live: `${won} ${text}` } as const
}

/**
 * Окно «Новогодняя рулетка» — первая тёмная секция витрины: ночь, плазма без движения
 * (движется лента), текст на ночном стекле. На телефоне — нижняя шторка во всю ширину.
 */
export function RouletteModal({ onClose }: { onClose: () => void }) {
  const titleId = useId()
  const panelRef = useRef<HTMLDivElement>(null)
  const pathname = usePathname()
  const search = useSearchParams()?.toString() ?? ''
  const reduce = useReducedMotion()
  // Окно всегда перечитывает /me: в кеше мог остаться «закреплён» до оформления заказа.
  const { me, setSpin, refresh } = useRouletteMe({ refreshOnMount: true })
  const [local, setLocal] = useState<Local>({ phase: 'idle' })
  // Один POST на окно: двойной клик и повторный клик до ответа запроса не шлют.
  const busy = useRef(false)
  const mounted = useRef(true)
  // Спин пришёл, лента ещё едет: если окно закроют, спин всё равно попадёт в кеш.
  const pending = useRef<RouletteSpinView | null>(null)
  const setSpinRef = useRef(setSpin)

  useEffect(() => {
    setSpinRef.current = setSpin
  })

  useEffect(() => {
    mounted.current = true
    panelRef.current?.focus()
    // Страница под окном не прокручивается; прежнее значение возвращаем.
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      mounted.current = false
      document.body.style.overflow = previous
      if (pending.current) setSpinRef.current(pending.current)
      pending.current = null
    }
  }, [])

  const finishSpin = useCallback(() => {
    const view = pending.current
    pending.current = null
    if (view) setSpin(view)
    setLocal({ phase: 'idle' })
  }, [setSpin])

  async function onSpin() {
    if (busy.current) return
    busy.current = true
    setLocal({ phase: 'loading' })
    try {
      const view = await spinRoulette()
      if (!mounted.current) {
        setSpinRef.current(view)
        return
      }
      if (reduce) {
        // Без прокрутки: приз сразу.
        setSpin(view)
        setLocal({ phase: 'idle' })
      } else {
        // Пока грузятся картинки ленты, кнопка остаётся занятой: на бегу не мелькают
        // пустые карточки. Ждём не дольше PRELOAD_TIMEOUT_MS.
        pending.current = view
        await preloadReelImages(view.reel)
        if (!mounted.current) return
        setLocal({ phase: 'spinning', view })
      }
    } catch (err) {
      if (mounted.current) setLocal({ phase: 'error', message: spinErrorText(err) })
      // В этом браузере уже крутили: подтягиваем его спин — окно покажет выигрыш.
      if (err instanceof ApiError && err.status === 409) void refresh()
    } finally {
      busy.current = false
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Escape') {
      e.stopPropagation()
      onClose()
      return
    }
    if (e.key !== 'Tab') return
    // Tab ходит по кругу внутри окна и не уводит на страницу под ним.
    const items = Array.from(panelRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])
    const first = items[0]
    const last = items[items.length - 1]
    if (!first || !last) return
    const active = document.activeElement
    if (e.shiftKey && (active === first || active === panelRef.current)) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && active === last) {
      e.preventDefault()
      first.focus()
    }
  }

  const spinning = local.phase === 'spinning'
  const shown: RouletteSpinView | null = spinning ? local.view : (me?.spin ?? null)
  const revealed = !spinning && shown !== null
  const texts = revealed ? prizeTexts(shown) : null
  const here = `${pathname || '/'}${search ? `?${search}` : ''}`
  const loginHref = `/account/login?next=${encodeURIComponent(here)}`

  // «Крутить» блокируется на время спина и исчезает, когда его сменяет карточка выигрыша:
  // фокус падал на body, и Escape, ловушка Tab и aria-modal переставали работать.
  // После каждой смены состояния возвращаем фокус в окно, если он из него ушёл.
  useEffect(() => {
    const panel = panelRef.current
    const active = document.activeElement
    if (!panel) return
    if (!active || !panel.contains(active) || (active as HTMLButtonElement).disabled) {
      panel.focus()
    }
  }, [local.phase, revealed])

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      className="fixed inset-0 z-[var(--x-z-modal)] flex items-end justify-center sm:items-center sm:p-6"
      onKeyDown={onKeyDown}
    >
      <button
        type="button"
        aria-label="Закрыть"
        tabIndex={-1}
        data-testid="roulette-backdrop"
        onClick={onClose}
        className="absolute inset-0 cursor-default bg-[color-mix(in_oklch,var(--x-night)_55%,transparent)]"
      />
      {/* Нижняя шторка на телефоне: прижатый к краю низ — прямой (правило 4.2.6).
          overflow-clip: слои фона шире окна, а при hidden окно становится
          прокручиваемым, и фокус на кнопке может сдвинуть содержимое вверх. */}
      <div
        ref={panelRef}
        tabIndex={-1}
        data-testid="roulette-panel"
        className="x-fluid x-fluid-plasma x-fluid-night x-fluid-calm relative overflow-clip w-full max-w-2xl bg-[var(--x-night)] text-[var(--x-on-night)] rounded-t-[var(--x-radius-panel)] sm:rounded-[var(--x-radius-panel)] shadow-[0_24px_80px_-24px_var(--theme-glow)] outline-none"
      >
        {/* Снежинки — под содержимым (оно relative и идёт позже), гирлянда — поверх. */}
        <RouletteSnow />
        <div className="relative flex max-h-[92dvh] flex-col gap-4 overflow-y-auto p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:max-h-[88dvh] sm:gap-5 sm:p-6">
          <div className="x-glass x-glass-night flex flex-col gap-2 rounded-[var(--x-radius-card)] p-4 pr-14 sm:p-5 sm:pr-16">
            <p className="m-0 font-sans text-[length:var(--x-text-micro)] uppercase tracking-[var(--x-tracking-caps)] text-[var(--x-on-night-2)]">
              <span aria-hidden="true">🎁 </span>Подарок к заказу
            </p>
            <h2
              id={titleId}
              className="m-0 font-display text-[length:var(--x-text-h2)] font-semibold leading-[var(--x-leading-heading)] tracking-[var(--x-tracking-display)] text-[var(--x-on-night)]"
            >
              Новогодняя рулетка
            </h2>
            {!revealed && (
              <p className={BODY_TEXT}>
                Крутите — что выпадет, то подарим бесплатно к заказу от {THRESHOLD}
              </p>
            )}
          </div>

          <RouletteReel
            won={shown ? { reel: shown.reel, winIndex: shown.winIndex } : null}
            animating={spinning}
            onDone={finishSpin}
          />

          {revealed && texts ? (
            <WinCard prize={shown.prize}>
              <p className={BODY_TEXT}>{texts.text}</p>
              {texts.kind === 'login' && (
                <div className="mt-2 flex flex-wrap gap-2">
                  <Link href={loginHref} onClick={onClose} className={COUNTER_BTN}>
                    Войти и забрать
                  </Link>
                </div>
              )}
              {texts.kind === 'attached' && (
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    className={COUNTER_BTN}
                    onClick={() => {
                      onClose()
                      openCartDrawer()
                    }}
                  >
                    В корзину
                  </button>
                  <button type="button" className={GHOST_BTN} onClick={onClose}>
                    Продолжить покупки
                  </button>
                </div>
              )}
              {texts.kind === 'unavailable' && (
                <a
                  href={SUPPORT_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`${GHOST_BTN} mt-2 self-start`}
                >
                  Написать нам
                </a>
              )}
            </WinCard>
          ) : (
            <div className="flex flex-col items-center gap-3">
              <button
                type="button"
                className={`${COUNTER_BTN} w-full sm:w-auto sm:min-w-56`}
                disabled={local.phase === 'loading' || spinning}
                aria-busy={local.phase === 'loading' || spinning}
                onClick={onSpin}
              >
                Крутить
              </button>
              {local.phase === 'error' && (
                <p role="alert" className={`${BODY_TEXT} text-center`}>
                  {local.message}
                </p>
              )}
            </div>
          )}

          <div className="flex justify-center">
            <Link
              href={RULES_PATH}
              onClick={onClose}
              className="rounded-[var(--x-radius-tag)] font-sans text-[length:var(--x-text-small)] text-[var(--x-on-night-2)] underline underline-offset-4 hover:text-[var(--x-on-night)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--x-on-night)]"
            >
              Правила акции
            </Link>
          </div>

          <p data-testid="roulette-live" aria-live="polite" className="sr-only">
            {texts?.live ?? ''}
          </p>
        </div>

        <RouletteGarland />

        {/* В разметке после содержимого: Tab идёт сверху вниз, закрыть — последним. */}
        <button
          type="button"
          onClick={onClose}
          aria-label="Закрыть окно"
          className="absolute right-6 top-6 inline-flex size-10 items-center justify-center rounded-full text-[var(--x-on-night)] transition-colors duration-[var(--x-dur-fast)] hover:bg-[color-mix(in_oklch,var(--x-on-night)_12%,transparent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--x-on-night)] sm:right-8 sm:top-8"
        >
          <X className="size-5" aria-hidden="true" />
        </button>
      </div>
    </div>,
    document.body,
  )
}
