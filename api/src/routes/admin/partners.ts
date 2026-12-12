import { Router } from 'express'
import { getPartnerReport } from '../../lib/partners/reward.js'
import { requireAdminAuth, requireCsrfToken, requireRole } from '../middleware/requireAdminAuth.js'
import { StatsQuerySchema } from './stats.schemas.js'

export const adminPartnersRouter: Router = Router()

adminPartnersRouter.use(requireAdminAuth)
adminPartnersRouter.use(requireCsrfToken)
// Суммы заказов и выплаты партнёрам — только роль admin, редактору 403.
adminPartnersRouter.use(requireRole('admin'))

// GET /api/admin/partners?from=YYYY-MM-DD&to=YYYY-MM-DD — оплаченные заказы по
// партнёрским промокодам и вознаграждение; оба дня включительно, по Москве.
adminPartnersRouter.get('/', async (req, res, next) => {
  try {
    const { from, to } = StatsQuerySchema.parse(req.query)
    res.json({ data: await getPartnerReport(from, to) })
  } catch (err) {
    next(err)
  }
})
