import { createHash, createHmac, randomBytes } from 'node:crypto'
import type { Request, Response } from 'express'
import { cookieBase } from '../account/session.js'

// Анонимный посетитель рулетки: один спин на браузер. Сырой токен живёт только в
// httpOnly-cookie roulette_vid, в базе — его sha256 (roulette_spins.visitor_token_hash).

export const ROULETTE_VISITOR_COOKIE = 'roulette_vid'
export const ROULETTE_VISITOR_COOKIE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000

// Ровно то, что выдаёт newVisitorToken (32 байта → 43 символа base64url); прочее не хешируем.
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/

export function newVisitorToken(): string {
  return randomBytes(32).toString('base64url')
}

export function hashVisitorToken(raw: string): string {
  return createHash('sha256').update(raw).digest('hex')
}

export function readVisitorTokenHash(req: Request): string | null {
  const raw: unknown = req.cookies?.[ROULETTE_VISITOR_COOKIE]
  if (typeof raw !== 'string' || !TOKEN_RE.test(raw)) return null
  return hashVisitorToken(raw)
}

export function setVisitorCookie(res: Response, raw: string): void {
  res.cookie(ROULETTE_VISITOR_COOKIE, raw, {
    ...cookieBase(),
    httpOnly: true,
    maxAge: ROULETTE_VISITOR_COOKIE_MAX_AGE_MS,
  })
}

/** Восемь 16-битных групп IPv6 (сокращение ::, хвост a.b.c.d, зона %…); не IPv6 — null. */
function ipv6Groups(ip: string): number[] | null {
  const addr = ip.split('%')[0].toLowerCase()
  if (!addr.includes(':')) return null
  const parts = addr.split('::')
  if (parts.length > 2) return null
  const parse = (s: string): number[] | null => {
    if (s === '') return []
    const out: number[] = []
    for (const g of s.split(':')) {
      const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(g)
      if (v4) {
        const [a, b, c, d] = v4.slice(1).map(Number)
        if ([a, b, c, d].some((n) => n > 255)) return null
        out.push((a << 8) | b, (c << 8) | d)
      } else if (/^[0-9a-f]{1,4}$/.test(g)) out.push(parseInt(g, 16))
      else return null
    }
    return out
  }
  const head = parse(parts[0])
  const tail = parts.length === 2 ? parse(parts[1]) : []
  if (!head || !tail) return null
  const fill = parts.length === 2 ? 8 - head.length - tail.length : 0
  if (fill < 0 || head.length + fill + tail.length !== 8) return null
  return [...head, ...Array<number>(fill).fill(0), ...tail]
}

/** Ключ адреса: IPv4 как есть; IPv4-mapped IPv6 (::ffff:…) — тот же IPv4; IPv6 — сеть /64. */
function ipKey(ip: string): string {
  const g = ipv6Groups(ip)
  if (!g) return ip.toLowerCase()
  if (g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff) {
    return [g[6] >> 8, g[6] & 0xff, g[7] >> 8, g[7] & 0xff].join('.')
  }
  return `${g
    .slice(0, 4)
    .map((x) => x.toString(16))
    .join(':')}::/64`
}

// Случайный перец процесса — только если на сервере не задан ни один секрет ниже.
let processPepper: string | null = null

/**
 * Секрет для хеша IP (L2): ROULETTE_IP_PEPPER; не задан — ADMIN_SESSION_SECRET (уже лежит
 * в app.env); нет и его — случайный на запуск процесса (лимит «3 в сутки» тогда
 * обнуляется при перезапуске api). Константы в коде нет: без секрета адрес из базы
 * перебирался бы по словарю всех IPv4.
 */
export function rouletteIpPepper(env: NodeJS.ProcessEnv = process.env): string {
  const configured = env.ROULETTE_IP_PEPPER?.trim() || env.ADMIN_SESSION_SECRET?.trim()
  if (configured) return configured
  processPepper ??= randomBytes(32).toString('hex')
  return processPepper
}

/**
 * Ключ лимита «3 спина в сутки с IP»: HMAC-SHA256 с перцем (rouletteIpPepper) от
 * 'roulette:' + адрес. IPv4 из записи ::ffff:a.b.c.d или ::ffff:0102:0304 — как обычный
 * IPv4; IPv6 — по сети /64 (у провайдеров абоненту выдаётся целая /64); пусто — 'unknown'.
 */
export function rouletteIpHash(ip: string | undefined): string {
  const raw = (ip ?? '').trim()
  const key = raw === '' ? 'unknown' : ipKey(raw)
  return createHmac('sha256', rouletteIpPepper()).update(`roulette:${key}`).digest('hex')
}
