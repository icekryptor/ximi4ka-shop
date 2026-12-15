// Контакты магазина (предоставлены владельцем). Единственный источник для
// JSON-LD, шапки, футера и мобильного меню. Адрес и юрлицо не добавляем.
export const PHONE = '+79859938311'
/** Телефон для показа людям; ссылка — всегда tel:${PHONE}. */
export const PHONE_DISPLAY = '+7 985 993-83-11'
export const EMAIL = 'info@ximi4ka.ru'

/** Чат поддержки в Telegram. */
export const SUPPORT_HANDLE = '@ximi4ka_support'
export const SUPPORT_URL = 'https://t.me/ximi4ka_support'

/** Публичный Telegram-канал бренда. */
export const TELEGRAM_CHANNEL_URL = 'https://t.me/ximi4kapublic'

/** Публичные профили бренда — для schema.org `sameAs`. */
export const SOCIAL_URLS = [
  TELEGRAM_CHANNEL_URL,
  'https://www.instagram.com/ximi4kaaa/',
  'https://www.tiktok.com/@ximi4ka',
  'https://www.youtube.com/@chemxenia',
] as const

/** Обучающие материалы: страница /get_materials, QR-коды на наборах. */
export const MATERIALS_GUIDE_URL = 'https://disk.yandex.ru/i/SDDjVabBNkSI_w'
export const MATERIALS_DISK_URL = 'https://disk.yandex.ru/d/30QylPnGXhqH3g'
export const MATERIALS_CLUB_URL = 'https://t.me/+2wj8GbrPE_wzZWY6'
