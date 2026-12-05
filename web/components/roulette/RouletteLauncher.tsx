'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import { usePathname } from 'next/navigation'
import {
  ROULETTE_AUTO_OPEN_DELAY_MS,
  ROULETTE_SHOWN_STORAGE_KEY,
  isRouletteChipHiddenPath,
  isRouletteHiddenPath,
} from '@/lib/roulette'
import { useRouletteMe } from '@/lib/useRouletteMe'

// Окно — отдельный клиентский бандл: грузится при первом открытии, на сервере не рисуется.
const RouletteModal = dynamic(() => import('./RouletteModal').then((m) => m.RouletteModal), {
  ssr: false,
})

/** Карточка товара: ниже md внизу экрана прилипла панель «В корзину» (MobileBuyBarLJ). */
const PRODUCT_PATH = /^(?:\/(?:ru|en))?\/product\//

function wasShown(): boolean {
  try {
    return window.localStorage.getItem(ROULETTE_SHOWN_STORAGE_KEY) !== null
  } catch {
    return false // хранилище недоступно — окно просто покажется ещё раз
  }
}

function markShown(): void {
  try {
    window.localStorage.setItem(ROULETTE_SHOWN_STORAGE_KEY, '1')
  } catch {
    // хранилище недоступно — ничего не помним
  }
}

/** Пока страница занята, автопоказ откладывается на столько и проверяется снова. */
const AUTO_OPEN_RETRY_MS = 1000

/**
 * Страница занята: открыто другое окно или корзина (они блокируют прокрутку body) или
 * покупатель печатает в поле — окно рулетки не должно перебивать.
 */
function pageBusy(): boolean {
  if (document.body.style.overflow === 'hidden') return true
  const active = document.activeElement as HTMLElement | null
  if (!active) return false
  return active.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(active.tagName)
}

/**
 * Значок 🎁 в углу витрины и окно рулетки. Выключатель выключен или страница из скрытых
 * (чекаут, заказ, кабинет, админка, правила) — ничего не рисует и в api не ходит.
 */
export function RouletteLauncher({ enabled }: { enabled: boolean }) {
  const pathname = usePathname() ?? '/'
  if (!enabled || isRouletteHiddenPath(pathname)) return null
  return (
    <Launcher
      lifted={PRODUCT_PATH.test(pathname)}
      chipHidden={isRouletteChipHiddenPath(pathname)}
    />
  )
}

function Launcher({ lifted, chipHidden }: { lifted: boolean; chipHidden: boolean }) {
  const { me } = useRouletteMe()
  const [manualOpen, setManualOpen] = useState(false)
  // Автопоказ: ждём 6 с → «пора» (окно откроется, как только /me скажет «включена») → показан.
  const [auto, setAuto] = useState<'waiting' | 'due' | 'done'>('waiting')
  const chipRef = useRef<HTMLButtonElement>(null)
  // Окно уже открывали значком — автопоказа больше нет, даже если localStorage
  // недоступен и ключ не записался.
  const opened = useRef(false)
  const live = me?.rouletteEnabled === true
  const autoOpen = auto === 'due' && live
  const open = manualOpen || autoOpen

  // Первый заход: через 6 с окно откроется само — когда страница не занята.
  useEffect(() => {
    if (wasShown()) return
    let id: ReturnType<typeof setTimeout>
    const tick = () => {
      if (opened.current) return setAuto('done')
      if (pageBusy()) {
        id = setTimeout(tick, AUTO_OPEN_RETRY_MS)
        return
      }
      setAuto('due')
    }
    id = setTimeout(tick, ROULETTE_AUTO_OPEN_DELAY_MS)
    return () => clearTimeout(id)
  }, [])

  useEffect(() => {
    if (autoOpen) markShown()
  }, [autoOpen])

  const openWindow = useCallback(() => {
    opened.current = true
    markShown()
    setManualOpen(true)
  }, [])

  const close = useCallback(() => {
    setManualOpen(false)
    setAuto('done')
    chipRef.current?.focus()
  }, [])

  if (!live) return null

  return (
    <>
      {!chipHidden && (
        <button
          ref={chipRef}
          type="button"
          aria-label="Новогодняя рулетка"
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={openWindow}
          className={`x-glass x-glass-thin fixed right-4 bottom-4 z-[var(--x-z-sticky)] inline-flex items-center gap-1.5 rounded-full px-4 py-2.5 font-sans text-[length:var(--x-text-small)] font-semibold text-[var(--x-ink)] transition-transform duration-[var(--x-dur-fast)] ease-[var(--x-ease-spring)] hover:-translate-y-0.5 motion-reduce:transition-none motion-reduce:hover:translate-y-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--theme-accent)] ${
            lifted ? 'max-md:bottom-24' : ''
          }`}
        >
          <span aria-hidden="true">🎁</span>
          Рулетка
        </button>
      )}
      {open && <RouletteModal onClose={close} />}
    </>
  )
}
