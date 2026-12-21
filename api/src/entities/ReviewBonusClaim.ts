import 'reflect-metadata'
import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn } from 'typeorm'
import type { ReviewBonusStatus } from '@ximi4ka-shop/shared/types/coins'

// Заявка на бонус за отзыв в Яндексе: одна строка на аккаунт и площадку. Повторная
// подача после отклонения обновляет ту же строку. Колонки и ограничения — в миграции
// AddReviewBonusClaims1790950000000.
@Entity({ name: 'review_bonus_claims' })
export class ReviewBonusClaim {
  @PrimaryGeneratedColumn('uuid')
  id!: string

  @Column({ type: 'uuid', name: 'customer_id' })
  customerId!: string

  @Column({ type: 'varchar', length: 16, default: 'yandex' })
  platform!: 'yandex'

  // Что прислал покупатель: имя в Яндексе или ссылка на отзыв.
  @Column({ type: 'text' })
  proof!: string

  @Column({ type: 'varchar', length: 16, default: 'pending' })
  status!: ReviewBonusStatus

  // Причина отказа; её видит покупатель.
  @Column({ type: 'text', name: 'reject_reason', nullable: true })
  rejectReason!: string | null

  // Админ, принявший решение.
  @Column({ type: 'uuid', name: 'reviewed_by', nullable: true })
  reviewedBy!: string | null

  @Column({ type: 'timestamptz', name: 'reviewed_at', nullable: true })
  reviewedAt!: Date | null

  // Запись журнала химикоинов с начислением.
  @Column({ type: 'uuid', name: 'coin_transaction_id', nullable: true })
  coinTransactionId!: string | null

  // Первая подача.
  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt!: Date

  // Последняя подача или решение.
  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt!: Date
}
