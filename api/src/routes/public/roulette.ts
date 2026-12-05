import { Router, type RequestHandler } from 'express'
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
import { ApiError, forbidden, notFound } from '../errors.js'
import { rateLimit } from '../middleware/rateLimit.js'

// Новогодняя рулетка для витрины (спека §3). Браузер вызывает эти ручки напрямую
// (NEXT_PUBLIC_API_URL → Caddy → api), поэтому req.ip — настоящий адрес клиента:
// от него зависят лимит «3 спина в сутки» и rateLimit. Вызывать их из серверных
// компонентов Next нельзя — IP стал бы адресом контейнера web, cookie не пришла бы.
// Ответы персональные (cookie, сессия) — всегда no-store.
/**
 * Спин — только с витрины (L1): чужой сайт не может «крутить» за посетителя его cookie.
 * Браузер, приславший Sec-Fetch-Site, должен назвать запрос своим (same-origin или
 * same-site: в dev web и api на разных портах); заголовок X-Roulette: 1 витрина шлёт
 * сама (web/lib/api.ts) — простая форма с чужого сайта его поставить не может, а fetch
 * с ним уходит только после CORS-preflight, который пропускает лишь WEB_ORIGIN.
 */
export const ROULETTE_SPIN_HEADER = 'X-Roulette'

const spinFromStorefront: RequestHandler = (req, _res, next) => {
  const site = req.get('Sec-Fetch-Site')
  if (
    (site !== undefined && site !== 'same-origin' && site !== 'same-site') ||
    req.get(ROULETTE_SPIN_HEADER) !== '1'
  ) {
    next(forbidden('roulette_forbidden', 'Запрос отклонён'))
    return
  }
  next()
}

export interface PublicRouletteRouterOptions {
  /** POST /spin с одного IP за минуту. */
  spinRateLimit?: number
  /** GET /me с одного IP за минуту. */
  meRateLimit?: number
}

export function createPublicRouletteRouter({
  spinRateLimit = 20,
  meRateLimit = 120,
}: PublicRouletteRouterOptions = {}): Router {
  const router = Router()
  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store')
    next()
  })

  const spinLimiter = rateLimit({ limit: spinRateLimit, windowMs: 60_000 })
  router.post('/spin', spinLimiter, spinFromStorefront, async (req, res, next) => {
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
          // Cookie — только если спин принадлежит именно этому новому токену. Вошедший
          // без cookie получает спин аккаунта из другого браузера: токен ему не нужен.
          if (raw && result.spin.visitorTokenHash === tokenHash) setVisitorCookie(res, raw)
          const data: RouletteSpinView = await toSpinView(result.spin, session?.customer.id ?? null)
          res.json({ data })
        }
      }
    } catch (err) {
      next(err)
    }
  })

  // Работает и при выключенной рулетке; cookie не ставит.
  router.get('/me', rateLimit({ limit: meRateLimit, windowMs: 60_000 }), async (req, res, next) => {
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
