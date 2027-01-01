import 'reflect-metadata'
import { randomUUID } from 'node:crypto'
import request from 'supertest'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp } from '../app.js'
import { AppDataSource } from '../config/dataSource.js'
import { AdminUser } from '../entities/AdminUser.js'
import { Customer } from '../entities/Customer.js'
import { applyCoinTransaction } from '../lib/coins/ledger.js'
import { MemoryMailer, setMailerForTests, type MailMessage } from '../lib/mail/mailer.js'
import {
  authHeaders,
  loginAsAdmin,
  loginAsEditor,
  resetAccountTables,
  seedOrder,
  TEST_ADMIN_EMAIL,
  type AdminAuth,
} from './testUtils.js'

type Status = 'pending' | 'approved' | 'rejected'

describe('админка: заявки на бонус за отзыв', () => {
  let app: ReturnType<typeof createApp>
  let auth: AdminAuth
  let mailer: MemoryMailer
  let adminId: string

  beforeAll(async () => {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize()
    app = createApp()
  })
  afterAll(async () => {
    if (AppDataSource.isInitialized) await AppDataSource.destroy()
  })
  beforeEach(async () => {
    await resetAccountTables()
    auth = await loginAsAdmin(app)
    adminId = (
      await AppDataSource.getRepository(AdminUser).findOneByOrFail({ email: TEST_ADMIN_EMAIL })
    ).id
    mailer = new MemoryMailer()
    setMailerForTests(mailer)
  })
  afterEach(() => {
    setMailerForTests(null)
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
  })

  const repo = () => AppDataSource.getRepository(Customer)
  const mkCustomer = (over: Partial<Customer>) => repo().save(repo().create(over))

  async function mkClaim(
    customerId: string,
    opts: { status?: Status; proof?: string; updatedAt?: string; rejectReason?: string } = {},
  ): Promise<string> {
    const rows: { id: string }[] = await AppDataSource.query(
      `INSERT INTO review_bonus_claims (customer_id, proof, status, reject_reason, updated_at)
       VALUES ($1, $2, $3, $4, COALESCE($5::timestamptz, now()))
       RETURNING id`,
      [
        customerId,
        opts.proof ?? 'Иван П.',
        opts.status ?? 'pending',
        opts.rejectReason ?? null,
        opts.updatedAt ?? null,
      ],
    )
    return rows[0].id
  }

  const bonusRows = (customerId: string) =>
    AppDataSource.query(
      `SELECT * FROM coin_transactions WHERE customer_id = $1 AND kind = 'review_bonus'`,
      [customerId],
    )
  const balanceOf = async (customerId: string) =>
    (await repo().findOneByOrFail({ id: customerId })).coinBalance
  const claimRow = async (id: string) =>
    (await AppDataSource.query('SELECT * FROM review_bonus_claims WHERE id = $1', [id]))[0]

  const list = (query = '') =>
    request(app).get(`/api/admin/review-bonus${query}`).set(authHeaders(auth))
  const approve = (id: string, headers = authHeaders(auth)) =>
    request(app).post(`/api/admin/review-bonus/${id}/approve`).set(headers).send({})
  const reject = (id: string, body: unknown = {}, headers = authHeaders(auth)) =>
    request(app)
      .post(`/api/admin/review-bonus/${id}/reject`)
      .set(headers)
      .send(body as object)

  describe('доступ', () => {
    it('редактору — 403 на всех маршрутах', async () => {
      const c = await mkCustomer({ email: 'a@test.local' })
      const id = await mkClaim(c.id)
      const editor = authHeaders(await loginAsEditor(app))
      expect((await request(app).get('/api/admin/review-bonus').set(editor)).status).toBe(403)
      expect((await request(app).get('/api/admin/review-bonus/count').set(editor)).status).toBe(403)
      expect((await approve(id, editor)).status).toBe(403)
      expect((await reject(id, {}, editor)).status).toBe(403)
      expect(await bonusRows(c.id)).toHaveLength(0)
      expect((await claimRow(id)).status).toBe('pending')
    })

    it('без сессии — 401', async () => {
      expect((await request(app).get('/api/admin/review-bonus')).status).toBe(401)
    })

    it('неизвестный id — 404, не-uuid — 400', async () => {
      expect((await approve(randomUUID())).status).toBe(404)
      expect((await reject(randomUUID())).status).toBe(404)
      expect((await approve('not-a-uuid')).status).toBe(400)
      expect((await reject('not-a-uuid')).status).toBe(400)
    })
  })

  describe('очередь', () => {
    it('по умолчанию только pending, новые сверху, с hasPaidOrder и контактами', async () => {
      const a = await mkCustomer({ email: 'a@test.local', name: 'Аня' })
      const b = await mkCustomer({ telegramUsername: 'bob_tg', telegramId: 42 })
      const c = await mkCustomer({ email: 'c@test.local' })
      await seedOrder({ customerId: a.id, status: 'paid' })
      await seedOrder({ customerId: b.id, status: 'pending' })
      const older = await mkClaim(a.id, { updatedAt: '2026-12-01T10:00:00Z', proof: 'Аня А.' })
      const newer = await mkClaim(b.id, { updatedAt: '2026-12-05T10:00:00Z' })
      await mkClaim(c.id, { status: 'approved' })

      const res = await list()
      expect(res.status).toBe(200)
      const page = res.body.data
      expect(page).toMatchObject({ total: 2, page: 1, pageSize: 50 })
      expect(page.items.map((i: { id: string }) => i.id)).toEqual([newer, older])
      expect(page.items[1]).toMatchObject({
        id: older,
        customerId: a.id,
        customerEmail: 'a@test.local',
        customerTelegram: null,
        customerName: 'Аня',
        hasPaidOrder: true,
        proof: 'Аня А.',
        status: 'pending',
        rejectReason: null,
        reviewedAt: null,
      })
      expect(page.items[0]).toMatchObject({
        customerEmail: null,
        customerTelegram: 'bob_tg',
        hasPaidOrder: false,
      })
      expect(typeof page.items[0].createdAt).toBe('string')
      expect(typeof page.items[0].updatedAt).toBe('string')
    })

    it('?status=approved отдаёт подтверждённые', async () => {
      const a = await mkCustomer({ email: 'a@test.local' })
      const b = await mkCustomer({ email: 'b@test.local' })
      await mkClaim(a.id)
      const approved = await mkClaim(b.id, { status: 'approved' })
      const res = await list('?status=approved')
      expect(res.status).toBe(200)
      expect(res.body.data.total).toBe(1)
      expect(res.body.data.items.map((i: { id: string }) => i.id)).toEqual([approved])
    })

    it('неизвестный status — 400', async () => {
      expect((await list('?status=all')).status).toBe(400)
    })

    it('count = число pending', async () => {
      const ids = await Promise.all(
        ['a', 'b', 'c', 'd'].map((n) => mkCustomer({ email: `${n}@test.local` })),
      )
      await mkClaim(ids[0].id)
      await mkClaim(ids[1].id)
      await mkClaim(ids[2].id, { status: 'approved' })
      await mkClaim(ids[3].id, { status: 'rejected' })
      const res = await request(app).get('/api/admin/review-bonus/count').set(authHeaders(auth))
      expect(res.status).toBe(200)
      expect(res.body.data).toEqual({ pending: 2 })
    })
  })

  describe('подтверждение', () => {
    it('начисляет 500 одной записью журнала и шлёт одно письмо', async () => {
      const c = await mkCustomer({ email: 'a@test.local' })
      const id = await mkClaim(c.id)
      const res = await approve(id)
      expect(res.status).toBe(200)
      expect(res.body.data).toMatchObject({ changed: true, balance: 500 })
      expect(res.body.data.claim).toMatchObject({ id, status: 'approved' })
      expect(typeof res.body.data.claim.reviewedAt).toBe('string')

      expect(await balanceOf(c.id)).toBe(500)
      const rows = await bonusRows(c.id)
      expect(rows).toHaveLength(1)
      expect(rows[0]).toMatchObject({
        amount: 500,
        idempotency_key: `review_bonus:yandex:${c.id}`,
        admin_user_id: adminId,
        comment: 'Отзыв в Яндексе',
      })
      const row = await claimRow(id)
      expect(row).toMatchObject({
        status: 'approved',
        reviewed_by: adminId,
        coin_transaction_id: rows[0].id,
      })
      expect(row.reviewed_at).toBeInstanceOf(Date)

      expect(mailer.sent).toHaveLength(1)
      expect(mailer.sent[0]).toMatchObject({
        to: 'a@test.local',
        subject: '500 химикоинов за отзыв начислены',
      })
      expect(mailer.sent[0].text).toContain('на балансе сейчас 500')
    })

    it('WEB_ORIGIN со слешем на конце — ссылка в письме без двойного слеша', async () => {
      vi.stubEnv('WEB_ORIGIN', 'https://shop.test/')
      const c = await mkCustomer({ email: 'a@test.local' })
      expect((await approve(await mkClaim(c.id))).status).toBe(200)
      expect(mailer.sent).toHaveLength(1)
      expect(mailer.sent[0].text).toContain('https://shop.test/account')
      expect(mailer.sent[0].text).not.toContain('//account')
    })

    it('два параллельных подтверждения: оба 200, одна запись журнала, одно письмо', async () => {
      const c = await mkCustomer({ email: 'a@test.local' })
      const id = await mkClaim(c.id)
      const [r1, r2] = await Promise.all([approve(id), approve(id)])
      expect(r1.status).toBe(200)
      expect(r2.status).toBe(200)
      expect([r1.body.data.changed, r2.body.data.changed].sort()).toEqual([false, true])
      expect(await bonusRows(c.id)).toHaveLength(1)
      expect(await balanceOf(c.id)).toBe(500)
      expect(mailer.sent).toHaveLength(1)
    })

    it('повтор — 200, changed: false, без второго начисления и письма', async () => {
      const c = await mkCustomer({ email: 'a@test.local' })
      const id = await mkClaim(c.id)
      expect((await approve(id)).status).toBe(200)
      const again = await approve(id)
      expect(again.status).toBe(200)
      expect(again.body.data).toMatchObject({ changed: false, claim: { status: 'approved' } })
      expect(await bonusRows(c.id)).toHaveLength(1)
      expect(mailer.sent).toHaveLength(1)
    })

    it('не зависит от оплаченного заказа: решает админ', async () => {
      const c = await mkCustomer({ email: 'a@test.local' })
      const id = await mkClaim(c.id)
      const res = await approve(id)
      expect(res.status).toBe(200)
      expect(res.body.data.claim.hasPaidOrder).toBe(false)
      expect(await balanceOf(c.id)).toBe(500)
    })

    it('бонус уже есть в журнале (перенесён слиянием) — approved без второго начисления', async () => {
      const c = await mkCustomer({ email: 'a@test.local' })
      await AppDataSource.transaction((em) =>
        applyCoinTransaction(em, {
          customerId: c.id,
          amount: 500,
          kind: 'review_bonus',
          idempotencyKey: `review_bonus:yandex:${randomUUID()}`,
        }),
      )
      const [existing] = await bonusRows(c.id)
      const id = await mkClaim(c.id)
      const res = await approve(id)
      expect(res.status).toBe(200)
      expect(res.body.data).toMatchObject({ changed: false, claim: { status: 'approved' } })
      expect(await bonusRows(c.id)).toHaveLength(1)
      expect(await balanceOf(c.id)).toBe(500)
      expect((await claimRow(id)).coin_transaction_id).toBe(existing.id)
      expect(mailer.sent).toHaveLength(0)
    })

    it('отклонённую — 409 not_pending', async () => {
      const c = await mkCustomer({ email: 'a@test.local' })
      const id = await mkClaim(c.id, { status: 'rejected' })
      const res = await approve(id)
      expect(res.status).toBe(409)
      expect(res.body.error.code).toBe('not_pending')
      expect(await bonusRows(c.id)).toHaveLength(0)
    })

    it('покупатель без email (только Telegram) — 200, писем нет', async () => {
      const c = await mkCustomer({ telegramUsername: 'tg_only', telegramId: 7 })
      const id = await mkClaim(c.id)
      const res = await approve(id)
      expect(res.status).toBe(200)
      expect(await balanceOf(c.id)).toBe(500)
      expect(mailer.sent).toHaveLength(0)
    })

    it('почта падает — всё равно 200, начисление есть, в логе только маска адреса', async () => {
      const c = await mkCustomer({ email: 'secret.person@test.local' })
      const id = await mkClaim(c.id)
      const err = Object.assign(new Error('SMTP down for secret.person@test.local'), {
        code: 'ECONNECTION',
      })
      setMailerForTests({
        send: async (_m: MailMessage) => {
          throw err
        },
      })
      const log = vi.spyOn(console, 'error').mockImplementation(() => {})
      const res = await approve(id)
      expect(res.status).toBe(200)
      expect(res.body.data.changed).toBe(true)
      expect(await balanceOf(c.id)).toBe(500)
      expect(log).toHaveBeenCalledWith('review-bonus: письмо', 's***@test.local', 'ECONNECTION')
      expect(JSON.stringify(log.mock.calls)).not.toContain('secret.person')
    })
  })

  describe('отклонение', () => {
    it('с причиной: rejected и письмо с причиной', async () => {
      const c = await mkCustomer({ email: 'a@test.local' })
      const id = await mkClaim(c.id)
      const res = await reject(id, { reason: 'Не нашли отзыв от «Иван П.»' })
      expect(res.status).toBe(200)
      expect(res.body.data).toMatchObject({
        changed: true,
        balance: null,
        claim: { id, status: 'rejected', rejectReason: 'Не нашли отзыв от «Иван П.»' },
      })
      const row = await claimRow(id)
      expect(row).toMatchObject({ status: 'rejected', reviewed_by: adminId })
      expect(row.reviewed_at).toBeInstanceOf(Date)
      expect(await bonusRows(c.id)).toHaveLength(0)
      expect(mailer.sent).toHaveLength(1)
      expect(mailer.sent[0]).toMatchObject({
        to: 'a@test.local',
        subject: 'Не нашли ваш отзыв в Яндексе',
      })
      expect(mailer.sent[0].text).toContain('Причина: Не нашли отзыв от «Иван П.»')
    })

    it('без тела и с пустой причиной — rejected без причины', async () => {
      const c = await mkCustomer({ email: 'a@test.local' })
      const id = await mkClaim(c.id)
      const res = await request(app)
        .post(`/api/admin/review-bonus/${id}/reject`)
        .set(authHeaders(auth))
      expect(res.status).toBe(200)
      expect(res.body.data.claim).toMatchObject({ status: 'rejected', rejectReason: null })
      expect(mailer.sent[0].text).not.toContain('Причина')

      const d = await mkCustomer({ email: 'd@test.local' })
      const id2 = await mkClaim(d.id)
      const res2 = await reject(id2, { reason: '   ' })
      expect(res2.status).toBe(200)
      expect(res2.body.data.claim.rejectReason).toBeNull()
    })

    it('причина длиннее 300 символов — 400, заявка не тронута', async () => {
      const c = await mkCustomer({ email: 'a@test.local' })
      const id = await mkClaim(c.id)
      const res = await reject(id, { reason: 'я'.repeat(301) })
      expect(res.status).toBe(400)
      expect((await claimRow(id)).status).toBe('pending')
      expect(mailer.sent).toHaveLength(0)
    })

    it('подтверждённую — 409 already_approved', async () => {
      const c = await mkCustomer({ email: 'a@test.local' })
      const id = await mkClaim(c.id)
      expect((await approve(id)).status).toBe(200)
      const res = await reject(id, { reason: 'передумали' })
      expect(res.status).toBe(409)
      expect(res.body.error.code).toBe('already_approved')
      expect((await claimRow(id)).status).toBe('approved')
      expect(await balanceOf(c.id)).toBe(500)
    })

    it('уже отклонённую — 409 not_pending, писем не прибавилось', async () => {
      const c = await mkCustomer({ email: 'a@test.local' })
      const id = await mkClaim(c.id, { status: 'rejected', rejectReason: 'старая' })
      const res = await reject(id, { reason: 'новая' })
      expect(res.status).toBe(409)
      expect(res.body.error.code).toBe('not_pending')
      expect((await claimRow(id)).reject_reason).toBe('старая')
      expect(mailer.sent).toHaveLength(0)
    })
  })
})
