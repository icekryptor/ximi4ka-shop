import type { MigrationInterface, QueryRunner } from 'typeorm'

// Фото без фона: витрина ставит такое фото в карточку «как набор» — без белой
// рамки, коробка выступает над карточкой. api определяет прозрачность по файлу
// при сохранении товара; null — не проверено (уже загруженные фото пересчитывает
// npm run apply:image-transparency).
//
// IF NOT EXISTS — потому что deploy.sh сначала переключает контейнеры и только
// потом гоняет миграции: колонку заранее добавляет владелец тем же SQL
// (deploy/README.md, «Фото без фона в карточках»), а миграция при деплое
// проходит как no-op.
export class AddProductImageTransparency1790920000000 implements MigrationInterface {
  name = 'AddProductImageTransparency1790920000000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "product_images" ADD COLUMN IF NOT EXISTS "transparent" boolean`,
    )
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "product_images" DROP COLUMN IF EXISTS "transparent"`)
  }
}
