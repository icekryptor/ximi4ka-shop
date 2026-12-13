// Промокоды. Пока коды зашиты здесь, позже переедут в таблицу и админку.
// Скидка берётся с суммы товаров после оптовых скидок; доставка и порог бесплатной
// доставки считаются от суммы ДО промокода. Единый источник для api и web.
//
// Два вида кодов:
// — percent: процент от суммы товаров (RENATA2026);
// — partner: партнёрский код — фиксированная скидка с каждой штуки по слагу товара
//   и вознаграждение партнёру процентом от оплаченного за все товары заказа.
//   Вознаграждение пишется в заказ (partner_reward_rub), сводка — в админке «Партнёры».

export interface PercentPromo {
  kind: 'percent'
  code: string
  percent: number
}

export interface PartnerPromo {
  kind: 'partner'
  code: string
  /** Скидка покупателю с одной штуки по слагу товара, ₽; остальные товары без скидки. */
  offRubBySlug: Readonly<Record<string, number>>
  /** Вознаграждение партнёру: процент от оплаченного за ВСЕ товары заказа (после скидок, без доставки). */
  rewardPercent: number
  /** Подпись у поля промокода. */
  label: string
}

export type Promo = PercentPromo | PartnerPromo

// Партнёрские условия Маркова — общие для кодов MarkovC и MarkovO: скидка с каждой штуки по
// слагу и 10% партнёру. Слаги — как на проде; «Все четыре набора» и «Запас по 1 шт»
// не во всех категориях, поэтому по слагу.
const MARKOV_TERMS: Omit<PartnerPromo, 'code'> = {
  kind: 'partner',
  offRubBySlug: {
    'mini-himichka': 150,
    'himichka-30': 200,
    elektrohimichka: 200,
    'bolshoi-nabor-dlya-oge': 250,
    'himichka-i-elektrohimichka': 300,
    'vse-tri-nabora': 400,
    'all-4-kits': 500,
    'himichka-elektro-oge': 450,
    // «Запас всех реактивов по 1 шт» и «Запас всех реактивов» (по 2 шт)
    'zapas-reaktivov-1': 300,
    'zapas-vseh-reaktivov': 500,
  },
  rewardPercent: 10,
  label: 'скидка на наборы, комбо и запасы реактивов',
}

const PROMOS: Record<string, Promo> = {
  RENATA2026: { kind: 'percent', code: 'RENATA2026', percent: 5 },
  // Первый партнёр — Марков (12.12.2026), код MarkovC (13.12).
  MARKOVC: { ...MARKOV_TERMS, code: 'MARKOVC' },
  // MarkovO (13.12.2026) — условия те же; в отчёте «Партнёры» — отдельной карточкой.
  MARKOVO: { ...MARKOV_TERMS, code: 'MARKOVO' },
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
  /** Слаг товара. */
  slug: string
  quantity: number
  /** Сумма строки после оптовых скидок, ₽. */
  lineTotalRub: number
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
  let paidRub = 0
  for (const line of lines) {
    const offRub = Object.hasOwn(promo.offRubBySlug, line.slug) ? promo.offRubBySlug[line.slug] : 0
    // Каждая штука остаётся не дешевле 1 ₽ — как у оптовых скидок; иначе чек
    // получил бы позицию за 0 ₽.
    const maxOffRub = Math.max(0, line.lineTotalRub - line.quantity)
    const lineOffRub = line.quantity > 0 ? Math.min(offRub * line.quantity, maxOffRub) : 0
    discountRub += lineOffRub
    paidRub += Math.max(0, line.lineTotalRub - lineOffRub)
  }
  return { discountRub, rewardRub: Math.round((paidRub * promo.rewardPercent) / 100) }
}

/** Подпись к применённому коду: «−5%» или подпись партнёрского кода. */
export function promoLabel(promo: Promo): string {
  return promo.kind === 'percent' ? `−${promo.percent}%` : promo.label
}

/** Партнёрские коды (с вознаграждением) — по ним строится отчёт в админке. */
export const PARTNER_PROMO_CODES: readonly string[] = Object.values(PROMOS)
  .filter((p) => p.kind === 'partner')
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
