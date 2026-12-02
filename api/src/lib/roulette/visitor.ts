import { createHash, randomBytes } from 'node:crypto'
import type { Request, Response } from 'express'
import { cookieBase } from '../account/session.js'

// Анонимный посетитель рулетки: один спин на браузер. Сырой токен живёт только в
// httpOnly-cookie roulette_vid, в базе — его sha256 (roulette_spins.visitor_token_hash).

export const ROULETTE_VISITOR_COOKIE = 'roulette_vid'
export const ROULETTE_VISITOR_COOKIE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000

// newVisitorToken: 32 байта → 43 символа base64url; чужое и битое в cookie не хешируем.
const TOKEN_RE = /^[A-Za-z0-9_-]{16,128}$/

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

/** Первые 4 группы IPv6 (сеть /64) в каноничной записи; не IPv6 — null. */
function ipv6Prefix64(ip: string): string | null {
  const addr = ip.split('%')[0].toLowerCase()
  if (!addr.includes(':')) return null
  const parts = addr.split('::')
  if (parts.length > 2) return null
  // хвост вида a.b.c.d занимает две группы
  const groups = (s: string): string[] =>
    s === '' ? [] : s.split(':').flatMap((g) => (g.includes('.') ? ['0', '0'] : [g]))
  const head = groups(parts[0])
  const tail = parts.length === 2 ? groups(parts[1]) : []
  const fill = parts.length === 2 ? Math.max(0, 8 - head.length - tail.length) : 0
  const all = [...head, ...Array<string>(fill).fill('0'), ...tail]
  if (all.length < 4 || !all.slice(0, 4).every((g) => /^[0-9a-f]{1,4}$/.test(g))) return null
  return `${all
    .slice(0, 4)
    .map((g) => parseInt(g, 16).toString(16))
    .join(':')}::/64`
}

/**
 * Ключ лимита «3 спина в сутки с IP»: sha256 hex от 'roulette:' + адрес. IPv4 из
 * записи ::ffff:a.b.c.d — как обычный IPv4; IPv6 — по сети /64 (у провайдеров
 * абоненту выдаётся целая /64); пусто — 'unknown'.
 */
export function rouletteIpHash(ip: string | undefined): string {
  let key = (ip ?? '').trim()
  if (/^::ffff:/i.test(key) && key.includes('.')) key = key.slice('::ffff:'.length)
  if (key === '') key = 'unknown'
  else key = ipv6Prefix64(key) ?? key.toLowerCase()
  return createHash('sha256').update(`roulette:${key}`).digest('hex')
}
