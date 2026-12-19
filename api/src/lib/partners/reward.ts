import type { EntityManager } from 'typeorm'
import { PAID_ORDER_STATUSES } from '@ximi4ka-shop/shared/types/order'
import {
  PARTNER_PROMO_CODES,
  type PartnerReport,
  type PartnerReportCode,
} from '@ximi4ka-shop/shared/types/promo'
import { AppDataSource } from '../../config/dataSource.js'

// Вознаграждение партнёру за заказ (orders.partner_reward_rub, миграция
// AddOrderPartnerReward). Колонки нет в сущности Order: контейнеры переключаются
// раньше миграций, и обычные запросы к orders в эти секунды не должны падать.
// Пока колонки нет, запись пропускается (с ошибкой в логе), чтение отдаёт 0.

const UNDEFINED_COLUMN = '42703'

function isMissingColumn(err: unknown): boolean {
  return (err as { code?: string } | null)?.code === UNDEFINED_COLUMN
}

/**
 * Записывает вознаграждение в заказ внутри транзакции оформления. Под точкой
 * сохранения: если колонки ещё нет, откатывается только эта запись, а заказ
 * оформляется — покупатель не должен страдать из-за выкатки.
 */
export async function savePartnerReward(
  em: EntityManager,
  orderId: string,
  rewardRub: number,
): Promise<void> {
  if (rewardRub <= 0) return
  await em.query('SAVEPOINT partner_reward')
  try {
    await em.query('UPDATE orders SET partner_reward_rub = $1 WHERE id = $2', [rewardRub, orderId])
    await em.query('RELEASE SAVEPOINT partner_reward')
  } catch (err) {
    await em.query('ROLLBACK TO SAVEPOINT partner_reward')
    if (!isMissingColumn(err)) throw err
    console.error('partner reward: колонки partner_reward_rub ещё нет, не записано', {
      orderId,
      rewardRub,
    })
  }
}

/** Вознаграждение партнёру по заказу; 0 — нет кода партнёра или колонки ещё нет. */
export async function partnerRewardRub(orderId: string): Promise<number> {
  try {
    const rows: Array<{ partner_reward_rub: number }> = await AppDataSource.query(
      'SELECT partner_reward_rub FROM orders WHERE id = $1',
      [orderId],
    )
    return rows[0]?.partner_reward_rub ?? 0
  } catch (err) {
    if (isMissingColumn(err)) return 0
    throw err
  }
}

const TZ = 'Europe/Moscow'

type OrderRow = {
  id: string
  order_number: string
  status: string
  paid_at: Date
  total_rub: number
  promo_discount_rub: number
  partner_reward_rub: number
  promo_code: string
}
type TotalRow = { promo_code: string; lifetime_reward: string; pending: string }

/**
 * Отчёт по партнёрским кодам: оплаченные заказы (paid, shipped, delivered) с
 * датой оплаты в периоде по Москве, from/to — YYYY-MM-DD включительно
 * (проверяет StatsQuerySchema). Отменённые после оплаты в отчёт не входят.
 */
export async function getPartnerReport(from: string, to: string): Promise<PartnerReport> {
  const codes = [...PARTNER_PROMO_CODES]
  const paid = [...PAID_ORDER_STATUSES]
  const [orderRows, totalRows]: [OrderRow[], TotalRow[]] = await Promise.all([
    AppDataSource.query(
      `WITH b AS (
         SELECT ($1::date)::timestamp AT TIME ZONE '${TZ}' AS s,
                (($2::date) + 1)::timestamp AT TIME ZONE '${TZ}' AS e
       )
       SELECT o.id, o.order_number, o.status, o.paid_at, o.total_rub,
              o.promo_discount_rub, o.partner_reward_rub, o.promo_code
         FROM orders o, b
        WHERE o.deleted_at IS NULL
          AND o.promo_code = ANY($3::text[])
          AND o.status = ANY($4::text[])
          AND o.paid_at >= b.s AND o.paid_at < b.e
        ORDER BY o.paid_at DESC`,
      [from, to, codes, paid],
    ),
    AppDataSource.query(
      `SELECT o.promo_code,
              COALESCE(SUM(o.partner_reward_rub) FILTER (WHERE o.status = ANY($2::text[])), 0) AS lifetime_reward,
              COUNT(*) FILTER (WHERE o.status = 'pending') AS pending
         FROM orders o
        WHERE o.deleted_at IS NULL AND o.promo_code = ANY($1::text[])
        GROUP BY o.promo_code`,
      [codes, paid],
    ),
  ])

  const result: PartnerReportCode[] = codes.map((code) => {
    const orders = orderRows
      .filter((r) => r.promo_code === code)
      .map((r) => ({
        id: r.id,
        orderNumber: r.order_number,
        status: r.status,
        paidAt: new Date(r.paid_at).toISOString(),
        totalRub: r.total_rub,
        promoDiscountRub: r.promo_discount_rub,
        partnerRewardRub: r.partner_reward_rub,
      }))
    const total = totalRows.find((t) => t.promo_code === code)
    return {
      code,
      orders,
      rewardRub: orders.reduce((sum, o) => sum + o.partnerRewardRub, 0),
      discountRub: orders.reduce((sum, o) => sum + o.promoDiscountRub, 0),
      lifetimeRewardRub: Number(total?.lifetime_reward ?? 0),
      pendingOrders: Number(total?.pending ?? 0),
    }
  })
  return { from, to, codes: result }
}

const MONTHS = [
  'январь',
  'февраль',
  'март',
  'апрель',
  'май',
  'июнь',
  'июль',
  'август',
  'сентябрь',
  'октябрь',
  'ноябрь',
  'декабрь',
]

/**
 * Итог по коду с начала текущего месяца по Москве до сегодня — для уведомления
 * партнёру. groupCodes — все коды партнёра (partnerGroupCodes): если их больше
 * одного, отдаём ещё и общий итог по ним (group).
 */
export async function partnerMonthTotals(
  code: string,
  now: Date,
  groupCodes: readonly string[] = [code],
): Promise<{
  label: string
  rewardRub: number
  orders: number
  group?: { rewardRub: number; orders: number }
}> {
  // en-CA даёт YYYY-MM-DD — формат периода отчёта.
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(now)
  const report = await getPartnerReport(`${today.slice(0, 8)}01`, today)
  const row = report.codes.find((c) => c.code === code)
  const groupRows = report.codes.filter((c) => groupCodes.includes(c.code))
  return {
    label: MONTHS[Number(today.slice(5, 7)) - 1],
    rewardRub: row?.rewardRub ?? 0,
    orders: row?.orders.length ?? 0,
    group:
      groupCodes.length > 1
        ? {
            rewardRub: groupRows.reduce((sum, c) => sum + c.rewardRub, 0),
            orders: groupRows.reduce((sum, c) => sum + c.orders.length, 0),
          }
        : undefined,
  }
}
