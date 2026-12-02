import type { RouletteCheckoutOutcome } from '@ximi4ka-shop/shared/types/roulette'

// Что чекаут сделал с призом рулетки (поле `roulette` ответа) — для одной строки на
// странице заказа (?new=1). Ответ чекаута знает только эта вкладка, а страница заказа
// открывается следом — сразу или после банка, — поэтому исход лежит в sessionStorage
// по номеру заказа. Имя приза — из ответа чекаута (rouletteName, снимок строки приза).

const STORAGE_PREFIX = 'ximi4ka-roulette-outcome:'

const OUTCOMES: readonly RouletteCheckoutOutcome[] = [
  'applied',
  'below_threshold',
  'out_of_stock',
  'phone_used',
  'expired',
  'claimed',
]

export interface StoredRouletteOutcome {
  outcome: RouletteCheckoutOutcome
  prizeName: string | null
}

/** После успешного чекаута. Поля `roulette` нет (спина не было) — ничего не пишем. */
export function rememberRouletteOutcome(
  orderNumber: string,
  outcome: RouletteCheckoutOutcome | undefined,
  prizeName: string | null,
): void {
  if (!outcome) return
  try {
    const value: StoredRouletteOutcome = { outcome, prizeName }
    window.sessionStorage.setItem(STORAGE_PREFIX + orderNumber, JSON.stringify(value))
  } catch {
    // хранилище недоступно — строки на странице заказа просто не будет
  }
}

export function readRouletteOutcome(orderNumber: string): StoredRouletteOutcome | null {
  try {
    const raw = window.sessionStorage.getItem(STORAGE_PREFIX + orderNumber)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { outcome?: unknown; prizeName?: unknown } | null
    if (!parsed || !OUTCOMES.includes(parsed.outcome as RouletteCheckoutOutcome)) return null
    return {
      outcome: parsed.outcome as RouletteCheckoutOutcome,
      prizeName: typeof parsed.prizeName === 'string' ? parsed.prizeName : null,
    }
  } catch {
    return null
  }
}

/** Строка для покупателя; ниже порога — ничего (корзина про это уже говорила). */
export function rouletteOutcomeText({ outcome, prizeName }: StoredRouletteOutcome): string | null {
  switch (outcome) {
    case 'applied':
      return prizeName
        ? `🎰 Приз рулетки «${prizeName}» поедет с заказом`
        : '🎰 Приз рулетки поедет с заказом'
    case 'phone_used':
      return 'Приз рулетки не добавлен: на этот номер уже оформлен заказ с призом'
    case 'claimed':
      return 'Приз рулетки уже в другом вашем заказе'
    case 'out_of_stock':
      return 'Приз закончился на складе — напишите нам'
    case 'expired':
      return 'Срок приза истёк'
    case 'below_threshold':
      return null
  }
}
