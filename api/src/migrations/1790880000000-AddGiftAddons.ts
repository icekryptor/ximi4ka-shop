import type { MigrationInterface, QueryRunner } from 'typeorm'

// Открытка и подарочная упаковка (новогодний каталог, PR 1): добавки к заказу —
// обычные товары с флагом products.is_addon (не показываются в каталоге, берутся
// только в корзине), а текст открытки лежит в orders.gift_message.
//
// IF NOT EXISTS / IF EXISTS делают миграцию повторяемой (колонки можно добавить
// заранее от superuser, см. deploy/README.md), но проверку владельца не обходят:
// Postgres проверяет владельца таблицы раньше, чем смотрит на IF NOT EXISTS.
// Если products или orders принадлежат supabase_admin, ALTER от ximishop_user
// падает «must be owner», даже когда колонка уже есть. Поэтому владельца нужно
// вернуть заранее; тогда накат при деплое — безопасный no-op, который лишь
// отметит миграцию в таблице migrations.
export class AddGiftAddons1790880000000 implements MigrationInterface {
  name = 'AddGiftAddons1790880000000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "is_addon" boolean NOT NULL DEFAULT false`,
    )
    await queryRunner.query(`ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "gift_message" text`)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "orders" DROP COLUMN IF EXISTS "gift_message"`)
    await queryRunner.query(`ALTER TABLE "products" DROP COLUMN IF EXISTS "is_addon"`)
  }
}
