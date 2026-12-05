import { createHmac } from 'node:crypto'
import type { Request, Response } from 'express'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ROULETTE_VISITOR_COOKIE,
  ROULETTE_VISITOR_COOKIE_MAX_AGE_MS,
  hashVisitorToken,
  newVisitorToken,
  readVisitorTokenHash,
  rouletteIpHash,
  rouletteIpPepper,
  setVisitorCookie,
} from './visitor.js'

const reqWithCookies = (cookies: Record<string, unknown> | undefined) =>
  ({ cookies }) as unknown as Request

describe('cookie посетителя рулетки', () => {
  it('имя cookie и срок 30 дней', () => {
    expect(ROULETTE_VISITOR_COOKIE).toBe('roulette_vid')
    expect(ROULETTE_VISITOR_COOKIE_MAX_AGE_MS).toBe(30 * 24 * 60 * 60 * 1000)
  })

  it('токен — 32 случайных байта в base64url, каждый раз новый', () => {
    const a = newVisitorToken()
    const b = newVisitorToken()
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(Buffer.from(a, 'base64url')).toHaveLength(32)
    expect(a).not.toBe(b)
  })

  it('в базе — sha256 токена в hex', () => {
    expect(hashVisitorToken('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    )
  })

  it('readVisitorTokenHash: хеш токена из cookie; нет cookie или мусор — null', () => {
    const raw = newVisitorToken()
    expect(readVisitorTokenHash(reqWithCookies({ [ROULETTE_VISITOR_COOKIE]: raw }))).toBe(
      hashVisitorToken(raw),
    )
    expect(readVisitorTokenHash(reqWithCookies(undefined))).toBeNull()
    expect(readVisitorTokenHash(reqWithCookies({}))).toBeNull()
    expect(readVisitorTokenHash(reqWithCookies({ [ROULETTE_VISITOR_COOKIE]: '' }))).toBeNull()
    expect(
      readVisitorTokenHash(reqWithCookies({ [ROULETTE_VISITOR_COOKIE]: 'не токен; x' })),
    ).toBeNull()
    for (const bad of ['a'.repeat(42), 'a'.repeat(44), 'a'.repeat(500), `${'a'.repeat(42)}=`]) {
      expect(readVisitorTokenHash(reqWithCookies({ [ROULETTE_VISITOR_COOKIE]: bad }))).toBeNull()
    }
    const ok = 'A'.repeat(20) + '_-' + 'z9'.repeat(10) + 'x'
    expect(ok).toHaveLength(43)
    expect(readVisitorTokenHash(reqWithCookies({ [ROULETTE_VISITOR_COOKIE]: ok }))).toBe(
      hashVisitorToken(ok),
    )
  })

  it('setVisitorCookie: httpOnly, SameSite=Lax, Path=/, 30 дней, Secure только на проде', () => {
    const calls: unknown[][] = []
    const res = { cookie: (...args: unknown[]) => calls.push(args) } as unknown as Response
    setVisitorCookie(res, 'tok')
    expect(calls).toEqual([
      [
        'roulette_vid',
        'tok',
        {
          sameSite: 'lax',
          secure: false,
          path: '/',
          httpOnly: true,
          maxAge: ROULETTE_VISITOR_COOKIE_MAX_AGE_MS,
        },
      ],
    ])
  })
})

describe('хеш IP для лимита спинов', () => {
  const hmac = (pepper: string, data: string) =>
    createHmac('sha256', pepper).update(data).digest('hex')

  beforeEach(() => {
    vi.stubEnv('ROULETTE_IP_PEPPER', 'pepper-test')
    vi.stubEnv('ADMIN_SESSION_SECRET', '')
  })
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('HMAC-SHA256 с перцем ROULETTE_IP_PEPPER от "roulette:" + IPv4', () => {
    expect(rouletteIpHash('1.2.3.4')).toMatch(/^[0-9a-f]{64}$/)
    expect(rouletteIpHash('1.2.3.4')).toBe(hmac('pepper-test', 'roulette:1.2.3.4'))
    expect(rouletteIpHash('1.2.3.4')).not.toBe(rouletteIpHash('1.2.3.5'))
  })

  it('другой перец — другой хеш: без секрета адрес не перебрать по словарю', () => {
    const a = rouletteIpHash('1.2.3.4')
    vi.stubEnv('ROULETTE_IP_PEPPER', 'pepper-other')
    expect(rouletteIpHash('1.2.3.4')).not.toBe(a)
  })

  it('перец не задан — берётся ADMIN_SESSION_SECRET', () => {
    vi.stubEnv('ROULETTE_IP_PEPPER', '  ')
    vi.stubEnv('ADMIN_SESSION_SECRET', 'admin-secret')
    expect(rouletteIpPepper()).toBe('admin-secret')
    expect(rouletteIpHash('1.2.3.4')).toBe(hmac('admin-secret', 'roulette:1.2.3.4'))
  })

  it('нет ни перца, ни секрета — случайный перец процесса: стабилен, не пустой и не константа', () => {
    vi.stubEnv('ROULETTE_IP_PEPPER', '')
    vi.stubEnv('ADMIN_SESSION_SECRET', '')
    const pepper = rouletteIpPepper()
    expect(pepper).toMatch(/^[0-9a-f]{64}$/)
    expect(rouletteIpPepper()).toBe(pepper)
    expect(rouletteIpHash('1.2.3.4')).toBe(hmac(pepper, 'roulette:1.2.3.4'))
  })

  it('IPv4 в виде ::ffff: — тот же адрес', () => {
    expect(rouletteIpHash('::ffff:1.2.3.4')).toBe(rouletteIpHash('1.2.3.4'))
    expect(rouletteIpHash('::FFFF:1.2.3.4')).toBe(rouletteIpHash('1.2.3.4'))
    expect(rouletteIpHash('::ffff:0102:0304')).toBe(rouletteIpHash('1.2.3.4'))
    expect(rouletteIpHash('0:0:0:0:0:ffff:102:304')).toBe(rouletteIpHash('1.2.3.4'))
    expect(rouletteIpHash('::ffff:0102:0305')).not.toBe(rouletteIpHash('1.2.3.4'))
  })

  it('IPv6 считается по /64', () => {
    expect(rouletteIpHash('2a00:1:2:3:aa::1')).toBe(rouletteIpHash('2a00:1:2:3:bb::9'))
    expect(rouletteIpHash('2a00:1:2:3::1')).not.toBe(rouletteIpHash('2a00:1:2:4::1'))
  })

  it('IPv6 в разной записи одной сети /64 — один ключ', () => {
    // сокращение нулей, ведущие нули групп, регистр, зона
    expect(rouletteIpHash('2a00::1')).toBe(rouletteIpHash('2a00:0:0:0:ffff::'))
    expect(rouletteIpHash('2A00:0001:0002:0003::1')).toBe(rouletteIpHash('2a00:1:2:3::9'))
    expect(rouletteIpHash('fe80::1%eth0')).toBe(rouletteIpHash('fe80::2'))
    expect(rouletteIpHash('2a00:1:2:3:4:5:6:7')).toBe(rouletteIpHash('2a00:1:2:3::'))
    expect(rouletteIpHash('2a00:1::')).not.toBe(rouletteIpHash('2a00:2::'))
  })

  it('пустой адрес — ключ unknown', () => {
    const unknown = hmac('pepper-test', 'roulette:unknown')
    expect(rouletteIpHash(undefined)).toBe(unknown)
    expect(rouletteIpHash('')).toBe(unknown)
    expect(rouletteIpHash('  ')).toBe(unknown)
  })
})
