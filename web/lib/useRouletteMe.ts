'use client'

import { useCallback, useEffect, useSyncExternalStore } from 'react'
import type { RouletteMe, RouletteSpinView } from '@ximi4ka-shop/shared/types/roulette'
import { attachRoulette } from '@/lib/accountApi'
import { getRouletteMe } from '@/lib/api'
import { OPEN_CART_EVENT } from '@/lib/cart'
import { hasSignedInCookie } from '@/lib/signedInHint'

// Состояние рулетки покупателя для окна, значка и корзины. Один общий кеш на вкладку:
// все потребители читают один ответ /me и один запрос на всех (запрос в полёте
// переиспользуется). Публичные страницы — ISR, поэтому «вошёл» узнаём в браузере по
// читаемой CSRF-cookie, а не на сервере.
//
// Запросы к рулетке идут ТОЛЬКО из браузера (см. getRouletteMe): так api видит IP
// покупателя, а не контейнера web.

let cache: RouletteMe | null = null
let inflight: Promise<void> | null = null
// Поколение локальных записей (setSpin, ответ привязки): ответ /me, ушедший раньше
// последней такой записи, старше её и в кеш не ложится.
let generation = 0
const listeners = new Set<() => void>()
// Спины, для которых привязка уже пробовалась: ключ — expiresAt + slug приза.
const attachTried = new Set<string>()

function emit(next: RouletteMe | null): void {
  cache = next
  listeners.forEach((l) => l())
}

/** Свежие данные из этой вкладки (спин, привязка) — старые ответы /me их не затрут. */
function emitLocal(next: RouletteMe): void {
  generation += 1
  emit(next)
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/**
 * Вошёл, а спин этого браузера ещё не на аккаунте — привязываем (не больше раза на один
 * спин). Ответ заменяет спин; сбой привязки молчит: спин остаётся как был.
 */
function maybeAttach(me: RouletteMe): void {
  const spin = me.spin
  if (!spin || spin.attachedToAccount || !hasSignedInCookie()) return
  const key = `${spin.expiresAt}|${spin.prize.slug}`
  if (attachTried.has(key)) return
  attachTried.add(key)
  void attachRoulette()
    .then((attached) => {
      if (attached)
        emitLocal({ rouletteEnabled: cache?.rouletteEnabled ?? me.rouletteEnabled, spin: attached })
    })
    .catch(() => {})
}

function load(): Promise<void> {
  if (inflight) return inflight
  const startedAt = generation
  inflight = getRouletteMe()
    .then((me) => {
      if (generation !== startedAt) return // пока шёл запрос, вкладка записала свежее
      emit(me)
      maybeAttach(me)
    })
    // api недоступен: на первом запросе окно и значок просто не показываются, а
    // неудачный повтор оставляет прежний ответ.
    .catch(() => {
      if (cache === null) emit(null)
    })
    .finally(() => {
      inflight = null
    })
  return inflight
}

/** Спин из кеша вкладки без запроса (чекаут берёт имя приза для страницы заказа). */
export function cachedRouletteSpin(): RouletteSpinView | null {
  return cache?.spin ?? null
}

/** Только для тестов. */
export function resetRouletteMeCache(): void {
  cache = null
  inflight = null
  generation = 0
  attachTried.clear()
  listeners.clear()
}

export interface UseRouletteMe {
  /** null — ответа ещё нет или api недоступен. */
  me: RouletteMe | null
  /** Положить свежий спин (после «Крутить») в общий кеш. */
  setSpin(spin: RouletteSpinView): void
  refresh(): Promise<void>
}

export function useRouletteMe(opts: { refreshOnMount?: boolean } = {}): UseRouletteMe {
  const { refreshOnMount = false } = opts
  const me = useSyncExternalStore(
    subscribe,
    () => cache,
    () => null,
  )

  useEffect(() => {
    // Кеш пуст — первый запрос; кеш есть, но потребитель просит свежие данные
    // (корзина после входа: layout при клиентском переходе не перемонтируется).
    if (cache === null || refreshOnMount) void load()
    const onOpenCart = () => void load()
    window.addEventListener(OPEN_CART_EVENT, onOpenCart)
    return () => window.removeEventListener(OPEN_CART_EVENT, onOpenCart)
  }, [refreshOnMount])

  const setSpin = useCallback((spin: RouletteSpinView) => {
    const next = { rouletteEnabled: cache?.rouletteEnabled ?? true, spin }
    emitLocal(next)
    maybeAttach(next)
  }, [])

  return { me, setSpin, refresh: load }
}
