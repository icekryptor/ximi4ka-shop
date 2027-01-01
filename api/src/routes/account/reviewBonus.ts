import { Router } from 'express'
import { z } from 'zod'
import { AppDataSource } from '../../config/dataSource.js'
import {
  getAccountReviewBonus,
  isReviewBonusOpen,
  submitReviewBonusClaim,
} from '../../lib/reviewBonus/claims.js'
import { notFound } from '../errors.js'
import { rateLimit } from '../middleware/rateLimit.js'
import { requireCustomerAuth, requireCustomerCsrf } from '../middleware/requireCustomerAuth.js'

const submitSchema = z.object({ proof: z.string().trim().min(2).max(300) })

async function assertOpen(): Promise<void> {
  if (!(await isReviewBonusOpen()).open) {
    throw notFound('review_bonus_disabled', 'Бонус за отзыв сейчас недоступен')
  }
}

// Бонус за отзыв в Яндексе: состояние заявки и её подача. Всё по id из сессии.
export function createAccountReviewBonusRouter(): Router {
  const router = Router()
  router.use(requireCustomerAuth, requireCustomerCsrf)

  router.get('/review-bonus', async (req, res, next) => {
    try {
      await assertOpen()
      const data = await getAccountReviewBonus(AppDataSource.manager, req.customer!.id)
      res.setHeader('Cache-Control', 'no-store')
      res.json({ data })
    } catch (err) {
      next(err)
    }
  })

  router.post(
    '/review-bonus',
    rateLimit({ limit: 20, windowMs: 60_000 }),
    async (req, res, next) => {
      try {
        await assertOpen()
        const { proof } = submitSchema.parse(req.body)
        const customerId = req.customer!.id
        const data = await AppDataSource.transaction((em) =>
          submitReviewBonusClaim(em, customerId, proof),
        )
        res.setHeader('Cache-Control', 'no-store')
        res.json({ data })
      } catch (err) {
        next(err)
      }
    },
  )

  return router
}
