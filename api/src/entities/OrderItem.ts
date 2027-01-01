import 'reflect-metadata'
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  type Relation,
} from 'typeorm'
import type { GiftSource, RouletteTier } from '@ximi4ka-shop/shared/types/roulette'
import { Order } from './Order.js'

@Entity({ name: 'order_items' })
export class OrderItem {
  @PrimaryGeneratedColumn('uuid')
  id!: string

  @Column({ type: 'uuid', name: 'order_id' })
  orderId!: string

  // `Relation<...>` avoids an eager `design:type` reference to Order — a TDZ
  // crash on the circular Order ↔ OrderItem import in compiled ESM output.
  @ManyToOne(() => Order, (o) => o.items, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'order_id' })
  order!: Relation<Order>

  @Column({ type: 'uuid', name: 'product_id' })
  productId!: string

  @Column({ type: 'jsonb', name: 'product_snapshot' })
  productSnapshot!: {
    name: string
    sku: string | null
    priceRub: number
    isAddon?: true
    rouletteTier?: RouletteTier
    // Нефизический приз рулетки (доступ к платформе): не едет в посылке и в СДЭК.
    digital?: true
    // Товар поступит на склад в эту дату (ГГГГ-ММ-ДД): отправка после неё — видит менеджер.
    restockOn?: string
    // Предзаказ: дата отправки, обещанная покупателю.
    preorderShipOn?: string
  }

  @Column({ type: 'integer' })
  quantity!: number

  @Column({ type: 'integer', name: 'unit_price_rub' })
  unitPriceRub!: number

  // Сумма строки с оптовой скидкой, ₽. NULL у заказов до оптовых партий:
  // тогда сумма — unitPriceRub × quantity.
  @Column({ type: 'integer', name: 'line_total_rub', nullable: true })
  lineTotalRub!: number | null

  // Подарок к заказу: строка за 0 ₽, в чек оплаты не попадает.
  @Column({ type: 'boolean', name: 'is_gift', default: false })
  isGift!: boolean

  // Откуда подарок: порог заказа или рулетка. NULL у платных строк.
  @Column({ type: 'varchar', length: 16, name: 'gift_source', nullable: true })
  giftSource!: GiftSource | null
}
