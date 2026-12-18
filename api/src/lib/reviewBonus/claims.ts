import type { EntityManager } from 'typeorm'
import { REVIEW_BONUS_COINS, type AccountReviewBonus } from '@ximi4ka-shop/shared/types/coins'
import { PAID_ORDER_STATUSES } from '@ximi4ka-shop/shared/types/order'
import { conflict, forbidden } from '../../routes/errors.js'
import { getSettings } from '../settings.js'

export const REVIEW_BONUS_PLATFORM = 'yandex'

// Ключ идемпотентности записи журнала химикоинов: один бонус на аккаунт и площадку.
export function reviewBonusKey(customerId: string): string {
  return `review_bonus:${REVIEW_BONUS_PLATFORM}:${customerId}`
}

// Бонус открыт, когда включены химикоины, сам бонус и задана ссылка на форму отзыва
// (то же правило, что в публичных настройках).
export async function isReviewBonusOpen(): Promise<{ open: boolean; yandexUrl: string }> {
  const s = await getSettings()
  const yandexUrl = s.reviewBonusYandexUrl
  return { open: s.coinsEnabled && s.reviewBonusEnabled && yandexUrl !== '', yandexUrl }
}

export async function hasPaidOrder(em: EntityManager, customerId: string): Promise<boolean> {
  const rows = await em.query(
    `SELECT 1 FROM orders
      WHERE customer_id = $1 AND status = ANY($2) AND deleted_at IS NULL
      LIMIT 1`,
    [customerId, [...PAID_ORDER_STATUSES]],
  )
  return rows.length > 0
}

interface ClaimRow {
  status: AccountReviewBonus['status']
  proof: string
  reject_reason: string | null
}

async function readClaim(em: EntityManager, customerId: string): Promise<ClaimRow | undefined> {
  const rows = await em.query(
    `SELECT status, proof, reject_reason FROM review_bonus_claims
      WHERE customer_id = $1 AND platform = $2`,
    [customerId, REVIEW_BONUS_PLATFORM],
  )
  return rows[0]
}

function toView(claim: ClaimRow | undefined, eligible: boolean): AccountReviewBonus {
  return {
    status: claim?.status ?? 'none',
    eligible,
    proof: claim?.proof ?? null,
    rejectReason: claim?.reject_reason ?? null,
    coins: REVIEW_BONUS_COINS,
  }
}

export async function getAccountReviewBonus(
  em: EntityManager,
  customerId: string,
): Promise<AccountReviewBonus> {
  const [claim, eligible] = await Promise.all([
    readClaim(em, customerId),
    hasPaidOrder(em, customerId),
  ])
  return toView(claim, eligible)
}

// Подача заявки. Вызывать внутри транзакции: строка заявки берётся FOR UPDATE, а
// гонку двух первых подач (строки ещё нет) гасит ON CONFLICT по (customer_id, platform).
export async function submitReviewBonusClaim(
  em: EntityManager,
  customerId: string,
  proof: string,
): Promise<AccountReviewBonus> {
  if (!(await hasPaidOrder(em, customerId))) {
    throw forbidden('no_paid_order', 'Бонус доступен после первого оплаченного заказа')
  }
  const locked = await em.query(
    `SELECT status FROM review_bonus_claims
      WHERE customer_id = $1 AND platform = $2 FOR UPDATE`,
    [customerId, REVIEW_BONUS_PLATFORM],
  )
  if (locked[0]?.status === 'approved') {
    throw conflict('already_approved', 'Бонус за отзыв уже начислен')
  }
  const rows: ClaimRow[] = await em.query(
    `INSERT INTO review_bonus_claims (customer_id, platform, proof, status)
     VALUES ($1, $2, $3, 'pending')
     ON CONFLICT (customer_id, platform) DO UPDATE
       SET proof = EXCLUDED.proof, status = 'pending', reject_reason = NULL,
           reviewed_by = NULL, reviewed_at = NULL, updated_at = now()
       WHERE review_bonus_claims.status <> 'approved'
     RETURNING status, proof, reject_reason`,
    [customerId, REVIEW_BONUS_PLATFORM, proof],
  )
  // Пусто — между проверкой и записью заявку успели одобрить.
  if (rows.length === 0) throw conflict('already_approved', 'Бонус за отзыв уже начислен')
  return toView(rows[0], true)
}
