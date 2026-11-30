import type { MigrationInterface, QueryRunner } from 'typeorm'

// Открытка и подарочная упаковка (новогодний каталог, PR 1): добавки к заказу —
// обычные товары с флагом products.is_addon (не показываются в каталоге, берутся
// только в корзине), а текст открытки лежит в orders.gift_message.
//
// IF NOT EXISTS / IF EXISTS — не украшение: на проде таблицы могут принадлежать
// supabase_admin, и тогда ALTER от ximishop_user падает «must be owner». Колонки
// можно добавить заранее от владельца (см. deploy/README.md), а накат миграции
// при деплое станет безопасным no-op, который лишь отметит её в таблице migrations.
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
