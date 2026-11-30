'use client'

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { getGiftAddons } from '@/lib/api'
import {
  GIFT_CARD_SLUG,
  GIFT_WRAP_SLUG,
  normalizeGiftMessage,
  type GiftAddon,
} from '@ximi4ka-shop/shared/types/giftAddons'

// Добавки к заказу: открытка и подарочная упаковка. Отметки и текст открытки
// живут в localStorage (как выбор подарка в lib/gift.ts); цены и наличие —
// из api, сервер перепроверяет всё при оформлении.
export interface GiftAddonsState {
  card: boolean
  wrap: boolean
  message: string
}

export const EMPTY_GIFT_ADDONS: GiftAddonsState = { card: false, wrap: false, message: '' }

const STORAGE_KEY = 'ximi4ka-shop-gift-addons'
const EVENT_NAME = 'gift-addons-updated'

function parseState(raw: string | null): GiftAddonsState {
  if (!raw) return EMPTY_GIFT_ADDONS
  try {
    const value: unknown = JSON.parse(raw)
    if (typeof value !== 'object' || value === null) return EMPTY_GIFT_ADDONS
    const { card, wrap, message } = value as Record<string, unknown>
    return {
      card: card === true,
      wrap: wrap === true,
      message: typeof message === 'string' ? message : '',
    }
  } catch {
    return EMPTY_GIFT_ADDONS
  }
}

export function saveGiftAddons(state: GiftAddonsState | null): void {
  if (typeof window === 'undefined') return
  try {
    if (state) window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
    else window.localStorage.removeItem(STORAGE_KEY)
  } catch {
    // Хранилище закрыто (приватный режим): выбор не сохраняется — резервного хранения в памяти нет,
    // после перезагрузки страницы он сбросится.
  }
  window.dispatchEvent(new CustomEvent(EVENT_NAME))
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener(EVENT_NAME, onChange)
  window.addEventListener('storage', onChange)
  return () => {
    window.removeEventListener(EVENT_NAME, onChange)
    window.removeEventListener('storage', onChange)
  }
}

// Снимок — сырая строка: примитив сравнивается по значению.
function getRawSnapshot(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEY)
  } catch {
    return null
  }
}

export function useGiftAddons(): [GiftAddonsState, (s: GiftAddonsState | null) => void] {
  const raw = useSyncExternalStore(subscribe, getRawSnapshot, () => null)
  const set = useCallback((s: GiftAddonsState | null) => saveGiftAddons(s), [])
  const state = useMemo(() => parseState(raw), [raw])
  return [state, set]
}

// Один запрос на страницу: промис и результат живут в модуле. Ошибка — «добавок
// нет» (блок не показывается), а не вечная загрузка.
let cached: GiftAddon[] | null = null
let pending: Promise<GiftAddon[]> | null = null

function loadAvailable(): Promise<GiftAddon[]> {
  pending ??= getGiftAddons()
    .catch(() => [] as GiftAddon[])
    .then((list) => {
      cached = list
      return list
    })
  return pending
}

const refreshListeners = new Set<(list: GiftAddon[]) => void>()

/** Сбросить кеш и перечитать список добавок (добавку сняли с продажи, пока покупатель оформлял заказ). */
export function refreshGiftAddons(): Promise<GiftAddon[]> {
  cached = null
  pending = null
  return loadAvailable().then((list) => {
    refreshListeners.forEach((fn) => fn(list))
    return list
  })
}

/** Ids товаров из `details` ошибки чекаута (`productIds` или `items[].productId`). */
export function productIdsFromCheckoutError(details: unknown): string[] {
  if (typeof details !== 'object' || details === null) return []
  const d = details as { productIds?: unknown; items?: unknown }
  const ids: string[] = []
  if (Array.isArray(d.productIds)) {
    for (const id of d.productIds) if (typeof id === 'string') ids.push(id)
  }
  if (Array.isArray(d.items)) {
    for (const it of d.items) {
      const id = (it as { productId?: unknown } | null)?.productId
      if (typeof id === 'string') ids.push(id)
    }
  }
  return ids
}

export function resetGiftAddonsCacheForTests(): void {
  refreshListeners.clear()
  cached = null
  pending = null
}

/** Доступные добавки; null — ещё загружаются. `enabled: false` — не запрашивать (закрытый drawer). */
export function useAvailableGiftAddons(enabled = true): GiftAddon[] | null {
  const [list, setList] = useState<GiftAddon[] | null>(cached)
  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    const apply = (l: GiftAddon[]) => {
      if (!cancelled) setList(l)
    }
    void loadAvailable().then(apply)
    refreshListeners.add(apply)
    return () => {
      cancelled = true
      refreshListeners.delete(apply)
    }
  }, [enabled])
  return list
}

/** Отмеченные добавки, которые ещё можно купить (в порядке api); без ответа api — пусто. */
export function selectedGiftAddons(
  state: GiftAddonsState,
  available: readonly GiftAddon[] | null,
): GiftAddon[] {
  if (!available) return []
  return available.filter(
    (a) => (a.slug === GIFT_CARD_SLUG && state.card) || (a.slug === GIFT_WRAP_SLUG && state.wrap),
  )
}

export function useSelectedGiftAddons(enabled = true): {
  selected: GiftAddon[]
  addonsRub: number
  giftMessage: string | undefined
} {
  const [state] = useGiftAddons()
  const available = useAvailableGiftAddons(enabled)
  return useMemo(() => {
    const selected = selectedGiftAddons(state, available)
    const addonsRub = selected.reduce((sum, a) => sum + a.priceRub, 0)
    const hasCard = selected.some((a) => a.slug === GIFT_CARD_SLUG)
    const text = hasCard ? normalizeGiftMessage(state.message) : ''
    return { selected, addonsRub, giftMessage: text ? text : undefined }
  }, [state, available])
}
