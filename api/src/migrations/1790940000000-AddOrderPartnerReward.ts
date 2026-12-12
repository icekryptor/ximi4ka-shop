import type { MigrationInterface, QueryRunner } from 'typeorm'

// Вознаграждение партнёру за заказ по партнёрскому промокоду (shared/types/promo,
// вид per_unit — MARKOV). Сумма фиксируется при оформлении: ставки кода могут
// поменяться, а начисленное по старым заказам — нет. Сводка — admin «Партнёры».
//
// Колонки нет в сущности Order: deploy.sh сначала переключает контейнеры и только
// потом гоняет миграции, и обычные запросы к orders не должны падать в эти секунды.
// Пишется и читается она сырым SQL (lib/partners/reward.ts) с откатом, пока колонки нет.
export class AddOrderPartnerReward1790940000000 implements MigrationInterface {
  name = 'AddOrderPartnerReward1790940000000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "partner_reward_rub" integer NOT NULL DEFAULT 0`,
    )
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "orders" DROP COLUMN IF EXISTS "partner_reward_rub"`)
  }
}
