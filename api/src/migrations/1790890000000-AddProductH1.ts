import type { MigrationInterface, QueryRunner } from 'typeorm'

// Полный заголовок страницы товара (H1 с ключом: «Набор химика для опытов
// Химичка 3.0») отдельно от короткого name, который идёт в карточки каталога,
// корзину и заказы («Химичка 3.0»). Пусто — витрина берёт name.
//
// IF NOT EXISTS — потому что deploy.sh сначала переключает контейнеры и только
// потом гоняет миграции: колонку заранее добавляет владелец тем же SQL
// (deploy/README.md, «Товар: полный заголовок H1»), а миграция при деплое
// проходит как no-op.
export class AddProductH11790890000000 implements MigrationInterface {
  name = 'AddProductH11790890000000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "h1" character varying(255)`,
    )
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "products" DROP COLUMN IF EXISTS "h1"`)
  }
}
