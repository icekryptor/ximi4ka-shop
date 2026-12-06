// Личный кабинет покупателя (спека 2026-09-28-customer-account-design.md).
// Имена cookie не пересекаются с админскими: это независимые сессии.
export const CUSTOMER_SESSION_COOKIE = 'ximi4ka_customer_session'
export const CUSTOMER_CSRF_COOKIE = 'ximi4ka_customer_csrf'
export const TG_POLL_COOKIE = 'ximi4ka_customer_tg_poll'

export const CUSTOMER_SESSION_MAX_AGE_MS = 60 * 24 * 60 * 60 * 1000
// Без «Запомнить меня»: cookie живёт до закрытия браузера, а сессия на сервере —
// не дольше суток (браузеры умеют восстанавливать «сессионные» cookie).
export const CUSTOMER_SHORT_SESSION_MAX_AGE_MS = 24 * 60 * 60 * 1000

// 15 минут, а не 10: письмо может задержаться в пути или в «Спаме».
export const EMAIL_CODE_TTL_MS = 15 * 60 * 1000
// Сколько последних неиспользованных кодов адреса принимаются (см. verifyEmailCode).
export const EMAIL_CODE_ACTIVE_MAX = 3
export const EMAIL_CODE_MAX_ATTEMPTS = 5
export const EMAIL_RESEND_INTERVAL_MS = 60 * 1000
export const EMAIL_MAX_PER_HOUR = 5

export const TG_LOGIN_TTL_MS = 10 * 60 * 1000

export const SUPPORT_TELEGRAM_URL = 'https://t.me/ximi4ka_support'

// ximi4ka ID: код в адресе возврата живёт минуту — клиент меняет его сразу.
export const SSO_CODE_TTL_MS = 60 * 1000
