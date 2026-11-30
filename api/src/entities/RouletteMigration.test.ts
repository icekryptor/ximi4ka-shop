import 'reflect-metadata'
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { AppDataSource } from '../config/dataSource.js'
import { AddRoulette1790890000000 } from '../migrations/1790890000000-AddRoulette.js'

// Миграция рулетки проверяется на тестовой базе (globalSetup уже накатил её).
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

async function insertOrder(number: string): Promise<string> {
  const [{ id }] = await AppDataSource.query(
    `INSERT INTO "orders" ("order_number", "customer_name", "customer_phone", "customer_email", "delivery_method", "delivery_address", "subtotal_rub", "shipping_rub", "total_rub", "payment_provider")
     VALUES ($1, 'x', '1', 'a@b.c', 'cdek', '{}'::jsonb, 1, 0, 1, 'tbank') RETURNING id`,
    [number],
  )
  return id
}

async function assertSchema(present: boolean) {
  expect(await exists('order_spins')).toBe(present)
  expect(await exists('order_items', 'gift_source')).toBe(present)
  expect(await exists('site_settings', 'roulette_enabled')).toBe(present)
}

describe('миграция AddRoulette', () => {
  beforeAll(async () => {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize()
  })
  afterAll(async () => {
    if (AppDataSource.isInitialized) await AppDataSource.destroy()
  })

  it('таблица и колонки есть; настройка по умолчанию false', async () => {
    await assertSchema(true)
    const [row] = await AppDataSource.query(
      `SELECT data_type, is_nullable, column_default FROM information_schema.columns
       WHERE table_name = 'site_settings' AND column_name = 'roulette_enabled'`,
    )
    expect(row).toEqual({ data_type: 'boolean', is_nullable: 'NO', column_default: 'false' })
  })

  it('up идемпотентна, down затем up возвращает схему', async () => {
    const migration = new AddRoulette1790890000000()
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

  it('CHECK: статус и spun_by принимают только допустимые значения', async () => {
    await AppDataSource.query('TRUNCATE TABLE "orders" RESTART IDENTITY CASCADE')
    const id = await insertOrder('T-1')
    await expect(
      AppDataSource.query(`INSERT INTO "order_spins" ("order_id", "status") VALUES ($1, 'bogus')`, [
        id,
      ]),
    ).rejects.toThrow()
    await AppDataSource.query('TRUNCATE TABLE "orders" RESTART IDENTITY CASCADE')
  })

  it('бэкфилл: подарок без gift_source после up получает threshold, платная строка остаётся NULL', async () => {
    const migration = new AddRoulette1790890000000()
    const qr = AppDataSource.createQueryRunner()
    try {
      await AppDataSource.query('TRUNCATE TABLE "orders", "products" RESTART IDENTITY CASCADE')
      const orderId = await insertOrder('T-2')
      const [{ id: productId }] = await AppDataSource.query(
        `INSERT INTO "products" ("slug", "name", "price_rub") VALUES ('p', 'P', 100) RETURNING id`,
      )
      await migration.down(qr)
      for (const isGift of [true, false]) {
        await AppDataSource.query(
          `INSERT INTO "order_items" ("order_id", "product_id", "product_snapshot", "quantity", "unit_price_rub", "is_gift")
           VALUES ($1, $2, '{}'::jsonb, 1, 0, $3)`,
          [orderId, productId, isGift],
        )
      }
      await migration.up(qr)
      const rows = await AppDataSource.query(
        `SELECT is_gift, gift_source FROM "order_items" ORDER BY is_gift`,
      )
      expect(rows).toEqual([
        { is_gift: false, gift_source: null },
        { is_gift: true, gift_source: 'threshold' },
      ])
    } finally {
      await migration.up(qr)
      await qr.release()
      await AppDataSource.query('TRUNCATE TABLE "orders", "products" RESTART IDENTITY CASCADE')
    }
  })
})
