import {
  DESIGN_REQUEST_AREA_LABELS,
  DESIGN_REQUEST_STATUS_LABELS,
} from '@ximi4ka-shop/shared/types/designRequest'
import type { DesignRequest } from '../entities/DesignRequest.js'
import { escapeHtml } from './notifications/format.js'
import { TelegramBot } from './telegram/bot.js'

// Уведомления о запросах на изменение дизайн-системы. Бот тот же, что у
// заказов, но чат свой: в рабочий чат заказов идут только карточки заказов.
// Пустой DESIGN_REQUESTS_TELEGRAM_CHAT_ID — уведомления выключены, запрос
// всё равно сохраняется в базе и виден в админке.

// После экранирования «&» даёт пять символов — режем с запасом до лимита Telegram.
const CARD_BODY_LIMIT = 1200

function clip(text: string, limit: number): string {
  const chars = Array.from(text)
  return chars.length > limit ? `${chars.slice(0, limit).join('')}…` : text
}

function adminLink(env: NodeJS.ProcessEnv): string {
  const origin = env.WEB_ORIGIN?.replace(/\/+$/, '')
  return origin
    ? `\n\n<a href="${escapeHtml(origin).replace(/"/g, '&quot;')}/admin/design-system">Открыть в админке</a>`
    : ''
}

export function designRequestCreatedCard(
  request: DesignRequest,
  env: NodeJS.ProcessEnv = process.env,
): string {
  const lines = [
    `🎨 <b>Запрос в дизайн-систему</b>`,
    `<b>${escapeHtml(request.title)}</b>`,
    `Раздел: ${escapeHtml(DESIGN_REQUEST_AREA_LABELS[request.area])}`,
  ]
  if (request.target) lines.push(`Что менять: <code>${escapeHtml(request.target)}</code>`)
  lines.push(
    `Автор: ${escapeHtml(request.authorEmail)}`,
    '',
    escapeHtml(clip(request.body, CARD_BODY_LIMIT)),
  )
  return lines.join('\n') + adminLink(env)
}

export function designRequestStatusCard(
  request: DesignRequest,
  env: NodeJS.ProcessEnv = process.env,
): string {
  const lines = [
    `🎨 Запрос «${escapeHtml(request.title)}» — <b>${DESIGN_REQUEST_STATUS_LABELS[request.status].toLowerCase()}</b>`,
  ]
  if (request.resolution) lines.push('', escapeHtml(clip(request.resolution, CARD_BODY_LIMIT)))
  return lines.join('\n') + adminLink(env)
}

export function designRequestBotFromEnv(env: NodeJS.ProcessEnv = process.env): TelegramBot | null {
  const token = env.TELEGRAM_BOT_TOKEN
  const chatId = env.DESIGN_REQUESTS_TELEGRAM_CHAT_ID
  if (!token || !chatId) return null
  return new TelegramBot({ token, chatId })
}

/** Не ждём и не роняем ответ: запрос уже в базе. */
export function notifyDesignRequest(html: string): void {
  const bot = designRequestBotFromEnv()
  if (!bot) return
  void bot
    .sendMessage(html)
    .catch((err: unknown) =>
      console.warn('design-requests: уведомление в Telegram не ушло —', (err as Error).message),
    )
}
