import 'reflect-metadata'
import type { ShippingBox } from '@ximi4ka-shop/shared'
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  DeleteDateColumn,
  OneToMany,
  ManyToMany,
} from 'typeorm'
import { ProductImage } from './ProductImage.js'
import { ProductCategory } from './ProductCategory.js'
import type { StockStatus } from '@ximi4ka-shop/shared'

@Entity({ name: 'products' })
export class Product {
  @PrimaryGeneratedColumn('uuid')
  id!: string

  @Column({ type: 'varchar', length: 255, unique: true })
  slug!: string

  @Column({ type: 'varchar', length: 64, nullable: true })
  sku!: string | null

  @Column({ type: 'varchar', length: 500 })
  name!: string

  @Column({ type: 'text', name: 'short_description', nullable: true })
  shortDescription!: string | null

  @Column({ type: 'jsonb', name: 'long_description_blocks', default: () => "'[]'::jsonb" })
  longDescriptionBlocks!: unknown[]

  @Column({ type: 'integer', name: 'price_rub' })
  priceRub!: number

  @Column({ type: 'integer', name: 'compare_at_price_rub', nullable: true })
  compareAtPriceRub!: number | null

  @Column({
    type: 'varchar',
    length: 32,
    name: 'stock_status',
    default: 'in_stock',
  })
  stockStatus!: StockStatus

  @Column({ type: 'boolean', name: 'is_published', default: false })
  isPublished!: boolean

  @Column({ type: 'integer', name: 'sort_order', default: 0 })
  sortOrder!: number

  // Полный заголовок страницы товара с ключом; пусто — витрина берёт name.
  // Короткий name — для карточек каталога, корзины и заказов.
  @Column({ type: 'varchar', length: 255, nullable: true })
  h1!: string | null

  @Column({ type: 'varchar', length: 255, name: 'meta_title', nullable: true })
  metaTitle!: string | null

  @Column({ type: 'text', name: 'meta_description', nullable: true })
  metaDescription!: string | null

  @Column({ type: 'varchar', length: 500, name: 'og_image', nullable: true })
  ogImage!: string | null

  @Column({ type: 'varchar', length: 500, name: 'canonical_url', nullable: true })
  canonicalUrl!: string | null

  @Column({ type: 'boolean', default: false })
  noindex!: boolean

  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" })
  translations!: Record<string, unknown>

  // Доставка СДЭК — см. api/src/lib/shipping/pack.ts.
  @Column({ type: 'integer', name: 'weight_g', nullable: true })
  weightG!: number | null

  @Column({ type: 'jsonb', name: 'ship_boxes', default: () => "'[]'::jsonb" })
  shipBoxes!: ShippingBox[]

  @Column({ type: 'integer', name: 'loose_units', default: 1 })
  looseUnits!: number

  @Column({ type: 'varchar', length: 16, name: 'min_box', nullable: true })
  minBox!: ShippingBox | null

  // Кнопка «Купить в 1 клик» в Яндексе (YCP): товар отдаётся в
  // /api/v1/checkout/basket/check и в фиде получает is_checkout_enabled=true.
  @Column({ type: 'boolean', name: 'ycp_enabled', default: false })
  ycpEnabled!: boolean

  // Добавка к заказу (открытка, подарочная упаковка): не показывается в каталоге,
  // берётся только в корзине и не входит в порог подарка, доставки и скидки.
  @Column({ type: 'boolean', name: 'is_addon', default: false })
  isAddon!: boolean

  @OneToMany(() => ProductImage, (img) => img.product)
  images!: ProductImage[]

  @ManyToMany(() => ProductCategory, (cat) => cat.products)
  categories!: ProductCategory[]

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt!: Date

  @DeleteDateColumn({ name: 'deleted_at', nullable: true })
  deletedAt!: Date | null
}
