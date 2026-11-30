import 'reflect-metadata'
import { Column, CreateDateColumn, Entity, Index, PrimaryColumn } from 'typeorm'
import type {
  RouletteReelCard,
  RouletteTier,
  SpinStatus,
  SpunBy,
} from '@ximi4ka-shop/shared/types/roulette'

// Новогодняя рулетка: один спин на заказ (PK = order_id, ON DELETE CASCADE).
// pending — спин выдан и ждёт; spun — приз выпал (строка-подарок в заказе);
// skipped — спина не будет (заказ отменён, пул пуст). Возраст pending считается в SQL.
@Entity({ name: 'order_spins' })
@Index('IDX_order_spins_status_created', ['status', 'createdAt'])
export class OrderSpin {
  @PrimaryColumn({ type: 'uuid', name: 'order_id' })
  orderId!: string

  @Column({ type: 'varchar', length: 16, default: 'pending' })
  status!: SpinStatus

  @Column({ type: 'varchar', length: 16, nullable: true })
  tier!: RouletteTier | null

  @Column({ type: 'uuid', name: 'prize_product_id', nullable: true })
  prizeProductId!: string | null

  @Column({ type: 'jsonb', nullable: true })
  reel!: RouletteReelCard[] | null

  @Column({ type: 'smallint', name: 'win_index', nullable: true })
  winIndex!: number | null

  @Column({ type: 'varchar', length: 16, name: 'spun_by', nullable: true })
  spunBy!: SpunBy | null

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt!: Date

  @Column({ type: 'timestamptz', name: 'spun_at', nullable: true })
  spunAt!: Date | null
}
