import { Router } from 'express'
import type { RouletteMe, RouletteSpinView } from '@ximi4ka-shop/shared/types/roulette'
import { findCustomerSession } from '../../lib/account/session.js'
import {
  newVisitorToken,
  hashVisitorToken,
  readVisitorTokenHash,
  rouletteIpHash,
  setVisitorCookie,
} from '../../lib/roulette/visitor.js'
import { findViewerSpin, spinForVisitor, toSpinView } from '../../lib/roulette/visitorSpins.js'
import { getSettings } from '../../lib/settings.js'
import { ApiError, notFound } from '../errors.js'
import { rateLimit } from '../middleware/rateLimit.js'

// Новогодняя рулетка для витрины (спека §3). Браузер вызывает эти ручки напрямую
// (NEXT_PUBLIC_API_URL → Caddy → api), поэтому req.ip — настоящий адрес клиента:
// от него зависят лимит «3 спина в сутки» и rateLimit. Вызывать их из серверных
// компонентов Next нельзя — IP стал бы адресом контейнера web, cookie не пришла бы.
// Ответы персональные (cookie, сессия) — всегда no-store.
export function createPublicRouletteRouter(): Router {
  const router = Router()
  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store')
    next()
  })

  router.post('/spin', rateLimit({ limit: 20, windowMs: 60_000 }), async (req, res, next) => {
    try {
      // Выключатель закрывает только новые спины (и повтор тоже): выпавший приз
      // по-прежнему видно в /me и он применяется в чекауте.
      if (!(await getSettings()).rouletteEnabled) {
        throw notFound('roulette_disabled', 'Рулетка сейчас не работает')
      }
      const session = await findCustomerSession(req)
      const existing = readVisitorTokenHash(req)
      const raw = existing ? null : newVisitorToken()
      const tokenHash = existing ?? hashVisitorToken(raw!)

      const result = await spinForVisitor({
        tokenHash,
        customerId: session?.customer.id ?? null,
        ipHash: rouletteIpHash(req.ip),
      })
      switch (result.kind) {
        case 'ip_limit':
          throw new ApiError(
            429,
            'roulette_ip_limit',
            'С этого адреса сегодня уже крутили рулетку трижды — попробуйте завтра',
          )
        case 'browser_used':
          throw new ApiError(409, 'roulette_browser_used', 'В этом браузере рулетку уже крутили')
        case 'empty_pools':
          throw new ApiError(503, 'roulette_unavailable', 'Призы закончились — загляните позже')
        case 'ok': {
          if (raw) setVisitorCookie(res, raw)
          const data: RouletteSpinView = await toSpinView(result.spin, session?.customer.id ?? null)
          res.json({ data })
        }
      }
    } catch (err) {
      next(err)
    }
  })

  // Работает и при выключенной рулетке; cookie не ставит.
  router.get('/me', rateLimit({ limit: 120, windowMs: 60_000 }), async (req, res, next) => {
    try {
      const [settings, session] = await Promise.all([getSettings(), findCustomerSession(req)])
      const customerId = session?.customer.id ?? null
      const spin = await findViewerSpin({ tokenHash: readVisitorTokenHash(req), customerId })
      const data: RouletteMe = {
        rouletteEnabled: settings.rouletteEnabled,
        spin: spin ? await toSpinView(spin, customerId) : null,
      }
      res.json({ data })
    } catch (err) {
      next(err)
    }
  })

  return router
}
