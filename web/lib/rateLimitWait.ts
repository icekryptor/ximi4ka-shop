import { pluralizeRu } from './i18n'

// Сколько ждать после 429 rate_limited: api кладёт retryAfterSec в details ошибки
// (заголовок Retry-After браузер с другого origin скрипту не отдаёт). Возвращает
// «через 37 минут» или null, если сервер срок не сообщил.
export function rateLimitWaitText(details: unknown): string | null {
  const sec = (details as { retryAfterSec?: unknown } | null | undefined)?.retryAfterSec
  if (typeof sec !== 'number' || !Number.isFinite(sec) || sec <= 0) return null
  const minutes = Math.ceil(sec / 60)
  return `через ${minutes} ${pluralizeRu(minutes, ['минуту', 'минуты', 'минут'])}`
}
