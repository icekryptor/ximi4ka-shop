import type { MigrationInterface, QueryRunner } from 'typeorm'

// Новогодняя рулетка (PR 2): order_spins — один спин на заказ (PK = order_id),
// order_items.gift_source — откуда строка-подарок ('threshold' — порог 2900 ₽,
// 'roulette' — приз), site_settings.roulette_enabled — выключатель (по умолчанию
// выключена). Строки-подарки, созданные до рулетки, все пороговые: бэкфилл
// ставит им 'threshold'; платные строки остаются NULL.
//
// IF NOT EXISTS делает миграцию повторяемой (таблицу и колонки можно создать на
// проде заранее от superuser, см. deploy/README.md), но проверку владельца не
// обходит: если order_items или site_settings принадлежат supabase_admin, ALTER от
// ximishop_user падает «must be owner», даже когда колонка уже есть.
export class AddRoulette1790910000000 implements MigrationInterface {
  name = 'AddRoulette1790910000000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "order_spins" (
        "order_id" uuid NOT NULL,
        "status" varchar(16) NOT NULL DEFAULT 'pending',
        "tier" varchar(16),
        "prize_product_id" uuid,
        "reel" jsonb,
        "win_index" smallint,
        "spun_by" varchar(16),
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "spun_at" timestamptz,
        CONSTRAINT "PK_order_spins" PRIMARY KEY ("order_id"),
        CONSTRAINT "CHK_order_spins_status" CHECK ("status" IN ('pending', 'spun', 'skipped')),
        CONSTRAINT "CHK_order_spins_spun_by" CHECK ("spun_by" IS NULL OR "spun_by" IN ('customer', 'auto')),
        CONSTRAINT "FK_order_spins_order" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_order_spins_prize_product" FOREIGN KEY ("prize_product_id") REFERENCES "products"("id") ON DELETE SET NULL
      )
    `)
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_order_spins_status_created" ON "order_spins" ("status", "created_at")`,
    )
    await queryRunner.query(
      `ALTER TABLE "order_items" ADD COLUMN IF NOT EXISTS "gift_source" varchar(16)`,
    )
    await queryRunner.query(
      `UPDATE "order_items" SET "gift_source" = 'threshold' WHERE "is_gift" = true AND "gift_source" IS NULL`,
    )
    await queryRunner.query(
      `ALTER TABLE "site_settings" ADD COLUMN IF NOT EXISTS "roulette_enabled" boolean NOT NULL DEFAULT false`,
    )
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "site_settings" DROP COLUMN IF EXISTS "roulette_enabled"`)
    await queryRunner.query(`ALTER TABLE "order_items" DROP COLUMN IF EXISTS "gift_source"`)
    await queryRunner.query(`DROP TABLE IF EXISTS "order_spins"`)
  }
}
