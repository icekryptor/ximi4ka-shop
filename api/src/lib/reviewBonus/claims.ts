import type { EntityManager } from 'typeorm'
import {
  REVIEW_BONUS_COINS,
  type AccountReviewBonus,
  type AdminReviewBonusClaim,
  type AdminReviewBonusPage,
  type ReviewBonusStatus,
} from '@ximi4ka-shop/shared/types/coins'
import { PAID_ORDER_STATUSES } from '@ximi4ka-shop/shared/types/order'
import { conflict, forbidden, notFound } from '../../routes/errors.js'
import { applyCoinTransaction } from '../coins/ledger.js'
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

// ---------------------------------------------------------------------------
// Админка: очередь и решения.

export const REVIEW_BONUS_PAGE_SIZE = 50

export interface ReviewDecision {
  claim: AdminReviewBonusClaim
  changed: boolean
  balance: number | null
}

interface AdminClaimRow {
  id: string
  customer_id: string
  email: string | null
  telegram_username: string | null
  name: string | null
  has_paid_order: boolean
  proof: string
  status: ReviewBonusStatus
  reject_reason: string | null
  reviewed_at: Date | null
  created_at: Date
  updated_at: Date
}

// Заявка с контактами покупателя и признаком оплаченного заказа (то же правило, что hasPaidOrder).
const ADMIN_CLAIM_SELECT = `
  SELECT r.id, r.customer_id, c.email, c.telegram_username, c.name,
         EXISTS (SELECT 1 FROM orders o
                  WHERE o.customer_id = r.customer_id AND o.status = ANY($1)
                    AND o.deleted_at IS NULL) AS has_paid_order,
         r.proof, r.status, r.reject_reason, r.reviewed_at, r.created_at, r.updated_at
    FROM review_bonus_claims r
    JOIN customers c ON c.id = r.customer_id`

function toAdminClaim(r: AdminClaimRow): AdminReviewBonusClaim {
  return {
    id: r.id,
    customerId: r.customer_id,
    customerEmail: r.email,
    customerTelegram: r.telegram_username,
    customerName: r.name,
    hasPaidOrder: r.has_paid_order,
    proof: r.proof,
    status: r.status,
    rejectReason: r.reject_reason,
    reviewedAt: r.reviewed_at?.toISOString() ?? null,
    createdAt: r.created_at.toISOString(),
    updatedAt: r.updated_at.toISOString(),
  }
}

async function readAdminClaim(em: EntityManager, id: string): Promise<AdminReviewBonusClaim> {
  const rows: AdminClaimRow[] = await em.query(`${ADMIN_CLAIM_SELECT} WHERE r.id = $2`, [
    [...PAID_ORDER_STATUSES],
    id,
  ])
  if (!rows[0]) throw notFound('claim_not_found', 'Заявка не найдена')
  return toAdminClaim(rows[0])
}

export async function listReviewBonusClaims(
  em: EntityManager,
  opts: { status: ReviewBonusStatus; page: number },
): Promise<AdminReviewBonusPage> {
  const offset = (opts.page - 1) * REVIEW_BONUS_PAGE_SIZE
  const [total, rows]: [{ n: number }[], AdminClaimRow[]] = await Promise.all([
    em.query('SELECT COUNT(*)::int AS n FROM review_bonus_claims WHERE status = $1', [opts.status]),
    em.query(
      `${ADMIN_CLAIM_SELECT}
        WHERE r.status = $2
        ORDER BY r.updated_at DESC, r.id DESC
        LIMIT ${REVIEW_BONUS_PAGE_SIZE} OFFSET $3`,
      [[...PAID_ORDER_STATUSES], opts.status, offset],
    ),
  ])
  return {
    items: rows.map(toAdminClaim),
    total: total[0].n,
    page: opts.page,
    pageSize: REVIEW_BONUS_PAGE_SIZE,
  }
}

export async function countPendingReviewBonusClaims(em: EntityManager): Promise<number> {
  const rows: { n: number }[] = await em.query(
    `SELECT COUNT(*)::int AS n FROM review_bonus_claims WHERE status = 'pending'`,
  )
  return rows[0].n
}

// Строка заявки под блокировкой: параллельные решения по одной заявке идут по очереди,
// второе видит уже записанный статус. Вызывать внутри транзакции.
async function lockClaim(
  em: EntityManager,
  claimId: string,
): Promise<{ customer_id: string; status: ReviewBonusStatus }> {
  const rows = await em.query(
    'SELECT customer_id, status FROM review_bonus_claims WHERE id = $1 FOR UPDATE',
    [claimId],
  )
  if (!rows[0]) throw notFound('claim_not_found', 'Заявка не найдена')
  return rows[0]
}

// Подтверждение: 500 химикоинов один раз на аккаунт. Защита от двойного начисления —
// блокировка заявки, проверка журнала на любой review_bonus (в том числе перенесённый
// слиянием аккаунтов) и ключ идемпотентности журнала. Оплаченный заказ не проверяем:
// решает админ, в очереди он виден. Вызывать внутри транзакции.
export async function approveReviewBonusClaim(
  em: EntityManager,
  claimId: string,
  adminUserId: string,
): Promise<ReviewDecision> {
  const locked = await lockClaim(em, claimId)
  if (locked.status === 'approved') {
    return { claim: await readAdminClaim(em, claimId), changed: false, balance: null }
  }
  if (locked.status === 'rejected') {
    throw conflict('not_pending', 'Заявка уже отклонена')
  }
  const customerId = locked.customer_id
  // Строку покупателя — до проверки журнала (порядок как у слияния: заявки, потом
  // покупатели): иначе параллельное слияние успеет перенести сюда review_bonus между
  // проверкой и начислением.
  await em.query('SELECT 1 FROM customers WHERE id = $1 FOR UPDATE', [customerId])

  const existing: { id: string }[] = await em.query(
    `SELECT id FROM coin_transactions
      WHERE customer_id = $1 AND kind = 'review_bonus'
      ORDER BY created_at, id LIMIT 1`,
    [customerId],
  )
  let txId: string
  let changed = false
  let balance: number | null = null
  if (existing[0]) {
    txId = existing[0].id
  } else {
    const key = reviewBonusKey(customerId)
    const r = await applyCoinTransaction(em, {
      customerId,
      amount: REVIEW_BONUS_COINS,
      kind: 'review_bonus',
      idempotencyKey: key,
      comment: 'Отзыв в Яндексе',
      adminUserId,
    })
    const rows: { id: string }[] = await em.query(
      'SELECT id FROM coin_transactions WHERE idempotency_key = $1',
      [key],
    )
    txId = rows[0].id
    changed = r.applied
    balance = r.applied ? r.balance : null
  }

  await em.query(
    `UPDATE review_bonus_claims
        SET status = 'approved', reviewed_by = $2, reviewed_at = now(),
            coin_transaction_id = $3, updated_at = now()
      WHERE id = $1`,
    [claimId, adminUserId, txId],
  )
  return { claim: await readAdminClaim(em, claimId), changed, balance }
}

// Отклонение — только из pending. Снять уже начисленный бонус можно лишь ручной правкой
// баланса. Вызывать внутри транзакции.
export async function rejectReviewBonusClaim(
  em: EntityManager,
  claimId: string,
  adminUserId: string,
  reason: string | null,
): Promise<ReviewDecision> {
  const locked = await lockClaim(em, claimId)
  if (locked.status === 'approved') {
    throw conflict('already_approved', 'Бонус за отзыв уже начислен')
  }
  if (locked.status === 'rejected') {
    throw conflict('not_pending', 'Заявка уже отклонена')
  }
  await em.query(
    `UPDATE review_bonus_claims
        SET status = 'rejected', reject_reason = $3, reviewed_by = $2, reviewed_at = now(),
            updated_at = now()
      WHERE id = $1`,
    [claimId, adminUserId, reason],
  )
  return { claim: await readAdminClaim(em, claimId), changed: true, balance: null }
}

// ---------------------------------------------------------------------------
// Слияние аккаунтов (спека «Слияние аккаунтов»), по образцу mergeRouletteSpins.

const STATUS_RANK: Record<ReviewBonusStatus, number> = { approved: 2, pending: 1, rejected: 0 }

// Заявка только у удаляемого — переезжает к оставшемуся. У обоих — выживает лучший
// статус (approved > pending > rejected), при равенстве — заявка оставшегося; вторая
// удаляется. Выжившая approved удаляемого приносит свой coin_transaction_id — второго
// начисления не будет (журнал переносит mergeCustomers). Две approved — оба начисления
// честные, химикоины не снимаем. Вызывать внутри транзакции слияния, до удаления drop.
export async function mergeReviewBonusClaims(
  em: EntityManager,
  keepId: string,
  dropId: string,
): Promise<void> {
  const rows: { id: string; customer_id: string; status: ReviewBonusStatus }[] = await em.query(
    `SELECT id, customer_id, status FROM review_bonus_claims
      WHERE customer_id IN ($1, $2) AND platform = $3 ORDER BY id FOR UPDATE`,
    [keepId, dropId, REVIEW_BONUS_PLATFORM],
  )
  const keep = rows.find((r) => r.customer_id === keepId)
  const drop = rows.find((r) => r.customer_id === dropId)
  if (!drop) return
  const dropWins = !keep || STATUS_RANK[drop.status] > STATUS_RANK[keep.status]
  const loser = dropWins ? keep : drop
  // Сначала удаляем проигравшую — иначе перенос столкнётся с UQ (customer_id, platform).
  if (loser) await em.query('DELETE FROM review_bonus_claims WHERE id = $1', [loser.id])
  if (dropWins) {
    await em.query(
      'UPDATE review_bonus_claims SET customer_id = $1, updated_at = now() WHERE id = $2',
      [keepId, drop.id],
    )
  }
}
