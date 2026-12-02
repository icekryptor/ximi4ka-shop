import 'reflect-metadata'
import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn } from 'typeorm'
import type { RouletteReelCard, RouletteTier } from '@ximi4ka-shop/shared/types/roulette'

// Новогодняя рулетка, версия 2: один спин на браузер (cookie roulette_vid, в базе
// только sha256) и на аккаунт. Приз живёт 7 дней (expiresAt), его забирает заказ
// (claimedOrderId). Колонки и ограничения — в миграции AddRoulette1790910000000.
@Entity({ name: 'roulette_spins' })
export class RouletteSpin {
  @PrimaryGeneratedColumn('uuid')
  id!: string

  @Column({ type: 'varchar', length: 64, name: 'visitor_token_hash' })
  visitorTokenHash!: string

  @Column({ type: 'uuid', name: 'customer_id', nullable: true })
  customerId!: string | null

  @Column({ type: 'varchar', length: 64, name: 'ip_hash' })
  ipHash!: string

  @Column({ type: 'varchar', length: 16 })
  tier!: RouletteTier

  @Column({ type: 'uuid', name: 'prize_product_id', nullable: true })
  prizeProductId!: string | null

  @Column({ type: 'jsonb' })
  reel!: RouletteReelCard[]

  @Column({ type: 'smallint', name: 'win_index' })
  winIndex!: number

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt!: Date

  @Column({ type: 'timestamptz', name: 'expires_at' })
  expiresAt!: Date

  @Column({ type: 'uuid', name: 'claimed_order_id', nullable: true })
  claimedOrderId!: string | null

  @Column({ type: 'timestamptz', name: 'claimed_at', nullable: true })
  claimedAt!: Date | null
}
