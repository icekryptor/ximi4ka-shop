import 'reflect-metadata'
import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm'
import type { DesignRequestArea, DesignRequestStatus } from '@ximi4ka-shop/shared'

// Запрос на изменение дизайн-системы из раздела админки «Дизайн-система».
@Entity({ name: 'design_requests' })
export class DesignRequest {
  @PrimaryGeneratedColumn('uuid')
  id!: string

  @Column({ type: 'varchar', length: 32 })
  area!: DesignRequestArea

  // Что именно менять: класс, токен или компонент.
  @Column({ type: 'varchar', length: 160, nullable: true })
  target!: string | null

  @Column({ type: 'varchar', length: 160 })
  title!: string

  @Column({ type: 'text' })
  body!: string

  @Column({ type: 'varchar', length: 16, default: 'new' })
  status!: DesignRequestStatus

  @Column({ type: 'text', nullable: true })
  resolution!: string | null

  // Без внешнего ключа, как coin_transactions.admin_user_id: запрос живёт и
  // после удаления учётной записи, поэтому рядом снимок адреса.
  @Column({ type: 'uuid', name: 'admin_user_id', nullable: true })
  adminUserId!: string | null

  @Column({ type: 'varchar', length: 255, name: 'author_email' })
  authorEmail!: string

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt!: Date

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt!: Date
}
