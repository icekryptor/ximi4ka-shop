import express, { type Express, type RequestHandler, type Router } from 'express'
import cookieParser from 'cookie-parser'
import cors from 'cors'
import { publicProductsRouter } from './routes/public/products.js'
import { publicGiftAddonsRouter } from './routes/public/giftAddons.js'
import { adminProductsRouter } from './routes/admin/products.js'
import { publicCategoriesRouter } from './routes/public/categories.js'
import { adminCategoriesRouter } from './routes/admin/categories.js'
import { publicPagesRouter } from './routes/public/pages.js'
import { adminPagesRouter } from './routes/admin/pages.js'
import { publicBlogRouter } from './routes/public/blog.js'
import { adminBlogRouter } from './routes/admin/blog.js'
import { publicSearchRouter } from './routes/public/search.js'
import { createMaterialLeadsRouter } from './routes/public/materialLeads.js'
import { createEventsRouter } from './routes/public/events.js'
import { mediaRouter } from './routes/admin/media.js'
import { adminRedirectsRouter } from './routes/admin/redirects.js'
import { adminDesignRequestsRouter } from './routes/admin/designRequests.js'
import { publicRedirectsRouter } from './routes/public/redirects.js'
import { adminRevisionsRouter } from './routes/admin/revisions.js'
import { adminSettingsRouter } from './routes/admin/settings.js'
import { publicSettingsRouter } from './routes/public/settings.js'
import { authRouter } from './routes/auth/index.js'
import { createAccountRouter } from './routes/account/index.js'
import { createTelegramWebhookRouter } from './routes/telegram/loginWebhook.js'
import { checkoutRouter } from './routes/checkout.js'
import { tbankWebhookRouter } from './routes/webhooks/tbank.js'
import { yandexPayWebhookErrors, yandexPayWebhookRouter } from './routes/webhooks/yandexPay.js'
import {
  cloudPaymentsWebhookErrors,
  cloudPaymentsWebhookRouter,
} from './routes/webhooks/cloudpayments.js'
import { publicOrdersRouter } from './routes/public/orders.js'
import { createPublicRouletteRouter } from './routes/public/roulette.js'
import { adminOrdersRouter } from './routes/admin/orders.js'
import { adminCustomersRouter } from './routes/admin/customers.js'
import { adminStatsRouter } from './routes/admin/stats.js'
import { adminTrafficRouter } from './routes/admin/traffic.js'
import { adminPartnersRouter } from './routes/admin/partners.js'
import { adminCloudPaymentsRouter } from './routes/admin/cloudpayments.js'
import { publicShippingRouter } from './routes/public/shipping.js'
import { cdekWidgetRouter } from './routes/public/cdek-widget.js'
import { cdekLocationsRouter } from './routes/public/cdek-locations.js'
import { createYcpRouter } from './routes/ycp/index.js'
import { ycpErrorHandler } from './routes/ycp/errors.js'
import { errorHandler } from './routes/errors.js'
import { rateLimit } from './routes/middleware/rateLimit.js'
import { UPLOADS_DIR } from './lib/storage/index.js'
import { getLoginPollerHealth } from './lib/telegram/loginPoller.js'

// Лимит из env (число запросов на окно); пусто, мусор и значения выше потолка —
// по умолчанию, чтобы опечатка в app.env не отключила защиту молча. Читаем в
// момент createApp, а не при импорте: тесты задают свои значения.
const MAX_ENV_LIMIT = 1000
function envLimit(name: string, fallback: number): number {
  const n = Number(process.env[name])
  return Number.isInteger(n) && n > 0 && n <= MAX_ENV_LIMIT ? n : fallback
}

// Лимитер вешаем на тот же префикс через Router, а не отдельным app.post с
// полным путём: app.use срезает префикс вместе со слешем, и `/api/auth//login`
// доходит до роутера, минуя app.post('/api/auth/login'). Через Router
// пути сопоставляются по тем же правилам, что у настоящего обработчика.
function guard(path: string, limiter: RequestHandler): Router {
  const router = express.Router()
  router.post(path, limiter)
  return router
}

export function createApp(): Express {
  const app = express()

  // За Caddy: доверяем X-Forwarded-For только от адресов из частных сетей
  // (docker-сеть, localhost) — снаружи этот заголовок подделать нельзя. Без
  // этого req.ip — адрес Caddy, и лимит частоты бил бы всех разом.
  app.set('trust proxy', 'loopback, linklocal, uniquelocal')

  // CORS — the web app (http://localhost:3000 in dev) and the api
  // (http://localhost:3001) live on different origins. Login sets HttpOnly
  // cookies that must round-trip to the browser, so we need credentials: true.
  app.use(
    cors({
      origin: process.env.WEB_ORIGIN ?? 'http://localhost:3000',
      credentials: true,
    }),
  )

  // Вебхук Яндекс Пэй: тело — JWT в application/octet-stream, нужны сырые байты.
  // Стоит ДО express.json; лимит 64 КБ — событие весит меньше килобайта.
  app.use(
    '/api/webhooks/yandex-pay',
    express.raw({ type: '*/*', limit: '64kb' }),
    yandexPayWebhookRouter,
    yandexPayWebhookErrors,
  )
  // CloudPayments подписывает сырое тело (HMAC) — разбираем его сами, до JSON-парсера.
  app.use(
    '/api/webhooks/cloudpayments',
    express.raw({ type: '*/*', limit: '64kb' }),
    cloudPaymentsWebhookRouter,
    cloudPaymentsWebhookErrors,
  )
  app.use(express.json({ limit: '1mb' }))
  app.use(cookieParser())

  app.get('/health', (_req, res) => {
    res.status(200).json({ ok: true })
  })

  // Отдельно от /health: тот остаётся «процесс жив» для Docker, а этот — «бот
  // входа получает сообщения от Telegram» (для внешнего мониторинга). Под
  // /api, иначе Caddy отдаст путь витрине (см. Caddyfile.snippet). В режиме
  // вебхука polling:false — доставку вебхука этот маршрут не проверяет.
  app.get('/api/health/telegram', (_req, res) => {
    const h = getLoginPollerHealth()
    res.status(h.healthy ? 200 : 503).json({
      ok: h.healthy,
      polling: h.running,
      lastOkAt: h.lastOkAt === null ? null : new Date(h.lastOkAt).toISOString(),
    })
  })

  // Вход в админку: argon2 жрёт CPU, а пароль можно перебирать. Лимит на IP
  // ставим до роутера, только на сам логин (me/logout его не касаются).
  app.use(
    '/api/auth',
    guard(
      '/login',
      rateLimit({ limit: envLimit('LOGIN_RATE_LIMIT', 10), windowMs: 15 * 60 * 1000 }),
    ),
  )
  // Смена пароля: текущий пароль можно подбирать краденой сессией. Тот же guard,
  // чтобы запись пути вроде `/api/auth//password` лимит не обходила.
  app.use(
    '/api/auth',
    guard(
      '/password',
      rateLimit({ limit: envLimit('PASSWORD_RATE_LIMIT', 5), windowMs: 15 * 60 * 1000 }),
    ),
  )
  app.use('/api/auth', authRouter)
  app.use('/api/account', createAccountRouter())
  app.use('/api/telegram', createTelegramWebhookRouter())
  // Заказ анонимный и создаёт платёж в Т-Кассе: без лимита его можно засыпать
  // фейковыми заказами. 60 в час с IP: за одним адресом мобильного оператора (CGNAT)
  // сидит много покупателей, и при 20 в час их отсекало в распродажу (декабрь 2026).
  // Считается каждая отправка формы, в том числе отклонённая проверкой.
  app.use(
    '/api/checkout',
    guard('/', rateLimit({ limit: envLimit('CHECKOUT_RATE_LIMIT', 60), windowMs: 60 * 60 * 1000 })),
  )
  app.use('/api/checkout', checkoutRouter)
  app.use('/api/public/material-leads', createMaterialLeadsRouter())
  // Аналитика витрины: анонимный публичный POST. 300 событий за 10 минут с IP
  // хватает живому посетителю (и школе за одним NAT), но не даёт забить таблицу.
  // Полевые Web Vitals (web_vital, до 5 за загрузку страницы) считаются в своей
  // корзине: за общим NAT они не должны съедать лимит целей (add_to_cart,
  // begin_checkout…). Тело к этому моменту уже разобрано express.json выше;
  // неразобранное или чужое тело считается по лимиту целей.
  const eventsWindowMs = 10 * 60 * 1000
  const goalsLimiter = rateLimit({
    limit: envLimit('EVENTS_RATE_LIMIT', 300),
    windowMs: eventsWindowMs,
  })
  const webVitalsLimiter = rateLimit({
    limit: envLimit('WEB_VITALS_RATE_LIMIT', 150),
    windowMs: eventsWindowMs,
  })
  app.use(
    '/api/public/events',
    guard('/', (req, res, next) => {
      const type = (req.body as { type?: unknown } | undefined)?.type
      return (type === 'web_vital' ? webVitalsLimiter : goalsLimiter)(req, res, next)
    }),
  )
  app.use('/api/public/events', createEventsRouter())
  app.use('/api/webhooks/tbank', tbankWebhookRouter)
  app.use('/api/public/orders', publicOrdersRouter)
  app.use('/api/public/roulette', createPublicRouletteRouter())
  app.use('/api/admin/orders', adminOrdersRouter)
  app.use('/api/admin/customers', adminCustomersRouter)
  app.use('/api/admin/stats', adminStatsRouter)
  app.use('/api/admin/traffic', adminTrafficRouter)
  app.use('/api/admin/partners', adminPartnersRouter)
  app.use('/api/public/products', publicProductsRouter)
  app.use('/api/public/gift-addons', publicGiftAddonsRouter)
  app.use('/api/admin/products', adminProductsRouter)
  app.use('/api/public/categories', publicCategoriesRouter)
  app.use('/api/admin/categories', adminCategoriesRouter)
  app.use('/api/public/pages', publicPagesRouter)
  app.use('/api/admin/pages', adminPagesRouter)
  app.use('/api/public/blog', publicBlogRouter)
  app.use('/api/admin/blog', adminBlogRouter)
  app.use('/api/public/search', publicSearchRouter)
  app.use('/api/admin/media', mediaRouter)
  app.use('/api/public/redirects', publicRedirectsRouter)
  app.use('/api/public/shipping', publicShippingRouter)
  app.use('/api/public/cdek/widget', cdekWidgetRouter)
  app.use('/api/public/cdek', cdekLocationsRouter)
  app.use('/api/admin/redirects', adminRedirectsRouter)
  app.use('/api/admin/design-requests', adminDesignRequestsRouter)
  app.use('/api/admin/revisions', adminRevisionsRouter)
  app.use('/api/public/settings', publicSettingsRouter)
  app.use('/api/admin/settings', adminSettingsRouter)
  app.use('/api/admin/cloudpayments', adminCloudPaymentsRouter)

  // Yandex Commerce Protocol: Яндекс вызывает методы магазина под /api/v1
  // (servers[0].url спецификации). Префикс свободен — других /api/v1 нет. Свой
  // обработчик ошибок — формат Яндекса {"error": "..."}; стоит до общего, чтобы
  // перехватить и битый JSON из express.json().
  app.use('/api/v1', createYcpRouter())
  app.use('/api/v1', ycpErrorHandler)

  // Serve uploaded files statically. UPLOADS_DIR is resolved relative to the
  // storage module, not process.cwd(), so it behaves consistently whether
  // launched from the repo root or from api/ via `npm run dev -w api`.
  app.use('/uploads', express.static(UPLOADS_DIR))

  app.use(errorHandler)

  return app
}
