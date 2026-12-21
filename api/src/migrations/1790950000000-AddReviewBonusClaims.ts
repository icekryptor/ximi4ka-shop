import type { MigrationInterface, QueryRunner } from 'typeorm'

// Бонус за отзыв в Яндексе: review_bonus_claims — одна заявка на аккаунт и площадку
// (UQ по (customer_id, platform)); платформа пока только 'yandex'. Внешний ключ на
// customers без каскада: аккаунт с заявкой нельзя удалить молча, mergeCustomers
// переносит заявку явно. reviewed_by без внешнего ключа (админ мог быть удалён, решение
// остаётся). site_settings.review_bonus_enabled — выключатель (по умолчанию выключен),
// review_bonus_yandex_url — ссылка на форму отзыва.
//
// IF NOT EXISTS делает миграцию повторяемой (таблицу, индекс и колонки можно создать на
// проде заранее, см. deploy/README.md), но проверку владельца не обходит: если
// site_settings принадлежит supabase_admin, ALTER от ximishop_user падает «must be owner»,
// даже когда колонка уже есть. Таблицу и индекс IDX_review_bonus_claims_status_updated
// создавать заранее нужно от ximishop_user (SET ROLE). Внешним ключам нужны владелец или
// REFERENCES на customers и coin_transactions.
export class AddReviewBonusClaims1790950000000 implements MigrationInterface {
  name = 'AddReviewBonusClaims1790950000000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "review_bonus_claims" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "customer_id" uuid NOT NULL,
        "platform" varchar(16) NOT NULL DEFAULT 'yandex',
        "proof" text NOT NULL,
        "status" varchar(16) NOT NULL DEFAULT 'pending',
        "reject_reason" text,
        "reviewed_by" uuid,
        "reviewed_at" timestamptz,
        "coin_transaction_id" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_review_bonus_claims" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_review_bonus_claims_customer_platform" UNIQUE ("customer_id", "platform"),
        CONSTRAINT "CHK_review_bonus_claims_status" CHECK ("status" IN ('pending', 'approved', 'rejected')),
        CONSTRAINT "CHK_review_bonus_claims_platform" CHECK ("platform" = 'yandex'),
        CONSTRAINT "FK_review_bonus_claims_customer" FOREIGN KEY ("customer_id") REFERENCES "customers"("id"),
        CONSTRAINT "FK_review_bonus_claims_coin_transaction" FOREIGN KEY ("coin_transaction_id") REFERENCES "coin_transactions"("id")
      )
    `)
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_review_bonus_claims_status_updated" ON "review_bonus_claims" ("status", "updated_at")`,
    )
    await queryRunner.query(
      `ALTER TABLE "site_settings" ADD COLUMN IF NOT EXISTS "review_bonus_enabled" boolean NOT NULL DEFAULT false`,
    )
    await queryRunner.query(
      `ALTER TABLE "site_settings" ADD COLUMN IF NOT EXISTS "review_bonus_yandex_url" varchar(500) NOT NULL DEFAULT 'https://reviews.yandex.ru/shop/ximi4ka.ru'`,
    )
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "site_settings" DROP COLUMN IF EXISTS "review_bonus_yandex_url"`,
    )
    await queryRunner.query(
      `ALTER TABLE "site_settings" DROP COLUMN IF EXISTS "review_bonus_enabled"`,
    )
    await queryRunner.query(`DROP TABLE IF EXISTS "review_bonus_claims"`)
  }
}
