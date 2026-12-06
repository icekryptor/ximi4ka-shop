import { In, type EntityManager } from 'typeorm'
import {
  ROULETTE_DIGITAL_PRIZE_SLUGS,
  type RouletteCheckoutOutcome,
  type RouletteTier,
} from '@ximi4ka-shop/shared/types/roulette'
import { AppDataSource } from '../../config/dataSource.js'
import type { Order } from '../../entities/Order.js'
import { Product } from '../../entities/Product.js'
import { GIFT_THRESHOLD_RUB } from '../gift.js'

// Приз рулетки в заказе (версия 2). Чекаут вошедшего покупателя кладёт приз строкой
// за 0 ₽, если спин аккаунта не истёк и не использован, за товары платят от порога
// подарка, товар приза в наличии и на этот номер телефона другого приза нет. Спин
// забирает заказ при создании (claimed_order_id); неоплаченный заказ, который не
// оплатился или отменён, приз возвращает (решение владельца V1, R1–R4).

/**
 * Номер для правила «1 приз на телефон» (M1): добавочный («доб», «ext», «#» и всё после)
 * отбрасывается, остаются цифры; ведущие 00 (международный выход) снимаются; у 11 цифр
 * ведущая 8 → 7; 10 цифр с 9 в начале (номер без кода страны) получают 7. Правило в SQL —
 * phoneKeySql, держать их одинаковыми.
 */
export function phoneKey(phone: string): string {
  return phone
    .replace(/(доб|ext|#).*$/i, '')
    .replace(/\D/g, '')
    .replace(/^00/, '')
    .replace(/^8(\d{10})$/, '7$1')
    .replace(/^(9\d{9})$/, '7$1')
}

/**
 * То же правило в SQL — для номеров, записанных в заказах как угодно. Регистр «доб»/«ext»
 * перечислен классами: флаг 'i' у кириллицы зависит от локали базы.
 */
export function phoneKeySql(expr: string): string {
  const main = `regexp_replace(${expr}, '([дД][оО][бБ]|[eE][xX][tT]|#).*$', '')`
  const digits = `regexp_replace(${main}, '\\D', '', 'g')`
  const noExit = `regexp_replace(${digits}, '^00', '')`
  const ru = `regexp_replace(${noExit}, '^8(\\d{10})$', '7\\1')`
  return `regexp_replace(${ru}, '^(9\\d{9})$', '7\\1')`
}

const PHONE_KEY_SQL = phoneKeySql('o.customer_phone')

export type RoulettePrizeCandidate =
  | { kind: 'apply'; spinId: string; tier: RouletteTier; product: Product }
  | { kind: 'skip'; outcome: Exclude<RouletteCheckoutOutcome, 'applied' | 'claimed'> }

/**
 * Приз на этом номере уже держит заказ (только тот, за кем спин числится сейчас — R4).
 * Свой спин не считается: его, пока шла проверка, мог забрать параллельный чекаут того
 * же покупателя — это исход claimed, а не phone_used.
 */
async function phoneHoldsPrize(
  em: EntityManager,
  key: string,
  ownSpinId: string | null = null,
): Promise<boolean> {
  const rows = (await em.query(
    `SELECT 1 FROM roulette_spins s JOIN orders o ON o.id = s.claimed_order_id
      WHERE ${PHONE_KEY_SQL} = $1 AND s.id IS DISTINCT FROM $2 LIMIT 1`,
    [key, ownSpinId],
  )) as unknown[]
  return rows.length > 0
}

/** Номера одного телефона забирают приз по очереди — до конца транзакции. */
async function lockPhone(em: EntityManager, key: string): Promise<void> {
  await em.query(`SELECT pg_advisory_xact_lock(hashtext('roulette-phone:' || $1))`, [key])
}

/**
 * Товар приза, если его можно выдать: в наличии, не добавка и опубликован — кроме
 * нефизических призов (ROULETTE_DIGITAL_PRIZE_SLUGS), они без публикации. softDelete
 * скрывает удалённый товар из findOneBy — он тоже недоступен. Те же условия у показа
 * спина (toSpinView) и у пулов.
 */
export function findPrizeProduct(em: EntityManager, productId: string): Promise<Product | null> {
  return em.getRepository(Product).findOneBy([
    { id: productId, isPublished: true, stockStatus: 'in_stock', isAddon: false },
    {
      id: productId,
      slug: In([...ROULETTE_DIGITAL_PRIZE_SLUGS]),
      stockStatus: 'in_stock',
      isAddon: false,
    },
  ])
}

/**
 * Предварительная проверка до транзакции чекаута. null — у аккаунта нет
 * неиспользованного спина (поля roulette в ответе нет). Порядок причин: срок, порог,
 * наличие товара, телефон.
 */
export async function findRoulettePrizeForCheckout(
  customerId: string,
  goodsRub: number,
  phone: string,
): Promise<RoulettePrizeCandidate | null> {
  const em = AppDataSource.manager
  const [spin] = (await em.query(
    `SELECT id, tier, prize_product_id, expires_at <= now() AS expired
       FROM roulette_spins WHERE customer_id = $1 AND claimed_order_id IS NULL`,
    [customerId],
  )) as { id: string; tier: RouletteTier; prize_product_id: string | null; expired: boolean }[]
  if (!spin) return null
  if (spin.expired) return { kind: 'skip', outcome: 'expired' }
  if (goodsRub < GIFT_THRESHOLD_RUB) return { kind: 'skip', outcome: 'below_threshold' }
  const product = spin.prize_product_id ? await findPrizeProduct(em, spin.prize_product_id) : null
  if (!product) return { kind: 'skip', outcome: 'out_of_stock' }
  if (await phoneHoldsPrize(em, phoneKey(phone), spin.id)) {
    return { kind: 'skip', outcome: 'phone_used' }
  }
  return { kind: 'apply', spinId: spin.id, tier: spin.tier, product }
}

/**
 * Окончательная проверка в транзакции чекаута, до сохранения заказа: замок телефона,
 * строка спина под FOR UPDATE, перепроверка «не использован», срока и телефона.
 * Параллельный чекаут того же покупателя ждёт замок и видит спин уже занятым — claimed.
 * Замок аккаунта (lockRouletteCustomer) вызывающий берёт раньше — до вставки заказа.
 */
export async function reserveRoulettePrize(
  em: EntityManager,
  spinId: string,
  phone: string,
): Promise<'applied' | 'claimed' | 'expired' | 'phone_used'> {
  const key = phoneKey(phone)
  await lockPhone(em, key)
  const [row] = (await em.query(
    `SELECT claimed_order_id IS NULL AS free, expires_at > now() AS live
       FROM roulette_spins WHERE id = $1 FOR UPDATE`,
    [spinId],
  )) as { free: boolean; live: boolean }[]
  if (!row || !row.free) return 'claimed'
  if (!row.live) return 'expired'
  if (await phoneHoldsPrize(em, key)) return 'phone_used'
  return 'applied'
}

/** Спин забран заказом — в той же транзакции, что строка приза. */
export async function markRoulettePrizeClaimed(
  em: EntityManager,
  spinId: string,
  orderId: string,
): Promise<void> {
  await em.query(
    `UPDATE roulette_spins SET claimed_order_id = $2, claimed_at = now() WHERE id = $1`,
    [spinId, orderId],
  )
}

/**
 * Неоплаченный заказ не оплатился или отменён — приз возвращается покупателю в пределах
 * его 7 дней (V1). Спин без аккаунта (проигравший при слиянии) не возвращается, а гаснет:
 * иначе его cookie привязала бы второй приз к новому аккаунту.
 */
export async function releaseRoulettePrize(em: EntityManager, orderId: string): Promise<void> {
  await em.query(
    `UPDATE roulette_spins
        SET claimed_order_id = NULL,
            claimed_at = NULL,
            expires_at = CASE WHEN customer_id IS NULL
                              THEN LEAST(expires_at, now()) ELSE expires_at END
      WHERE claimed_order_id = $1`,
    [orderId],
  )
}

/**
 * Заказ, вернувший приз, всё же оплачен (поздний вебхук, ручная оплата — R3). Спин
 * аккаунта свободен и жив — заказ забирает его снова всегда, иначе свободный спин дал бы
 * аккаунту второй приз без всякого сигнала: 'reclaimed', а если на этот номер приз уже
 * держит другой заказ — 'reclaimed_phone_used'. Спин не забрать (ушёл в другой заказ,
 * истёк, у заказа нет аккаунта) — 'double_prize'. В обоих сигнальных исходах строка
 * приза остаётся, решает менеджер. 'none' — в заказе нет строки приза или он и так
 * держит спин.
 */
export type RouletteReclaimResult = 'none' | 'reclaimed' | 'reclaimed_phone_used' | 'double_prize'

export async function reclaimRoulettePrize(
  em: EntityManager,
  order: Pick<Order, 'id' | 'customerId' | 'customerPhone'>,
): Promise<RouletteReclaimResult> {
  const line = (await em.query(
    `SELECT 1 FROM order_items WHERE order_id = $1 AND gift_source = 'roulette' LIMIT 1`,
    [order.id],
  )) as unknown[]
  if (line.length === 0) return 'none'
  const held = (await em.query(`SELECT 1 FROM roulette_spins WHERE claimed_order_id = $1`, [
    order.id,
  ])) as unknown[]
  if (held.length > 0) return 'none'
  if (!order.customerId) return 'double_prize'
  // Замок аккаунта здесь не берём: строка заказа уже заблокирована, а слияние берёт
  // замок аккаунта раньше строк заказов — встречный порядок дал бы взаимную блокировку.
  const key = phoneKey(order.customerPhone)
  await lockPhone(em, key)
  // UPDATE через em.query отдаёт [строки, число изменённых].
  const [rows] = (await em.query(
    `UPDATE roulette_spins SET claimed_order_id = $2, claimed_at = now()
      WHERE customer_id = $1 AND claimed_order_id IS NULL AND expires_at > now()
      RETURNING id`,
    [order.customerId, order.id],
  )) as [{ id: string }[], number]
  const spin = rows[0]
  if (!spin) return 'double_prize'
  return (await phoneHoldsPrize(em, key, spin.id)) ? 'reclaimed_phone_used' : 'reclaimed'
}

/** Сигналить ли менеджеру о втором призе после позднего платежа. */
export function isDoublePrize(result: RouletteReclaimResult): boolean {
  return result === 'double_prize' || result === 'reclaimed_phone_used'
}
