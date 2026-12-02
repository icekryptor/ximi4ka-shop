import { Router } from 'express'
import type { RouletteSpinView } from '@ximi4ka-shop/shared/types/roulette'
import { AppDataSource } from '../../config/dataSource.js'
import { readVisitorTokenHash } from '../../lib/roulette/visitor.js'
import { attachVisitorSpin, findViewerSpin, toSpinView } from '../../lib/roulette/visitorSpins.js'
import { rateLimit } from '../middleware/rateLimit.js'
import { requireCustomerAuth, requireCustomerCsrf } from '../middleware/requireCustomerAuth.js'

// Привязка спина браузера к аккаунту, когда покупатель уже вошёл на странице
// (вход/регистрация привязывают сами). Отдаёт спин аккаунта после попытки или null.
export function createAccountRouletteRouter(): Router {
  const router = Router()
  router.use(requireCustomerAuth, requireCustomerCsrf)

  router.post(
    '/roulette/attach',
    rateLimit({ limit: 60, windowMs: 60_000 }),
    async (req, res, next) => {
      try {
        const customerId = req.customer!.id
        const tokenHash = readVisitorTokenHash(req)
        // Только в транзакции: замок аккаунта живёт до её конца; замок IP не берём.
        const spin = tokenHash
          ? await AppDataSource.transaction((em) => attachVisitorSpin(em, tokenHash, customerId))
          : await findViewerSpin({ tokenHash: null, customerId })
        res.setHeader('Cache-Control', 'no-store')
        const data: RouletteSpinView | null = spin ? await toSpinView(spin, customerId) : null
        res.json({ data })
      } catch (err) {
        next(err)
      }
    },
  )

  return router
}
