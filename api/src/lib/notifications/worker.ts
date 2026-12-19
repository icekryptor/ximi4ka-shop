import type { NotificationChannel } from '@ximi4ka-shop/shared'
import { REAGENT_COMBO_SLUGS } from '@ximi4ka-shop/shared/types/miniKits'
import { AppDataSource } from '../../config/dataSource.js'
import { CdekShipment } from '../../entities/CdekShipment.js'
import { Order } from '../../entities/Order.js'
import { Product } from '../../entities/Product.js'
import { OrderNotification } from '../../entities/OrderNotification.js'
import { cdekTrackingUrl } from '../cdek/trackingUrl.js'
import { GoogleSheetsClient, SheetsConfigError } from '../google/sheets.js'
import {
  getMailHealth,
  getMailer,
  recordMailFailure,
  recordMailSuccess,
  type Mailer,
} from '../mail/mailer.js'
import { TelegramBot, TelegramConfigError } from '../telegram/bot.js'
import { PAID_ORDER_STATUSES } from '@ximi4ka-shop/shared/types/order'
import { normalizePromoCode } from '@ximi4ka-shop/shared/types/promo'
import { partnerMonthTotals, partnerRewardRub } from '../partners/reward.js'
import { partnerChatFor, partnerGroupCodes } from '../partners/telegram.js'
import {
  allReagentsPerSet,
  managerAlertText,
  partnerOrderText,
  sheetRow,
  telegramCard,
  trackEmail,
} from './format.js'
import { TELEGRAM_EVENT, isManagerAlert } from './outbox.js'
import { RateLimitError } from './rateLimit.js'

// Доставка очереди order_notifications в Google Таблицу, Telegram и почту покупателю. Тик —
// раз в 10 с, одна обработка за раз внутри процесса: api — один контейнер,
// поэтому блокировки строк не нужны. Доставка «хотя бы один раз»: если
// процесс упал между отправкой и отметкой, запись уйдёт повторно — строка
// таблицы перезапишется тем же, в чате будет дубль. Это лучше потери.

export const RETRY_DELAYS_MS = [60_000, 5 * 60_000, 15 * 60_000, 60 * 60_000, 6 * 60 * 60_000]
export const GIVE_UP_AFTER_MS = 24 * 60 * 60_000
export const WORKER_INTERVAL_MS = 10_000
// Сколько записей канала выбираем за тик. Выборка — отдельно по каждому
// каналу, поэтому хвост одного канала не занимает место другого; запас над
// лимитом доставок — на записи, пропущенные внутри тика из-за порядка.
const BATCH_SIZE = 20
// Не больше стольких доставок на канал за тик (тик — 10 с), то есть около 18
// в минуту. Telegram пускает в группу около 20 сообщений в минуту; Google —
// около 60 запросов в минуту, а upsert строки — 2–3 запроса (~54 в минуту).
// Остальное ждёт следующего тика: накопленная очередь уходит постепенно, без 429.
export const MAX_DELIVERIES_PER_TICK: Record<NotificationChannel, number> = {
  sheets: 3,
  telegram: 3,
  email: 3,
  partner: 3,
}
// Каналы, которые обходит обработчик, — по порядку.
const WORKER_CHANNELS: NotificationChannel[] = ['sheets', 'telegram', 'email', 'partner']
// SMTP не пускает ящик (EAUTH: 17.11.2026 Яндекс отключал SMTP на дни) — письма
// ждут почту, не тратя попытки, но не дольше недели: трек после вручения не нужен.
export const MAIL_DOWN_PAUSE_MS = 15 * 60_000
export const EMAIL_MAX_AGE_MS = 7 * 24 * 60 * 60_000
// Пауза после 429 не короче этой, даже если сервис просит меньше.
export const MIN_RATE_LIMIT_PAUSE_MS = 30_000
const CHANNEL_LABELS: Record<NotificationChannel, string> = {
  sheets: 'Google Таблицы',
  telegram: 'Telegram',
  email: 'почты',
  partner: 'Telegram партнёра',
}

export function nextDelayMs(attempts: number): number {
  return RETRY_DELAYS_MS[Math.min(Math.max(attempts, 1), RETRY_DELAYS_MS.length) - 1]
}

// Суммарная запланированная пауза после `attempts` неудач. Сдаёмся, когда
// она доходит до GIVE_UP_AFTER_MS: сутки считаются по времени повторов, а
// не по возрасту записи — иначе заказ, пролежавший в очереди до появления
// ключей больше суток, сдавался бы на первой же временной ошибке. Ручной
// повтор в админке сбрасывает attempts и даёт новое окно.
export function retryWindowMs(attempts: number): number {
  let total = 0
  for (let i = 1; i <= attempts; i += 1) total += nextDelayMs(i)
  return total
}

export interface NotificationChannels {
  sheets: Pick<GoogleSheetsClient, 'upsertOrderRow'> | null
  telegram: Pick<TelegramBot, 'sendMessage'> | null
  // Почта покупателю. null — SMTP не настроен (в проде без SMTP_HOST): письма ждут.
  email: Pick<Mailer, 'send'> | null
  // Бот магазина в группу партнёра (chatId — из lib/partners/telegram.ts).
  // Не задан или null — уведомления партнёрам ждут.
  partner?: ((chatId: string) => Pick<TelegramBot, 'sendMessage'>) | null
}

// Битый ключ Google не должен ронять api: канал выключается, причина — в лог.
export function channelsFromEnv(env: NodeJS.ProcessEnv = process.env): NotificationChannels {
  let sheets: NotificationChannels['sheets'] = null
  try {
    sheets = GoogleSheetsClient.fromEnv(env)
  } catch (err) {
    console.error(`notifications: Google Таблица выключена — ${(err as Error).message}`)
  }
  // Письма покупателям — только через настоящий SMTP: в dev без SMTP_HOST
  // getMailer отдал бы ящик в памяти, и письма отмечались бы доставленными.
  const email = env.SMTP_HOST?.trim() ? getMailer(env) : null
  const token = env.TELEGRAM_BOT_TOKEN
  const partner = token ? (chatId: string) => new TelegramBot({ token, chatId }) : null
  return { sheets, telegram: TelegramBot.fromEnv(env), email, partner }
}

// Письмо, которое нельзя доставить по существу: нет данных для письма.
class EmailDataError extends Error {
  override name = 'EmailDataError'
}

// Почтовый сервер отверг получателя (EENVELOPE): повтор того же адреса не поможет.
function isRejectedRecipient(err: unknown): boolean {
  return (err as { code?: string } | null)?.code === 'EENVELOPE'
}

function isConfigError(err: unknown): boolean {
  return (
    err instanceof SheetsConfigError ||
    err instanceof TelegramConfigError ||
    err instanceof EmailDataError ||
    isRejectedRecipient(err)
  )
}

function isMailAuthError(err: unknown): boolean {
  return (err as { code?: string } | null)?.code === 'EAUTH'
}

const MAILBOX_DOWN_CODES = new Set(['EAUTH', 'ECONNECTION', 'ETIMEDOUT', 'ESOCKET', 'EDNS'])

function isMailboxDown(err: unknown): boolean {
  const code = (err as { code?: unknown } | null)?.code
  return typeof code === 'string' && MAILBOX_DOWN_CODES.has(code)
}

function mailErrorCode(err: unknown): string {
  if (err instanceof EmailDataError) return err.message
  const code = (err as { code?: unknown; responseCode?: unknown } | null) ?? {}
  if (typeof code.code === 'string') return code.code
  if (typeof code.responseCode === 'number') return `SMTP ${code.responseCode}`
  return err instanceof Error ? err.name : 'unknown_error'
}

function shipmentOf(orderId: string): Promise<CdekShipment | null> {
  return AppDataSource.getRepository(CdekShipment).findOneBy({ orderId })
}

// Реактивы, из которых собирается «Запас всех реактивов»: опубликованные товары
// категории «Реагенты». Мини-комплекты («Три кислоты» и др.) — те же кислоты, второй раз не считаем.
const REAGENTS_CATEGORY_SLUG = 'reagents'

async function loadReagentNames(): Promise<string[]> {
  const products = await AppDataSource.getRepository(Product)
    .createQueryBuilder('p')
    .innerJoin('p.categories', 'c')
    .where('c.slug = :category', { category: REAGENTS_CATEGORY_SLUG })
    .andWhere('p.isPublished = true')
    .andWhere('p.slug NOT IN (:...combos)', { combos: [...REAGENT_COMBO_SLUGS] })
    .orderBy('p.sortOrder', 'ASC')
    .addOrderBy('p.name', 'ASC')
    .select(['p.name'])
    .getMany()
  return products.map((p) => p.name)
}

// Только внешний вызов — запись в БД делает вызывающий код одной транзакцией
// с отметкой доставки (см. processRow).
async function deliver(
  row: OrderNotification,
  order: Order,
  channels: NotificationChannels,
  env: NodeJS.ProcessEnv,
  now: Date,
): Promise<{ telegramMessageId?: number }> {
  if (row.channel === 'sheets') {
    await channels.sheets!.upsertOrderRow(order.orderNumber, sheetRow(order))
    return {}
  }
  if (row.channel === 'email') {
    if (row.eventKey !== 'cdek:track') {
      throw new EmailDataError(`Письмо для события ${row.eventKey} не предусмотрено`)
    }
    if (now.getTime() - row.createdAt.getTime() >= EMAIL_MAX_AGE_MS) {
      // Почта не работала дольше недели — трек уже не новость, а покупатель,
      // скорее всего, получил посылку. Менеджер видит это в админке.
      throw new EmailDataError('Письмо устарело: почта не работала дольше недели — не отправлено')
    }
    const shipment = await shipmentOf(order.id)
    const cdekNumber = shipment?.cdekNumber
    if (!cdekNumber) throw new EmailDataError('У заказа нет трек-номера СДЭК')
    if (!order.customerEmail.trim()) throw new EmailDataError('У покупателя нет почты')
    try {
      await channels.email!.send(
        trackEmail(order, cdekNumber, {
          webOrigin: env.WEB_ORIGIN ?? '',
          trackingUrl: cdekTrackingUrl(cdekNumber),
        }),
      )
      recordMailSuccess()
    } catch (err) {
      // Почту целиком считаем сломанной только по отказу ящика или сети —
      // не по отказу одного письма (иначе скрылся бы вход по почте для всех).
      if (isMailboxDown(err)) recordMailFailure(err)
      throw err
    }
    return {}
  }
  if (row.channel === 'partner') {
    await deliverToPartner(row, order, channels, now)
    return {}
  }
  const bot = channels.telegram!
  if (isManagerAlert(row.eventKey)) {
    // Сигнал менеджеру — отдельное сообщение, не карточка: id не сохраняем.
    const cdekError =
      row.eventKey === 'cdek:failed' ? ((await shipmentOf(order.id))?.lastError ?? null) : null
    await bot.sendMessage(managerAlertText(order, row.eventKey, { cdekError }))
    return {}
  }
  if (row.eventKey !== TELEGRAM_EVENT) {
    // В чат ставится только оплата (channelsForEvent). Другая запись могла
    // остаться только от прошлой версии — не отправляем.
    throw new TelegramConfigError('В Telegram уходят только оплаченные заказы')
  }
  // Карточку этого заказа прошлая версия уже отправила при создании — второй
  // раз в чат не пишем, запись просто закрываем.
  if (order.telegramMessageId !== null) return {}
  const needsReagents = order.items.some((i) => allReagentsPerSet(i.productSnapshot.sku) !== null)
  const reagentNames = needsReagents ? await loadReagentNames() : []
  const telegramMessageId = await bot.sendMessage(telegramCard(order, reagentNames))
  return { telegramMessageId }
}

// Партнёр видит только заказы со своим кодом: чат берётся из кода самого заказа,
// а не из записи очереди, и заказ без партнёрского кода в чат не уходит никогда.
async function deliverToPartner(
  row: OrderNotification,
  order: Order,
  channels: NotificationChannels,
  now: Date,
): Promise<void> {
  if (row.eventKey !== TELEGRAM_EVENT) {
    throw new TelegramConfigError('Партнёру уходят только оплаченные заказы')
  }
  const chat = partnerChatFor(order.promoCode)
  if (!chat || !order.promoCode) {
    throw new TelegramConfigError('У заказа нет партнёрского кода — партнёру не отправляем')
  }
  if (!(PAID_ORDER_STATUSES as readonly string[]).includes(order.status) || !order.paidAt) {
    throw new TelegramConfigError('Заказ уже не оплачен — партнёру не отправляем')
  }
  const code = normalizePromoCode(order.promoCode)
  const [rewardRub, month] = await Promise.all([
    partnerRewardRub(order.id),
    partnerMonthTotals(code, now, partnerGroupCodes(chat.chatId)),
  ])
  const { group, ...monthTotals } = month
  const text = partnerOrderText({
    paidAt: order.paidAt,
    displayCode: chat.displayCode,
    items: order.items
      .filter((i) => !i.isGift && !i.giftSource)
      .map((i) => ({ name: i.productSnapshot.name, quantity: i.quantity })),
    promoDiscountRub: order.promoDiscountRub,
    rewardRub,
    month: monthTotals,
    group,
  })
  await channels.partner!(chat.chatId).sendMessage(text)
}

type RowOutcome = 'sent' | 'retried' | 'failed' | 'rateLimited'

function dueRows(channel: NotificationChannel, now: Date): Promise<OrderNotification[]> {
  return (
    AppDataSource.getRepository(OrderNotification)
      .createQueryBuilder('n')
      .where('n.sent_at IS NULL AND n.failed_at IS NULL')
      .andWhere('n.next_attempt_at <= :now', { now })
      .andWhere('n.channel = :channel', { channel })
      // Порядок внутри «заказ × канал»: пока более ранняя запись не доставлена
      // и не сдалась, эта ждёт — смена статуса не обгонит карточку. Считаем
      // «блокирующей» только запись, которая САМА не готова к повтору прямо
      // сейчас (next_attempt_at в будущем — она в бэкоффе): иначе перманентно
      // заблокированная строка статуса вечно остаётся «due» по времени и на
      // каждом тике съедала бы место в партии, не продвигаясь — так вымирала
      // вся очередь (найдено ревью). Если же блокирующая запись готова к
      // повтору в этом же тике, обе попадают в партию, а порядок внутри цикла
      // ниже гарантирует, что статус не уйдёт раньше карточки.
      .andWhere(
        `NOT EXISTS (
        SELECT 1 FROM order_notifications p
        WHERE p.order_id = n.order_id
          AND p.channel = n.channel
          AND p.sent_at IS NULL
          AND p.failed_at IS NULL
          AND p.created_at < n.created_at
          AND p.next_attempt_at > :now
      )`,
        { now },
      )
      .orderBy('n.created_at', 'ASC')
      .addOrderBy('n.id', 'ASC')
      .limit(BATCH_SIZE)
      .getMany()
  )
}

async function processRow(
  row: OrderNotification,
  channels: NotificationChannels,
  now: Date,
  env: NodeJS.ProcessEnv,
): Promise<RowOutcome> {
  const repo = AppDataSource.getRepository(OrderNotification)
  const attempts = row.attempts + 1
  try {
    const order = await AppDataSource.getRepository(Order).findOne({
      where: { id: row.orderId },
      relations: { items: true },
    })
    if (!order) throw new SheetsConfigError('Заказ удалён')
    const delivery = await deliver(row, order, channels, env, now)
    // Id карточки в чате и отметка «доставлено» — одной транзакцией: узкое
    // окно дубля карточки при падении процесса между двумя отдельными
    // записями (найдено ревью).
    await AppDataSource.transaction(async (em) => {
      if (delivery.telegramMessageId !== undefined) {
        await em
          .getRepository(Order)
          .update(order.id, { telegramMessageId: delivery.telegramMessageId })
      }
      await em.getRepository(OrderNotification).update(row.id, {
        sentAt: now,
        attempts,
        lastError: null,
      })
    })
    return 'sent'
  } catch (err) {
    if (err instanceof RateLimitError) {
      // Сервис просит подождать — это не неудачная попытка: attempts не
      // растёт, окно сдачи не тратится.
      const pauseMs = Math.max(err.retryAfterMs, MIN_RATE_LIMIT_PAUSE_MS)
      const lastError = `лимит ${CHANNEL_LABELS[row.channel]}, повтор через ${Math.round(pauseMs / 1000)} с`
      await repo.update(row.id, {
        lastError,
        nextAttemptAt: new Date(now.getTime() + pauseMs),
      })
      console.warn(
        `notifications: ${row.channel}/${row.eventKey} заказа ${row.orderId} — ${lastError} (${err.message})`,
      )
      return 'rateLimited'
    }
    const message = (err instanceof Error ? err.message : String(err)).slice(0, 2000)
    if (
      row.channel === 'email' &&
      isMailAuthError(err) &&
      now.getTime() - row.createdAt.getTime() < EMAIL_MAX_AGE_MS
    ) {
      // Ящик не пускает — дело не в письме: ждём почту, остальные письма тоже
      // (канал до конца тика не трогаем — 'rateLimited').
      await repo.update(row.id, {
        lastError: `почта не пускает (${mailErrorCode(err)}), повтор через ${MAIL_DOWN_PAUSE_MS / 60_000} мин`,
        nextAttemptAt: new Date(now.getTime() + MAIL_DOWN_PAUSE_MS),
      })
      console.warn(
        `notifications: email/${row.eventKey} заказа ${row.orderId} — SMTP не пускает, ждём почту`,
      )
      return 'rateLimited'
    }
    const outcome: RowOutcome =
      isConfigError(err) ||
      retryWindowMs(attempts) >= GIVE_UP_AFTER_MS ||
      (row.channel === 'email' && now.getTime() - row.createdAt.getTime() >= EMAIL_MAX_AGE_MS)
        ? 'failed'
        : 'retried'
    if (outcome === 'failed') {
      await repo.update(row.id, { attempts, lastError: message, failedAt: now })
    } else {
      await repo.update(row.id, {
        attempts,
        lastError: message,
        nextAttemptAt: new Date(now.getTime() + nextDelayMs(attempts)),
      })
    }
    // Ошибка почты может содержать адрес покупателя — в лог только код,
    // полный текст виден в админке (last_error).
    const logged = row.channel === 'email' ? mailErrorCode(err) : message
    console.error(`notifications: ${row.channel}/${row.eventKey} заказа ${row.orderId} — ${logged}`)
    return outcome
  }
}

export async function processDueNotifications(
  channels: NotificationChannels,
  { now = new Date(), env = process.env }: { now?: Date; env?: NodeJS.ProcessEnv } = {},
): Promise<{ sent: number; retried: number; failed: number }> {
  const result = { sent: 0, retried: 0, failed: 0 }
  const repo = AppDataSource.getRepository(OrderNotification)

  for (const channel of WORKER_CHANNELS) {
    if (!channels[channel]) continue
    // Ящик не пускает (вход отклонён или сервер недоступен) — письма ждут, пока
    // проверка почты (startMailHealthProbe, раз в 5 мин) не увидит её живой:
    // не долбим SMTP попыткой каждые 10 с.
    if (channel === 'email' && !getMailHealth().healthy) continue
    let deliveries = 0
    for (const row of await dueRows(channel, now)) {
      // Остальное — в следующем тике: записи остаются готовыми к отправке.
      if (deliveries >= MAX_DELIVERIES_PER_TICK[channel]) break
      // Догоняющая проверка для строк, попавших в партию вместе: если
      // блокирующая запись входит в эту же партию и обрабатывается раньше
      // (сортировка по created_at), к этому моменту она уже либо отправлена
      // (не блокирует), либо ушла в повтор/сдалась в БД — перечитываем.
      const blocked = await repo
        .createQueryBuilder('p')
        .where('p.order_id = :orderId AND p.channel = :channel', {
          orderId: row.orderId,
          channel: row.channel,
        })
        .andWhere('p.sent_at IS NULL AND p.failed_at IS NULL')
        .andWhere('p.created_at < :createdAt', { createdAt: row.createdAt })
        .getExists()
      if (blocked) continue

      deliveries += 1
      const outcome = await processRow(row, channels, now, env)
      // Упёрлись в лимит сервиса — до конца тика канал не трогаем.
      if (outcome === 'rateLimited') {
        result.retried += 1
        break
      }
      result[outcome] += 1
    }
  }
  return result
}

// Запускается из api/src/index.ts. null — ни один канал не настроен.
export function startNotificationWorker(
  channels: NotificationChannels = channelsFromEnv(),
  intervalMs: number = WORKER_INTERVAL_MS,
): NodeJS.Timeout | null {
  if (!channels.sheets && !channels.telegram && !channels.email && !channels.partner) return null
  let running = false
  const timer = setInterval(() => {
    if (running) return
    running = true
    processDueNotifications(channels)
      .catch((err) => console.error('notifications: тик обработчика упал', err))
      .finally(() => {
        running = false
      })
  }, intervalMs)
  timer.unref()
  return timer
}
