import 'reflect-metadata'
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  OneToMany,
  Index,
} from 'typeorm'
import { OrderItem } from './OrderItem.js'
import type {
  OrderSource,
  OrderStatus,
  OrderStatusHistoryEntry,
  PaymentProvider,
  DeliveryAddress,
  OrderAttribution,
} from '@ximi4ka-shop/shared'

@Entity({ name: 'orders' })
@Index(['orderNumber'], { unique: true })
export class Order {
  @PrimaryGeneratedColumn('uuid')
  id!: string

  @Column({ type: 'varchar', length: 64, name: 'order_number' })
  orderNumber!: string

  // Секрет для ссылки на страницу заказа (трек СДЭК). Генерирует база —
  // см. миграцию AddOrderPublicToken; в админку и уведомления не уходит.
  @Column({
    type: 'varchar',
    length: 64,
    name: 'public_token',
    default: () => "replace(gen_random_uuid()::text, '-', '')",
  })
  publicToken!: string

  @Column({ type: 'varchar', length: 32, default: 'pending' })
  status!: OrderStatus

  @Column({ type: 'varchar', length: 255, name: 'customer_name' })
  customerName!: string

  @Column({ type: 'varchar', length: 64, name: 'customer_phone' })
  customerPhone!: string

  @Column({ type: 'varchar', length: 255, name: 'customer_email' })
  customerEmail!: string

  // Ник покупателя в виде «@username» (lib/telegramHandle.ts). Необязателен.
  @Column({ type: 'varchar', length: 33, name: 'customer_telegram', nullable: true })
  customerTelegram!: string | null

  // Покупатель из личного кабинета; null — гостевой заказ (спека кабинета §3).
  @Column({ type: 'uuid', name: 'customer_id', nullable: true })
  customerId!: string | null

  // true — заказ оформлен вживую вошедшим покупателем (checkout.ts). false —
  // customer_id проставлен позже подтяжкой по email (claimOrdersByEmail) или
  // угадан гостем по чужому подтверждённому email. Только такие заказы годятся
  // для lastDeliveryFor — иначе гость, подставивший email жертвы, подсунет ей
  // свой адрес доставки при следующем оформлении (миграция AddOrderPlacedSignedIn).
  @Column({ type: 'boolean', name: 'placed_signed_in', default: false })
  placedSignedIn!: boolean

  // id карточки заказа в рабочем чате: на неё бот отвечает сменами статуса.
  // bigint pg отдаёт строкой — приводим к числу, id сообщений Telegram
  // укладываются в Number.MAX_SAFE_INTEGER.
  @Column({
    type: 'bigint',
    name: 'telegram_message_id',
    nullable: true,
    transformer: {
      to: (value: number | null) => value,
      from: (value: string | null) => (value == null ? null : Number(value)),
    },
  })
  telegramMessageId!: number | null

  @Column({ type: 'jsonb', name: 'delivery_address' })
  deliveryAddress!: DeliveryAddress

  @Column({ type: 'varchar', length: 64, name: 'delivery_method' })
  deliveryMethod!: string

  @Column({ type: 'integer', name: 'subtotal_rub' })
  subtotalRub!: number

  // Оптовая скидка (наборы, проценты на реагенты, цены партий).
  @Column({ type: 'integer', name: 'discount_rub', default: 0 })
  discountRub!: number

  // Промокод (shared/types/promo): скидка с суммы товаров после оптовых, поэтому
  // total = subtotal − discount − promo_discount + shipping. Доставку и порог
  // бесплатной доставки промокод не трогает.
  @Column({ type: 'varchar', length: 64, name: 'promo_code', nullable: true })
  promoCode!: string | null

  @Column({ type: 'integer', name: 'promo_discount_rub', default: 0 })
  promoDiscountRub!: number

  // Текст открытки (добавка из GIFT_ADDONS); null — открытки в заказе нет.
  @Column({ type: 'text', name: 'gift_message', nullable: true })
  giftMessage!: string | null

  @Column({ type: 'integer', name: 'shipping_rub', default: 0 })
  shippingRub!: number

  // Надбавка за оплату через CloudPayments; уже входит в total_rub.
  @Column({ type: 'integer', name: 'payment_surcharge_rub', default: 0 })
  paymentSurchargeRub!: number

  @Column({ type: 'integer', name: 'total_rub' })
  totalRub!: number

  @Column({ type: 'varchar', length: 32, name: 'payment_provider' })
  paymentProvider!: PaymentProvider

  @Column({ type: 'varchar', length: 255, name: 'payment_intent_id', nullable: true })
  paymentIntentId!: string | null

  // Payment page URL returned by the provider (Init → PaymentURL). Stored so
  // idempotent checkout replays can return the same link.
  @Column({ type: 'varchar', length: 1024, name: 'payment_url', nullable: true })
  paymentUrl!: string | null

  // Client-supplied Idempotency-Key header value; unique among non-null rows,
  // lets a retried checkout POST return the already-created order.
  @Column({ type: 'varchar', length: 255, name: 'idempotency_key', nullable: true })
  idempotencyKey!: string | null

  // Откуда заказ: site — витрина, ycp — «Купить в 1 клик» в Яндексе.
  @Column({ type: 'varchar', length: 16, default: 'site' })
  source!: OrderSource

  // session_id сессии оформления YCP; уникален среди ненулевых (миграция AddYcpFields).
  @Column({ type: 'varchar', length: 64, name: 'external_session_id', nullable: true })
  externalSessionId!: string | null

  // order_id заказа в Яндексе из /checkout/placed; по нему приходит /order/cancel.
  @Column({ type: 'varchar', length: 64, name: 'external_order_id', nullable: true })
  externalOrderId!: string | null

  // Откуда пришёл покупатель (метки из URL и referrer; присылает витрина, это
  // подсказка для анализа рекламы). null — заказ без атрибуции.
  @Column({ type: 'jsonb', name: 'attribution', nullable: true })
  attribution!: OrderAttribution | null

  // Адрес и браузер при оформлении: берёт сервер, не клиент. IPv6 — до 45 знаков.
  @Column({ type: 'varchar', length: 45, name: 'client_ip', nullable: true })
  clientIp!: string | null

  @Column({ type: 'varchar', length: 500, name: 'client_user_agent', nullable: true })
  clientUserAgent!: string | null

  // Status transition timeline: webhook, reconcile job and manual admin
  // changes append entries here. Rendered in the admin order detail page.
  @Column({ type: 'jsonb', name: 'status_history', default: () => "'[]'::jsonb" })
  statusHistory!: OrderStatusHistoryEntry[]

  @OneToMany(() => OrderItem, (item) => item.order)
  items!: OrderItem[]

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date

  @Column({ type: 'timestamptz', name: 'paid_at', nullable: true })
  paidAt!: Date | null

  // Химикоины: сколько кэшбека обещано покупателю при оформлении (считается от товаров после
  // скидок, без доставки и надбавки), сколько из обещанного не удалось начислить (недобор),
  // когда заказ доставлен и почему доставка не состоялась. 0/NULL у старых заказов.
  @Column({ type: 'integer', name: 'cashback_promised_coins', default: 0 })
  cashbackPromisedCoins!: number

  @Column({ type: 'integer', name: 'cashback_shortfall_coins', default: 0 })
  cashbackShortfallCoins!: number

  @Column({ type: 'timestamptz', name: 'delivered_at', nullable: true })
  deliveredAt!: Date | null

  @Column({ type: 'varchar', length: 64, name: 'delivery_problem', nullable: true })
  deliveryProblem!: string | null

  @Column({ type: 'timestamptz', name: 'erp_synced_at', nullable: true })
  erpSyncedAt!: Date | null

  @DeleteDateColumn({ name: 'deleted_at', nullable: true })
  deletedAt!: Date | null
}
