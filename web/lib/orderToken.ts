// Секрет заказа (publicToken) в браузере, где заказ оформили. Без секрета публичный
// статус отдаёт только номер и статус — ни суммы, ни способа оплаты, ни дат, ни трека.
// Обычно секрет приходит во фрагменте ссылки (#t=…), но есть пути без него: старые
// платёжные ссылки возвращают на /success с одним номером заказа, а форма «Отследить
// заказ» спрашивает только номер. Здесь секрет запоминается при оформлении и при
// открытии страницы заказа по ссылке с секретом, чтобы тот же браузер видел заказ целиком.
// Хранилище — localStorage, как снимок покупки для Метрики (lib/metrika.ts): секрет и так
// лежит в истории браузера в адресе страницы заказа.

const PREFIX = 'ximi4ka-order-token:'
// Трек СДЭК появляется через несколько дней после оформления, посылка идёт до пары недель:
// 90 дней хватает с запасом, а хранилище не растёт.
const TTL_MS = 90 * 24 * 60 * 60 * 1000

interface Stored {
  ts: number
  token: string
}

function storage(): Storage | null {
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage
  } catch {
    return null
  }
}

function parse(raw: string | null): Stored | null {
  if (!raw) return null
  try {
    const v = JSON.parse(raw) as Partial<Stored>
    return typeof v.ts === 'number' && typeof v.token === 'string' && v.token !== ''
      ? { ts: v.ts, token: v.token }
      : null
  } catch {
    return null
  }
}

function purgeExpired(s: Storage, now: number): void {
  for (let i = s.length - 1; i >= 0; i -= 1) {
    const key = s.key(i)
    if (!key?.startsWith(PREFIX)) continue
    const v = parse(s.getItem(key))
    if (!v || now - v.ts > TTL_MS) s.removeItem(key)
  }
}

export function rememberOrderToken(orderNumber: string, token: string): void {
  const s = storage()
  if (!s || !orderNumber || !token) return
  const now = Date.now()
  try {
    purgeExpired(s, now)
    s.setItem(PREFIX + orderNumber, JSON.stringify({ ts: now, token } satisfies Stored))
  } catch {
    // переполненное или закрытое хранилище — страница покажет заказ без подробностей
  }
}

export function recallOrderToken(orderNumber: string): string | null {
  const s = storage()
  if (!s) return null
  try {
    const v = parse(s.getItem(PREFIX + orderNumber))
    if (!v) return null
    if (Date.now() - v.ts > TTL_MS) {
      s.removeItem(PREFIX + orderNumber)
      return null
    }
    return v.token
  } catch {
    return null
  }
}
