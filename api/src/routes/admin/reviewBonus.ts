import { Router } from 'express'
import { z } from 'zod'
import { REVIEW_BONUS_COINS } from '@ximi4ka-shop/shared/types/coins'
import { AppDataSource } from '../../config/dataSource.js'
import { getMailer, maskEmail, type MailMessage } from '../../lib/mail/mailer.js'
import {
  reviewBonusApprovedEmail,
  reviewBonusRejectedEmail,
} from '../../lib/mail/reviewBonusEmail.js'
import {
  approveReviewBonusClaim,
  countPendingReviewBonusClaims,
  listReviewBonusClaims,
  rejectReviewBonusClaim,
} from '../../lib/reviewBonus/claims.js'
import { requireAdminAuth, requireCsrfToken, requireRole } from '../middleware/requireAdminAuth.js'

// Очередь заявок на бонус за отзыв в Яндексе (спека 2026-12-09). Подтверждение
// начисляет химикоины, а заявки — персональные данные: только admin, как покупатели.
export const adminReviewBonusRouter: Router = Router()

adminReviewBonusRouter.use(requireAdminAuth)
adminReviewBonusRouter.use(requireCsrfToken)
adminReviewBonusRouter.use(requireRole('admin'))

const ListQuerySchema = z.object({
  status: z.enum(['pending', 'approved', 'rejected']).default('pending'),
  page: z.coerce.number().int().min(1).max(100000).default(1),
})

const IdSchema = z.string().uuid()

// Причину видит покупатель; пустая строка — без причины.
const RejectSchema = z.object({
  reason: z
    .string()
    .trim()
    .max(300)
    .nullish()
    .transform((s) => s || null),
})

// Письмо уходит после коммита; сбой почты не меняет решение и ответ — только лог без адреса.
async function sendDecisionMail(msg: MailMessage): Promise<void> {
  const mailer = getMailer()
  if (!mailer) return
  try {
    await mailer.send(msg)
  } catch (err) {
    const e = (err ?? {}) as { code?: unknown; name?: unknown }
    const code = typeof e.code === 'string' ? e.code : String(e.name ?? 'unknown_error')
    console.error('review-bonus: письмо', maskEmail(msg.to), code)
  }
}

function webOrigin(): string {
  return (process.env.WEB_ORIGIN ?? '').replace(/\/+$/, '')
}

adminReviewBonusRouter.get('/', async (req, res, next) => {
  try {
    const opts = ListQuerySchema.parse(req.query)
    const data = await listReviewBonusClaims(AppDataSource.manager, opts)
    res.json({ data })
  } catch (err) {
    next(err)
  }
})

adminReviewBonusRouter.get('/count', async (_req, res, next) => {
  try {
    const pending = await countPendingReviewBonusClaims(AppDataSource.manager)
    res.json({ data: { pending } })
  } catch (err) {
    next(err)
  }
})

adminReviewBonusRouter.post('/:id/approve', async (req, res, next) => {
  try {
    const id = IdSchema.parse(req.params.id)
    const data = await AppDataSource.transaction((em) =>
      approveReviewBonusClaim(em, id, req.adminUser!.id),
    )
    const to = data.claim.customerEmail
    if (data.changed && to && data.balance !== null) {
      await sendDecisionMail(
        reviewBonusApprovedEmail({
          to,
          webOrigin: webOrigin(),
          coins: REVIEW_BONUS_COINS,
          balance: data.balance,
        }),
      )
    }
    res.json({ data })
  } catch (err) {
    next(err)
  }
})

adminReviewBonusRouter.post('/:id/reject', async (req, res, next) => {
  try {
    const id = IdSchema.parse(req.params.id)
    const { reason } = RejectSchema.parse(req.body ?? {})
    const data = await AppDataSource.transaction((em) =>
      rejectReviewBonusClaim(em, id, req.adminUser!.id, reason),
    )
    const to = data.claim.customerEmail
    if (data.changed && to) {
      await sendDecisionMail(reviewBonusRejectedEmail({ to, webOrigin: webOrigin(), reason }))
    }
    res.json({ data })
  } catch (err) {
    next(err)
  }
})
