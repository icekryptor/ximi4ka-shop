import type { MigrationInterface, QueryRunner } from 'typeorm'

// Новогодняя рулетка, версия 2: roulette_spins — один спин на браузер
// (visitor_token_hash) и на аккаунт (customer_id); приз живёт 7 дней
// (expires_at), его забирает заказ (claimed_order_id). order_items.gift_source —
// откуда строка-подарок ('threshold' — порог, 'roulette' — приз),
// site_settings.roulette_enabled — выключатель (по умолчанию выключена).
// Строки-подарки, созданные до рулетки, все пороговые: бэкфилл ставит им
// 'threshold'; платные строки остаются NULL. Версия 1 (order_spins) на прод не
// попадала, поэтому миграция переписана на месте; down заодно убирает её след.
//
// IF NOT EXISTS делает миграцию повторяемой (таблицу, индексы и колонки можно
// создать на проде заранее, см. deploy/README.md), но проверку владельца не
// обходит. Если order_items или site_settings принадлежат supabase_admin, ALTER
// от ximishop_user падает «must be owner», даже когда колонка уже есть; то же с
// roulette_spins и четырьмя её индексами (UQ_roulette_spins_customer,
// UQ_roulette_spins_claimed_order, IDX_roulette_spins_ip_created,
// IDX_roulette_spins_customer): создать их заранее нужно от ximishop_user
// (SET ROLE), иначе владелец таблицы окажется чужим. Внешним ключам нужны
// владелец или REFERENCES на orders, products и customers.
export class AddRoulette1790910000000 implements MigrationInterface {
  name = 'AddRoulette1790910000000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "roulette_spins" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "visitor_token_hash" varchar(64) NOT NULL,
        "customer_id" uuid,
        "ip_hash" varchar(64) NOT NULL,
        "tier" varchar(16) NOT NULL,
        "prize_product_id" uuid,
        "reel" jsonb NOT NULL,
        "win_index" smallint NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "expires_at" timestamptz NOT NULL,
        "claimed_order_id" uuid,
        "claimed_at" timestamptz,
        CONSTRAINT "PK_roulette_spins" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_roulette_spins_visitor" UNIQUE ("visitor_token_hash"),
        CONSTRAINT "CHK_roulette_spins_tier" CHECK ("tier" IN ('common', 'uncommon', 'rare', 'epic', 'legendary')),
        CONSTRAINT "FK_roulette_spins_customer" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE SET NULL,
        CONSTRAINT "FK_roulette_spins_prize_product" FOREIGN KEY ("prize_product_id") REFERENCES "products"("id") ON DELETE SET NULL,
        CONSTRAINT "FK_roulette_spins_claimed_order" FOREIGN KEY ("claimed_order_id") REFERENCES "orders"("id") ON DELETE SET NULL
      )
    `)
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_roulette_spins_customer" ON "roulette_spins" ("customer_id") WHERE "customer_id" IS NOT NULL`,
    )
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_roulette_spins_claimed_order" ON "roulette_spins" ("claimed_order_id") WHERE "claimed_order_id" IS NOT NULL`,
    )
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_roulette_spins_ip_created" ON "roulette_spins" ("ip_hash", "created_at")`,
    )
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_roulette_spins_customer" ON "roulette_spins" ("customer_id")`,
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
    await queryRunner.query(`DROP TABLE IF EXISTS "roulette_spins"`)
    // след версии 1 на локальных базах
    await queryRunner.query(`DROP TABLE IF EXISTS "order_spins"`)
  }
}
