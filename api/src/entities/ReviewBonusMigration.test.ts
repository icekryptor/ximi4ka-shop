import 'reflect-metadata'
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest'
import { AppDataSource } from '../config/dataSource.js'
import { AddReviewBonusClaims1790950000000 } from '../migrations/1790950000000-AddReviewBonusClaims.js'

// Миграция заявок на бонус за отзыв проверяется на тестовой базе (globalSetup уже накатил её).
// Тест лежит не в src/migrations: оттуда TypeORM подхватывает все *.ts как миграции.
async function exists(table: string, col?: string): Promise<boolean> {
  const rows = await AppDataSource.query(
    col
      ? `SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = $1 AND column_name = $2`
      : `SELECT 1 FROM information_schema.tables WHERE table_schema = current_schema() AND table_name = $1`,
    col ? [table, col] : [table],
  )
  return rows.length > 0
}

async function pgCode(promise: Promise<unknown>): Promise<string | undefined> {
  try {
    await promise
  } catch (err) {
    return (err as { code?: string }).code
  }
  return undefined
}

async function assertSchema(present: boolean) {
  expect(await exists('review_bonus_claims')).toBe(present)
  expect(await exists('site_settings', 'review_bonus_enabled')).toBe(present)
  expect(await exists('site_settings', 'review_bonus_yandex_url')).toBe(present)
}

describe('миграция AddReviewBonusClaims', () => {
  beforeAll(async () => {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize()
  })
  afterAll(async () => {
    if (AppDataSource.isInitialized) await AppDataSource.destroy()
  })

  it('таблица и колонки настроек есть', async () => {
    await assertSchema(true)
  })

  it('up идемпотентна, down затем up возвращает схему', async () => {
    const migration = new AddReviewBonusClaims1790950000000()
    const qr = AppDataSource.createQueryRunner()
    try {
      await migration.up(qr)
      await migration.up(qr)
      await assertSchema(true)
      await migration.down(qr)
      await assertSchema(false)
      await migration.up(qr)
      await assertSchema(true)
    } finally {
      await qr.release()
    }
  })

  describe('ограничения review_bonus_claims', () => {
    async function insertCustomer(email: string): Promise<string> {
      const [{ id }] = await AppDataSource.query(
        `INSERT INTO "customers" ("email") VALUES ($1) RETURNING id`,
        [email],
      )
      return id
    }
    const insertClaim = (customerId: string, status = 'pending', platform = 'yandex') =>
      AppDataSource.query(
        `INSERT INTO "review_bonus_claims" ("customer_id", "platform", "proof", "status")
         VALUES ($1, $2, 'мой ник', $3)`,
        [customerId, platform, status],
      )

    beforeEach(async () => {
      await AppDataSource.query(
        'TRUNCATE TABLE "review_bonus_claims", "customers" RESTART IDENTITY CASCADE',
      )
    })
    afterAll(async () => {
      await AppDataSource.query(
        'TRUNCATE TABLE "review_bonus_claims", "customers" RESTART IDENTITY CASCADE',
      )
    })

    it('вторая заявка с тем же (customer_id, yandex) — 23505', async () => {
      const c = await insertCustomer('a@b.c')
      await insertClaim(c)
      expect(await pgCode(insertClaim(c))).toBe('23505')
    })

    it('status = foo — 23514; три допустимых статуса проходят', async () => {
      const c = await insertCustomer('a@b.c')
      expect(await pgCode(insertClaim(c, 'foo'))).toBe('23514')
      for (const [i, status] of ['pending', 'approved', 'rejected'].entries()) {
        const id = await insertCustomer(`s${i}@b.c`)
        await insertClaim(id, status)
      }
    })

    it('platform, отличный от yandex, — 23514', async () => {
      const c = await insertCustomer('a@b.c')
      expect(await pgCode(insertClaim(c, 'pending', 'google'))).toBe('23514')
    })

    it('удаление покупателя с заявкой — 23503 (без каскада)', async () => {
      const c = await insertCustomer('a@b.c')
      await insertClaim(c)
      expect(await pgCode(AppDataSource.query(`DELETE FROM "customers" WHERE id = $1`, [c]))).toBe(
        '23503',
      )
    })

    it('индекс по (status, updated_at) есть', async () => {
      const rows = await AppDataSource.query(
        `SELECT indexname FROM pg_indexes WHERE tablename = 'review_bonus_claims'`,
      )
      expect(rows.map((r: { indexname: string }) => r.indexname)).toContain(
        'IDX_review_bonus_claims_status_updated',
      )
    })
  })
})
