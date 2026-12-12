// Промокоды. Пока коды зашиты здесь, позже переедут в таблицу и админку.
// Скидка берётся с суммы товаров после оптовых скидок; доставка и порог бесплатной
// доставки считаются от суммы ДО промокода. Единый источник для api и web.
//
// Два вида кодов:
// — percent: процент от суммы товаров (RENATA2026);
// — per_unit: партнёрский код — фиксированная скидка с каждой штуки товара по его
//   категории и такое же вознаграждение партнёру (решение владельца 12.12.2026:
//   MARKOV — 200 ₽ с набора, 400 ₽ с комбо, реактивы и оборудование без скидки).
//   Вознаграждение пишется в заказ (partner_reward_rub), сводка — в админке «Партнёры».

export interface PercentPromo {
  kind: 'percent'
  code: string
  percent: number
}

export interface PerUnitRule {
  /** Слаг категории товара. */
  category: string
  /** Скидка покупателю с одной штуки, ₽. */
  offRub: number
  /** Вознаграждение партнёру с одной штуки, ₽. */
  rewardRub: number
  /** Для подписи у поля промокода: «−400 ₽ на комбо». */
  label: string
}

export interface PerUnitPromo {
  kind: 'per_unit'
  code: string
  /** По порядку: товар считается по первой совпавшей категории. */
  rules: readonly PerUnitRule[]
}

export type Promo = PercentPromo | PerUnitPromo

const PROMOS: Record<string, Promo> = {
  RENATA2026: { kind: 'percent', code: 'RENATA2026', percent: 5 },
  // Первый партнёр. Комбо раньше наборов: товар в обеих категориях — по ставке комбо.
  MARKOV: {
    kind: 'per_unit',
    code: 'MARKOV',
    rules: [
      { category: 'combo', offRub: 400, rewardRub: 400, label: 'на комбо' },
      { category: 'kits', offRub: 200, rewardRub: 200, label: 'на наборы' },
    ],
  },
}

export function normalizePromoCode(raw: string): string {
  return raw.trim().toUpperCase()
}

export function findPromo(raw: string): Promo | null {
  const code = normalizePromoCode(raw)
  return Object.hasOwn(PROMOS, code) ? PROMOS[code] : null
}

/** Скидка в целых рублях: процент от суммы товаров, не больше самой суммы. */
export function promoDiscountRub(goodsRub: number, percent: number): number {
  if (goodsRub <= 0) return 0
  return Math.min(goodsRub, Math.round((goodsRub * percent) / 100))
}

export interface PromoLine {
  quantity: number
  /** Сумма строки после оптовых скидок, ₽. */
  lineTotalRub: number
  /** Слаги категорий товара. */
  categories: readonly string[]
}

export interface PromoAmounts {
  /** Скидка покупателю, ₽. */
  discountRub: number
  /** Вознаграждение партнёру, ₽ (у процентных кодов — 0). */
  rewardRub: number
}

/** Скидка и вознаграждение партнёру по строкам корзины (только товары, без добавок). */
export function promoAmounts(promo: Promo, lines: readonly PromoLine[]): PromoAmounts {
  if (promo.kind === 'percent') {
    const goodsRub = lines.reduce((sum, l) => sum + l.lineTotalRub, 0)
    return { discountRub: promoDiscountRub(goodsRub, promo.percent), rewardRub: 0 }
  }
  let discountRub = 0
  let rewardRub = 0
  for (const line of lines) {
    const rule = promo.rules.find((r) => line.categories.includes(r.category))
    if (!rule || line.quantity <= 0) continue
    // Каждая штука остаётся не дешевле 1 ₽ — как у оптовых скидок; иначе чек
    // получил бы позицию за 0 ₽.
    const maxOffRub = Math.max(0, line.lineTotalRub - line.quantity)
    discountRub += Math.min(rule.offRub * line.quantity, maxOffRub)
    rewardRub += rule.rewardRub * line.quantity
  }
  return { discountRub, rewardRub }
}

/** Подпись к применённому коду: «−5%» или «−400 ₽ на комбо, −200 ₽ на наборы». */
export function promoLabel(promo: Promo): string {
  if (promo.kind === 'percent') return `−${promo.percent}%`
  return promo.rules.map((r) => `−${r.offRub} ₽ ${r.label}`).join(', ')
}

/** Партнёрские коды (с вознаграждением) — по ним строится отчёт в админке. */
export const PARTNER_PROMO_CODES: readonly string[] = Object.values(PROMOS)
  .filter((p) => p.kind === 'per_unit')
  .map((p) => p.code)

// Отчёт «Партнёры» (GET /api/admin/partners?from&to): оплаченные заказы по
// партнёрским кодам, дата — оплаты по Москве, оба дня включительно.
export interface PartnerReportOrder {
  id: string
  orderNumber: string
  status: string
  /** ISO-время оплаты. */
  paidAt: string
  totalRub: number
  promoDiscountRub: number
  partnerRewardRub: number
}

export interface PartnerReportCode {
  code: string
  /** Оплаченные заказы за период, новые сверху. */
  orders: PartnerReportOrder[]
  /** Вознаграждение за период, ₽. */
  rewardRub: number
  /** Скидка покупателям за период, ₽. */
  discountRub: number
  /** Вознаграждение за всё время (оплаченные, не отменённые), ₽. */
  lifetimeRewardRub: number
  /** Оформлены с кодом, но ещё не оплачены (за всё время). */
  pendingOrders: number
}

export interface PartnerReport {
  from: string
  to: string
  codes: PartnerReportCode[]
}
