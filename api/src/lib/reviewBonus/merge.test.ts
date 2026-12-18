import 'reflect-metadata'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { AppDataSource } from '../../config/dataSource.js'
import { Customer } from '../../entities/Customer.js'
import { resetAccountTables } from '../../routes/testUtils.js'
import { mergeCustomers } from '../account/customers.js'
import { applyCoinTransaction } from '../coins/ledger.js'
import { approveReviewBonusClaim, reviewBonusKey } from './claims.js'

type Status = 'pending' | 'approved' | 'rejected'

describe('слияние аккаунтов: заявка на бонус за отзыв', () => {
  beforeAll(async () => {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize()
  })
  afterAll(async () => {
    if (AppDataSource.isInitialized) await AppDataSource.destroy()
  })
  beforeEach(resetAccountTables)

  const repo = () => AppDataSource.getRepository(Customer)
  const mkCustomer = (email: string) => repo().save(repo().create({ email }))
  const merge = (keepId: string, dropId: string) =>
    AppDataSource.transaction((em) => mergeCustomers(em, keepId, dropId))

  // Заявка в нужном статусе; approved — с настоящей записью журнала, как после подтверждения.
  async function mkClaim(
    customerId: string,
    status: Status,
    proof = `отзыв ${status}`,
  ): Promise<{ id: string; txId: string | null }> {
    let txId: string | null = null
    if (status === 'approved') {
      await AppDataSource.transaction((em) =>
        applyCoinTransaction(em, {
          customerId,
          amount: 500,
          kind: 'review_bonus',
          idempotencyKey: reviewBonusKey(customerId),
        }),
      )
      const rows: { id: string }[] = await AppDataSource.query(
        'SELECT id FROM coin_transactions WHERE idempotency_key = $1',
        [reviewBonusKey(customerId)],
      )
      txId = rows[0].id
    }
    const rows: { id: string }[] = await AppDataSource.query(
      `INSERT INTO review_bonus_claims (customer_id, proof, status, coin_transaction_id, reviewed_at)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id`,
      [customerId, proof, status, txId, status === 'pending' ? null : new Date()],
    )
    return { id: rows[0].id, txId }
  }

  const claims = () =>
    AppDataSource.query(
      'SELECT id, customer_id, status, proof, coin_transaction_id FROM review_bonus_claims',
    ) as Promise<
      {
        id: string
        customer_id: string
        status: Status
        proof: string
        coin_transaction_id: string | null
      }[]
    >
  const bonusRows = (customerId: string) =>
    AppDataSource.query(
      `SELECT id FROM coin_transactions WHERE customer_id = $1 AND kind = 'review_bonus'`,
      [customerId],
    )
  const balanceOf = async (id: string) => (await repo().findOneByOrFail({ id })).coinBalance
  const exists = async (id: string) => (await repo().findOneBy({ id })) !== null

  it('заявка только у удаляемого — переезжает к оставшемуся', async () => {
    const keep = await mkCustomer('keep@test.local')
    const drop = await mkCustomer('drop@test.local')
    const c = await mkClaim(drop.id, 'pending', 'Иван П.')
    await merge(keep.id, drop.id)
    expect(await exists(drop.id)).toBe(false)
    expect(await claims()).toEqual([
      expect.objectContaining({
        id: c.id,
        customer_id: keep.id,
        status: 'pending',
        proof: 'Иван П.',
      }),
    ])
  })

  it('pending у оставшегося + approved у удаляемого — одна approved, второго начисления нет', async () => {
    const keep = await mkCustomer('keep@test.local')
    const drop = await mkCustomer('drop@test.local')
    await mkClaim(keep.id, 'pending')
    const dropClaim = await mkClaim(drop.id, 'approved')
    await merge(keep.id, drop.id)

    const rows = await claims()
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      customer_id: keep.id,
      status: 'approved',
      coin_transaction_id: dropClaim.txId,
    })
    expect(await balanceOf(keep.id)).toBe(500)

    const r = await AppDataSource.transaction((em) =>
      approveReviewBonusClaim(em, rows[0].id, randomUUID()),
    )
    expect(r.changed).toBe(false)
    expect(await bonusRows(keep.id)).toHaveLength(1)
    expect(await balanceOf(keep.id)).toBe(500)
  })

  it('approved у обоих — одна строка (оставшегося), химикоины не снимаются', async () => {
    const keep = await mkCustomer('keep@test.local')
    const drop = await mkCustomer('drop@test.local')
    const keepClaim = await mkClaim(keep.id, 'approved')
    await mkClaim(drop.id, 'approved')
    await merge(keep.id, drop.id)

    const rows = await claims()
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      id: keepClaim.id,
      customer_id: keep.id,
      status: 'approved',
      coin_transaction_id: keepClaim.txId,
    })
    expect(await bonusRows(keep.id)).toHaveLength(2)
    expect(await balanceOf(keep.id)).toBe(1000)
  })

  it('rejected у оставшегося + pending у удаляемого — pending у оставшегося', async () => {
    const keep = await mkCustomer('keep@test.local')
    const drop = await mkCustomer('drop@test.local')
    await mkClaim(keep.id, 'rejected', 'опечатка')
    const dropClaim = await mkClaim(drop.id, 'pending', 'Иван П.')
    await merge(keep.id, drop.id)
    expect(await claims()).toEqual([
      expect.objectContaining({
        id: dropClaim.id,
        customer_id: keep.id,
        status: 'pending',
        proof: 'Иван П.',
      }),
    ])
  })

  it('равные статусы — остаётся заявка оставшегося', async () => {
    const keep = await mkCustomer('keep@test.local')
    const drop = await mkCustomer('drop@test.local')
    const keepClaim = await mkClaim(keep.id, 'pending', 'свой')
    await mkClaim(drop.id, 'pending', 'чужой')
    await merge(keep.id, drop.id)
    expect(await claims()).toEqual([
      expect.objectContaining({ id: keepClaim.id, customer_id: keep.id, proof: 'свой' }),
    ])
  })

  it('approved у оставшегося + pending у удаляемого — остаётся approved', async () => {
    const keep = await mkCustomer('keep@test.local')
    const drop = await mkCustomer('drop@test.local')
    const keepClaim = await mkClaim(keep.id, 'approved')
    await mkClaim(drop.id, 'pending')
    await merge(keep.id, drop.id)
    expect(await claims()).toEqual([
      expect.objectContaining({ id: keepClaim.id, customer_id: keep.id, status: 'approved' }),
    ])
    expect(await balanceOf(keep.id)).toBe(500)
  })

  it('без заявок — слияние как раньше', async () => {
    const keep = await mkCustomer('keep@test.local')
    const drop = await mkCustomer('drop@test.local')
    await merge(keep.id, drop.id)
    expect(await exists(drop.id)).toBe(false)
    expect(await exists(keep.id)).toBe(true)
    expect(await claims()).toEqual([])
  })
})
