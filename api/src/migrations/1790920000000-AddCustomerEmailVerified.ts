import type { MigrationInterface, QueryRunner } from 'typeorm'

// Кабинет из чекаута (галочка «Создать личный кабинет»): аккаунт заводится по почте
// из заказа без кода, поэтому почта у него не подтверждена. Все прежние аккаунты
// получили почту только через код — у них true.
//
// Колонки нет в сущности Customer: deploy.sh сначала переключает контейнеры и только
// потом гоняет миграции, и обычные запросы к customers не должны падать в эти секунды.
// Читается и пишется она сырым SQL (lib/account/emailVerification.ts), с откатом на
// прежнее поведение, пока колонки нет.
export class AddCustomerEmailVerified1790920000000 implements MigrationInterface {
  name = 'AddCustomerEmailVerified1790920000000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "email_verified" boolean NOT NULL DEFAULT true`,
    )
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "customers" DROP COLUMN IF EXISTS "email_verified"`)
  }
}
