import 'reflect-metadata'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { AppDataSource } from '../../config/dataSource.js'
import { Customer } from '../../entities/Customer.js'
import { resetAccountTables, seedOrder } from '../../routes/testUtils.js'
import {
  getAccountReviewBonus,
  hasPaidOrder,
  reviewBonusKey,
  submitReviewBonusClaim,
} from './claims.js'

describe('заявки на бонус за отзыв', () => {
  beforeAll(async () => {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize()
  })
  afterAll(async () => {
    if (AppDataSource.isInitialized) await AppDataSource.destroy()
  })
  beforeEach(resetAccountTables)

  const mkCustomer = async (email: string) =>
    AppDataSource.getRepository(Customer).save(
      AppDataSource.getRepository(Customer).create({ email }),
    )
  const em = () => AppDataSource.manager

  it('ключ журнала', () => {
    expect(reviewBonusKey('abc')).toBe('review_bonus:yandex:abc')
  })

  it('hasPaidOrder: оплаченный заказ считается, удалённый и неоплаченный нет', async () => {
    const c = await mkCustomer('a@test.local')
    expect(await hasPaidOrder(em(), c.id)).toBe(false)
    await seedOrder({ customerId: c.id, status: 'pending' })
    await seedOrder({ customerId: c.id, status: 'paid', deletedAt: new Date() })
    expect(await hasPaidOrder(em(), c.id)).toBe(false)
    await seedOrder({ customerId: c.id, status: 'shipped' })
    expect(await hasPaidOrder(em(), c.id)).toBe(true)
  })

  it('getAccountReviewBonus: без заявки none, eligible по заказу', async () => {
    const c = await mkCustomer('a@test.local')
    expect(await getAccountReviewBonus(em(), c.id)).toEqual({
      status: 'none',
      eligible: false,
      proof: null,
      rejectReason: null,
      coins: 500,
    })
    await seedOrder({ customerId: c.id, status: 'paid' })
    expect((await getAccountReviewBonus(em(), c.id)).eligible).toBe(true)
  })

  it('submit: без оплаченного заказа 403', async () => {
    const c = await mkCustomer('a@test.local')
    await expect(submitReviewBonusClaim(em(), c.id, 'x')).rejects.toMatchObject({
      status: 403,
      code: 'no_paid_order',
    })
  })

  it('submit: создаёт pending, повтор обновляет proof, approved даёт 409', async () => {
    const c = await mkCustomer('a@test.local')
    await seedOrder({ customerId: c.id, status: 'paid' })
    const first = await submitReviewBonusClaim(em(), c.id, 'one')
    expect(first.status).toBe('pending')
    const second = await submitReviewBonusClaim(em(), c.id, 'two')
    expect(second.proof).toBe('two')
    const rows = await AppDataSource.query('SELECT * FROM review_bonus_claims')
    expect(rows).toHaveLength(1)
    await AppDataSource.query(`UPDATE review_bonus_claims SET status = 'approved'`)
    await expect(submitReviewBonusClaim(em(), c.id, 'three')).rejects.toMatchObject({
      status: 409,
      code: 'already_approved',
    })
  })

  it('submit: после отказа снова pending, причина и решение сброшены', async () => {
    const c = await mkCustomer('a@test.local')
    await seedOrder({ customerId: c.id, status: 'paid' })
    await submitReviewBonusClaim(em(), c.id, 'one')
    await AppDataSource.query(
      `UPDATE review_bonus_claims SET status = 'rejected', reject_reason = 'нет отзыва', reviewed_at = now()`,
    )
    const view = await submitReviewBonusClaim(em(), c.id, 'again')
    expect(view).toMatchObject({ status: 'pending', proof: 'again', rejectReason: null })
    const [row] = await AppDataSource.query(
      'SELECT reviewed_at, reviewed_by FROM review_bonus_claims',
    )
    expect(row.reviewed_at).toBeNull()
  })
})
