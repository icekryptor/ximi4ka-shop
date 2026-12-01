import type { MigrationInterface, QueryRunner } from 'typeorm'

// Раздел админки «Дизайн-система»: запросы на изменение системы со статусом
// (новый / принят / отклонён / сделан). IF NOT EXISTS — таблицу можно создать
// на проде заранее, миграция тогда пройдёт вхолостую.
export class AddDesignRequests1790880000000 implements MigrationInterface {
  name = 'AddDesignRequests1790880000000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "design_requests" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "area" varchar(32) NOT NULL,
        "target" varchar(160),
        "title" varchar(160) NOT NULL,
        "body" text NOT NULL,
        "status" varchar(16) NOT NULL DEFAULT 'new',
        "resolution" text,
        "admin_user_id" uuid,
        "author_email" varchar(255) NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_design_requests" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_design_requests_status" CHECK ("status" IN ('new', 'accepted', 'rejected', 'done'))
      )`)
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_design_requests_status_created" ON "design_requests" ("status", "created_at" DESC)`,
    )
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "design_requests"`)
  }
}
