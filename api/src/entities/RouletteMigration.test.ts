import 'reflect-metadata'
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest'
import { AppDataSource } from '../config/dataSource.js'
import { AddRoulette1790910000000 } from '../migrations/1790910000000-AddRoulette.js'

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
  expect(await exists('roulette_spins')).toBe(present)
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
    const migration = new AddRoulette1790910000000()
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

  it('нет order_spins после up; down убирает и roulette_spins, и order_spins', async () => {
    const migration = new AddRoulette1790910000000()
    const qr = AppDataSource.createQueryRunner()
    try {
      expect(await exists('order_spins')).toBe(false)
      // след версии 1 на локальной базе: down обязан убрать и его
      await qr.query(`CREATE TABLE IF NOT EXISTS "order_spins" ("order_id" uuid PRIMARY KEY)`)
      await migration.down(qr)
      expect(await exists('roulette_spins')).toBe(false)
      expect(await exists('order_spins')).toBe(false)
      await migration.up(qr)
      expect(await exists('roulette_spins')).toBe(true)
      expect(await exists('order_spins')).toBe(false)
    } finally {
      await qr.release()
    }
  })

  describe('ограничения roulette_spins', () => {
    const REEL = JSON.stringify([{ slug: 'a', name: 'A', tier: 'common' }])
    let n = 0

    async function insertSpin(
      over: {
        visitor?: string
        customerId?: string | null
        tier?: string
        productId?: string | null
        orderId?: string | null
      } = {},
    ): Promise<string> {
      n += 1
      const [{ id }] = await AppDataSource.query(
        `INSERT INTO "roulette_spins"
           ("visitor_token_hash", "customer_id", "ip_hash", "tier", "prize_product_id", "reel", "win_index", "expires_at", "claimed_order_id")
         VALUES ($1, $2, 'ip', $3, $4, $5::jsonb, 44, now() + interval '7 days', $6) RETURNING id`,
        [
          over.visitor ?? `v${n}`,
          over.customerId ?? null,
          over.tier ?? 'common',
          over.productId ?? null,
          REEL,
          over.orderId ?? null,
        ],
      )
      return id
    }

    async function insertCustomer(email: string): Promise<string> {
      const [{ id }] = await AppDataSource.query(
        `INSERT INTO "customers" ("email") VALUES ($1) RETURNING id`,
        [email],
      )
      return id
    }

    beforeEach(async () => {
      await AppDataSource.query(
        'TRUNCATE TABLE "roulette_spins", "orders", "customers", "products" RESTART IDENTITY CASCADE',
      )
    })
    afterAll(async () => {
      await AppDataSource.query(
        'TRUNCATE TABLE "roulette_spins", "orders", "customers", "products" RESTART IDENTITY CASCADE',
      )
    })

    it('visitor_token_hash уникален', async () => {
      await insertSpin({ visitor: 'same' })
      await expect(insertSpin({ visitor: 'same' })).rejects.toThrow()
    })

    it('один спин на аккаунт: второй с тем же customer_id — ошибка, два NULL — можно', async () => {
      const c = await insertCustomer('a@b.c')
      await insertSpin({ customerId: c })
      await expect(insertSpin({ customerId: c })).rejects.toThrow()
      await insertSpin()
      await insertSpin()
      const [{ count }] = await AppDataSource.query(
        `SELECT count(*)::int AS count FROM "roulette_spins" WHERE "customer_id" IS NULL`,
      )
      expect(count).toBe(2)
    })

    it('один заказ — один спин: второй с тем же claimed_order_id — ошибка', async () => {
      const orderId = await insertOrder('T-3')
      await insertSpin({ orderId })
      await expect(insertSpin({ orderId })).rejects.toThrow()
      await insertSpin()
      await insertSpin()
    })

    it('CHECK tier: bogus — ошибка, пять редкостей проходят', async () => {
      await expect(insertSpin({ tier: 'bogus' })).rejects.toThrow()
      for (const tier of ['common', 'uncommon', 'rare', 'epic', 'legendary']) {
        await insertSpin({ tier })
      }
    })

    it('удаление товара обнуляет prize_product_id, удаление покупателя — customer_id', async () => {
      const [{ id: productId }] = await AppDataSource.query(
        `INSERT INTO "products" ("slug", "name", "price_rub") VALUES ('p-fk', 'P', 100) RETURNING id`,
      )
      const c = await insertCustomer('fk@b.c')
      const id = await insertSpin({ productId, customerId: c })
      await AppDataSource.query(`DELETE FROM "products" WHERE id = $1`, [productId])
      await AppDataSource.query(`DELETE FROM "customers" WHERE id = $1`, [c])
      const [row] = await AppDataSource.query(
        `SELECT prize_product_id, customer_id FROM "roulette_spins" WHERE id = $1`,
        [id],
      )
      expect(row).toEqual({ prize_product_id: null, customer_id: null })
    })

    it('удаление заказа обнуляет claimed_order_id', async () => {
      const orderId = await insertOrder('T-4')
      const id = await insertSpin({ orderId })
      await AppDataSource.query(`DELETE FROM "orders" WHERE id = $1`, [orderId])
      const [row] = await AppDataSource.query(
        `SELECT claimed_order_id FROM "roulette_spins" WHERE id = $1`,
        [id],
      )
      expect(row).toEqual({ claimed_order_id: null })
    })

    it('индексы по (ip_hash, created_at) и (customer_id) есть', async () => {
      const rows = await AppDataSource.query(
        `SELECT indexname FROM pg_indexes WHERE tablename = 'roulette_spins' ORDER BY indexname`,
      )
      const names = rows.map((r: { indexname: string }) => r.indexname)
      expect(names).toEqual(
        expect.arrayContaining(['IDX_roulette_spins_ip_created', 'IDX_roulette_spins_customer']),
      )
    })
  })

  it('бэкфилл: подарок без gift_source после up получает threshold, платная строка остаётся NULL', async () => {
    const migration = new AddRoulette1790910000000()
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
