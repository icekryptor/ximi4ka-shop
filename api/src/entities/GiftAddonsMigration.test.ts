import 'reflect-metadata'
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { AppDataSource } from '../config/dataSource.js'
import { AddGiftAddons1790880000000 } from '../migrations/1790880000000-AddGiftAddons.js'

// Миграция колонок products.is_addon и orders.gift_message проверяется на
// тестовой базе (globalSetup уже накатил её). Тест лежит не в src/migrations:
// оттуда TypeORM подхватывает все *.ts как миграции.
interface ColumnInfo {
  data_type: string
  is_nullable: string
  column_default: string | null
}

const IS_ADDON: ColumnInfo = { data_type: 'boolean', is_nullable: 'NO', column_default: 'false' }
const GIFT_MESSAGE: ColumnInfo = { data_type: 'text', is_nullable: 'YES', column_default: null }

async function column(table: string, name: string): Promise<ColumnInfo | undefined> {
  const rows: ColumnInfo[] = await AppDataSource.query(
    `SELECT data_type, is_nullable, column_default FROM information_schema.columns
     WHERE table_schema = current_schema() AND table_name = $1 AND column_name = $2`,
    [table, name],
  )
  return rows[0]
}

describe('миграция AddGiftAddons', () => {
  beforeAll(async () => {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize()
  })
  afterAll(async () => {
    if (AppDataSource.isInitialized) await AppDataSource.destroy()
  })

  it('down снимает обе колонки, up возвращает их без потери строк', async () => {
    const migration = new AddGiftAddons1790880000000()
    const qr = AppDataSource.createQueryRunner()
    try {
      await AppDataSource.query('TRUNCATE TABLE "products" RESTART IDENTITY CASCADE')
      await AppDataSource.query(
        `INSERT INTO "products" ("slug", "name", "price_rub") VALUES ('old', 'Старый', 100)`,
      )

      expect(await column('products', 'is_addon')).toEqual(IS_ADDON)
      expect(await column('orders', 'gift_message')).toEqual(GIFT_MESSAGE)

      await migration.down(qr)
      expect(await column('products', 'is_addon')).toBeUndefined()
      expect(await column('orders', 'gift_message')).toBeUndefined()

      await migration.up(qr)
      expect(await column('products', 'is_addon')).toEqual(IS_ADDON)
      expect(await column('orders', 'gift_message')).toEqual(GIFT_MESSAGE)

      const [row] = await AppDataSource.query(
        `SELECT slug, is_addon FROM "products" WHERE slug = 'old'`,
      )
      expect(row).toEqual({ slug: 'old', is_addon: false })
    } finally {
      await migration.up(qr)
      await qr.release()
      await AppDataSource.query('TRUNCATE TABLE "products" RESTART IDENTITY CASCADE')
    }
  })

  it('up идемпотентна: повторный накат (или ручной ALTER до деплоя) не падает', async () => {
    const migration = new AddGiftAddons1790880000000()
    const qr = AppDataSource.createQueryRunner()
    try {
      await migration.up(qr)
      await migration.up(qr)
      expect(await column('products', 'is_addon')).toEqual(IS_ADDON)
      expect(await column('orders', 'gift_message')).toEqual(GIFT_MESSAGE)
    } finally {
      await qr.release()
    }
  })
})
