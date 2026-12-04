import type { CheckoutAccountOutcome } from '@ximi4ka-shop/shared'

// Итог галочки «Создать личный кабинет» переживает уход на оплату: чекаут кладёт его
// в sessionStorage, страница «Заказ принят» показывает один раз и забывает.
const KEY = 'ximi4ka-checkout-account'

export function saveCheckoutAccountNotice(outcome: CheckoutAccountOutcome | undefined): void {
  try {
    if (outcome) window.sessionStorage.setItem(KEY, outcome)
    else window.sessionStorage.removeItem(KEY)
  } catch {
    // Приватный режим без хранилища — без подсказки, заказ важнее.
  }
}

export function takeCheckoutAccountNotice(): CheckoutAccountOutcome | null {
  try {
    const v = window.sessionStorage.getItem(KEY)
    window.sessionStorage.removeItem(KEY)
    return v === 'created' || v === 'exists' ? v : null
  } catch {
    return null
  }
}
