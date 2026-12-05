import { Router } from 'express'
import type { Response } from 'express'
import type { AuthConfig } from '@ximi4ka-shop/shared'
import { AppDataSource } from '../../config/dataSource.js'
import { CustomerSession } from '../../entities/CustomerSession.js'
import {
  getMailer,
  getMailHealth,
  recordMailFailure,
  recordMailSuccess,
} from '../../lib/mail/mailer.js'
import { getLoginBot, isLoginBotUsable } from '../../lib/telegram/loginBot.js'
import { getLoginPollerHealth } from '../../lib/telegram/loginPoller.js'
import {
  clearCustomerSessionCookies,
  cookieBase,
  startCustomerSession,
} from '../../lib/account/session.js'
import { requireCustomerAuth, requireCustomerCsrf } from '../middleware/requireCustomerAuth.js'
import { ApiError, badRequest } from '../errors.js'
import { rateLimit } from '../middleware/rateLimit.js'
import { EmailStartSchema, EmailVerifySchema } from './schemas.js'
import { discardEmailCode, issueEmailCode, verifyEmailCode } from '../../lib/account/emailCodes.js'
import {
  attachTelegram,
  claimOrdersByEmail,
  findOrCreateByEmail,
  findOrCreateByTelegram,
} from '../../lib/account/customers.js'
import { maskEmail } from '../../lib/mail/mailer.js'
import { Customer } from '../../entities/Customer.js'
import { CustomerEmailCode } from '../../entities/CustomerEmailCode.js'
import { MoreThan } from 'typeorm'
import {
  markEmailVerified,
  revokeAllCustomerSessions,
} from '../../lib/account/emailVerification.js'
import { createLoginChallenge, verifyLoginAltcha } from '../../lib/account/altcha.js'
import {
  consumeConfirmedRequest,
  createTelegramLoginRequest,
} from '../../lib/account/telegramLogin.js'
import { findCustomerSession } from '../../lib/account/session.js'
import { attachSpinOnLogin } from '../../lib/roulette/visitorSpins.js'
import { EMAIL_CODE_TTL_MS, TG_LOGIN_TTL_MS, TG_POLL_COOKIE } from './constants.js'
import { loginCodeEmail } from '../../lib/mail/loginCodeEmail.js'

// Выпуск кода и письмо. Бросает ApiError: 503 — почта не настроена, 429 —
// лимит (со Retry-After на res, если он передан), 502 — SMTP не принял
// письмо (код удалён, повтор сразу возможен).
// Общий потолок писем с кодом в час на весь магазин (env EMAIL_CODES_GLOBAL_PER_HOUR).
// Обычно их единицы в день; рост — это боты, и каждое лишнее письмо чужому человеку —
// риск жалобы на спам и новой блокировки ящика. Строки неудачных отправок удаляются
// (discardEmailCode), так что считаются только ушедшие письма.
function globalHourlyCap(): number {
  const n = Number(process.env.EMAIL_CODES_GLOBAL_PER_HOUR)
  return Number.isInteger(n) && n > 0 ? n : 40
}

export async function sendLoginCode(email: string, res?: Response): Promise<void> {
  const mailer = getMailer()
  if (!mailer) {
    throw new ApiError(503, 'email_login_unavailable', 'Вход по почте временно недоступен')
  }
  const lastHour = await AppDataSource.getRepository(CustomerEmailCode).count({
    where: { createdAt: MoreThan(new Date(Date.now() - 60 * 60 * 1000)) },
  })
  if (lastHour >= globalHourlyCap()) {
    console.error(
      `account: общий лимит писем с кодом (${globalHourlyCap()}/ч) исчерпан — похоже на ботов`,
    )
    res?.setHeader('Retry-After', '600')
    throw new ApiError(
      429,
      'email_login_busy',
      'Вход по почте временно перегружен — войдите через Telegram или попробуйте позже',
    )
  }
  const issued = await issueEmailCode(email)
  if (!issued.ok) {
    res?.setHeader('Retry-After', String(issued.retryAfterSec))
    throw new ApiError(
      429,
      issued.reason === 'too_soon' ? 'code_too_soon' : 'code_hourly_limit',
      issued.reason === 'too_soon'
        ? 'Код уже отправлен — новый можно запросить через минуту'
        : 'Слишком много писем на этот адрес — попробуйте через час',
      { retryAfterSec: issued.retryAfterSec },
    )
  }
  try {
    await mailer.send(
      loginCodeEmail({
        to: email,
        code: issued.code,
        codeId: issued.id,
        ttlMinutes: Math.round(EMAIL_CODE_TTL_MS / 60_000),
        replyTo: process.env.MAIL_REPLY_TO?.trim() || null,
      }),
    )
    recordMailSuccess()
  } catch (err) {
    recordMailFailure(err)
    await discardEmailCode(issued.id)
    console.error(
      `account: письмо с кодом на ${maskEmail(email)} не ушло — ${(err as Error).message}`,
    )
    throw new ApiError(502, 'email_send_failed', 'Не удалось отправить письмо — попробуйте ещё раз')
  }
}

export function setTelegramPollCookie(res: Response, pollSecret: string): void {
  res.cookie(TG_POLL_COOKIE, pollSecret, {
    ...cookieBase(),
    httpOnly: true,
    maxAge: TG_LOGIN_TTL_MS,
  })
}

// Фабрика, а не модульный роутер: у каждого createApp() свои счётчики
// rateLimit — тесты создают приложение заново и не упираются в лимиты.
export function createAccountAuthRouter(): Router {
  const router = Router()

  router.get('/config', (_req, res) => {
    const bot = getLoginBot()
    // Бот без секрета вебхука не сможет принять update от Telegram (webhook
    // отвечает 404 без него, см. loginWebhook.ts) — раньше конфиг показывал
    // его как рабочий способ входа, и покупатель зависал на «ждём
    // подтверждения» без единого сообщения об ошибке. В режиме polling
    // секрет не нужен — update бот забирает сам (loginPoller.ts).
    // Бот, до которого сервер не достучался (нет удачного getUpdates), тоже не
    // способ входа: покупатель нажмёт кнопку и будет ждать ответа, которого не
    // будет. Прячем — остаётся почта.
    const usable = isLoginBotUsable(bot) && getLoginPollerHealth().healthy
    const data: AuthConfig = {
      // Почта, в которую SMTP сейчас не пускает, — тоже не способ входа (см. mailer.ts).
      email: getMailer() !== null && getMailHealth().healthy,
      telegram: usable,
      telegramBot: usable ? bot.username : null,
    }
    res.json({ data })
  })

  router.post('/logout', requireCustomerAuth, requireCustomerCsrf, async (req, res, next) => {
    try {
      await AppDataSource.getRepository(CustomerSession).update(
        { id: req.customerSession!.id },
        { revokedAt: new Date() },
      )
      clearCustomerSessionCookies(res)
      res.status(204).end()
    } catch (err) {
      next(err)
    }
  })

  // Задача ALTCHA для формы входа: браузер решает её до запроса кода (lib/account/altcha.ts).
  router.get(
    '/email/challenge',
    rateLimit({ limit: 60, windowMs: 10 * 60 * 1000 }),
    async (_req, res, next) => {
      try {
        res.set('Cache-Control', 'no-store')
        res.json({ data: await createLoginChallenge() })
      } catch (err) {
        next(err)
      }
    },
  )

  // 10 в час с IP: класс за одним NAT должен успеть войти, а задача ALTCHA и общий
  // потолок отсекают ботов и без жёсткого лимита по адресу.
  router.post(
    '/email/start',
    rateLimit({ limit: 10, windowMs: 60 * 60 * 1000 }),
    async (req, res, next) => {
      try {
        const { email } = EmailStartSchema.parse(req.body)
        const check = await verifyLoginAltcha(req.body?.altcha)
        if (!check.ok) {
          throw check.reason === 'missing'
            ? badRequest('captcha_required', 'Обновите страницу и попробуйте ещё раз')
            : badRequest('captcha_failed', 'Проверка не прошла — попробуйте ещё раз')
        }
        await sendLoginCode(email, res)
        res.status(204).end()
      } catch (err) {
        next(err)
      }
    },
  )

  router.post(
    '/email/verify',
    rateLimit({ limit: 60, windowMs: 15 * 60 * 1000 }),
    async (req, res, next) => {
      try {
        const { email, code, remember } = EmailVerifySchema.parse(req.body)
        const result = await verifyEmailCode(email, code)
        if (!result.ok) {
          throw result.reason === 'invalid_code'
            ? badRequest('invalid_code', 'Неверный код', { attemptsLeft: result.attemptsLeft })
            : badRequest('code_expired', 'Код устарел — запросите новый')
        }
        const customer = await AppDataSource.transaction(async (em) => {
          const c = await findOrCreateByEmail(em, email)
          await claimOrdersByEmail(em, c.id, email)
          await em.getRepository(Customer).update({ id: c.id }, { lastLoginAt: new Date() })
          return c
        })
        // Аккаунт из чекаута: код доказал владение адресом. Прежние сессии гасим —
        // если адрес в чекауте вводил чужой человек, его доступ на этом кончается.
        if (await markEmailVerified(customer.id)) await revokeAllCustomerSessions(customer.id)
        await startCustomerSession(req, res, customer.id, { remember })
        // Спин рулетки этого браузера — к аккаунту; сбой не ломает вход.
        await attachSpinOnLogin(req, customer.id)
        res.json({ data: { ok: true } })
      } catch (err) {
        next(err)
      }
    },
  )

  router.post(
    '/telegram/start',
    rateLimit({ limit: 30, windowMs: 60 * 60 * 1000 }),
    async (_req, res, next) => {
      try {
        const bot = getLoginBot()
        if (!isLoginBotUsable(bot))
          throw new ApiError(503, 'telegram_login_unavailable', 'Вход через Telegram недоступен')
        const { nonce, pollSecret } = await createTelegramLoginRequest(null)
        setTelegramPollCookie(res, pollSecret)
        res.json({ data: { deepLink: `https://t.me/${bot.username}?start=${nonce}` } })
      } catch (err) {
        next(err)
      }
    },
  )

  // 600 запросов за 10 минут: опрос раз в 2 с — это 300 за весь срок запроса
  // (глобальные ограничения) на одну вкладку; 600 — с запасом на две вкладки
  // одного пользователя (та же IP-корзина лимитера).
  router.get(
    '/telegram/status',
    rateLimit({ limit: 600, windowMs: 10 * 60 * 1000 }),
    async (req, res, next) => {
      try {
        const pollSecret = req.cookies?.[TG_POLL_COOKIE]
        if (typeof pollSecret !== 'string' || !pollSecret) {
          res.json({ data: { status: 'expired' } })
          return
        }
        const result = await consumeConfirmedRequest(pollSecret)
        if (result.status !== 'confirmed') {
          res.json({ data: { status: result.status } })
          return
        }
        res.clearCookie(TG_POLL_COOKIE, { ...cookieBase(), httpOnly: true })
        const r = result.request
        if (r.linkCustomerId) {
          // Привязываем, только если опрашивает та же сессия, что начинала
          // привязку: cookie опроса без сессии (или с чужой) ничего не даёт.
          const found = await findCustomerSession(req)
          if (!found || found.customer.id !== r.linkCustomerId) {
            res.json({ data: { status: 'expired' } })
            return
          }
          const attached = await AppDataSource.transaction((em) =>
            attachTelegram(em, found.customer.id, {
              id: r.telegramId!,
              username: r.telegramUsername,
              firstName: r.telegramFirstName,
            }),
          )
          res.json({ data: { status: attached.ok ? 'ok' : 'conflict' } })
          return
        }
        const customer = await AppDataSource.transaction((em) =>
          findOrCreateByTelegram(em, {
            id: r.telegramId!,
            username: r.telegramUsername,
            firstName: r.telegramFirstName,
          }),
        )
        // ?remember=0 — «Запомнить меня» снята (опрос шлёт её вместе со статусом).
        await startCustomerSession(req, res, customer.id, { remember: req.query.remember !== '0' })
        await attachSpinOnLogin(req, customer.id)
        res.json({ data: { status: 'ok' } })
      } catch (err) {
        next(err)
      }
    },
  )

  return router
}
