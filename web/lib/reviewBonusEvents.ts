// Сигнал «очередь заявок на бонус изменилась»: меню админки перечитывает счётчик.
export const REVIEW_BONUS_CHANGED = 'ximi4ka:review-bonus-changed'

export function notifyReviewBonusChanged(): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent(REVIEW_BONUS_CHANGED))
}
