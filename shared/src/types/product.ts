import type { ShippingBox } from './shipping.js'

export type StockStatus = 'in_stock' | 'out_of_stock' | 'preorder'

export interface ProductImage {
  id: string
  productId: string
  url: string
  alt: string
  sortOrder: number
  /**
   * Фото без фона (заметная доля прозрачных пикселей) — api определяет по файлу
   * при сохранении товара. null — ещё не проверено (старое фото до пересчёта
   * или файл не из /uploads). Карточка каталога ставит такое фото «как набор».
   */
  transparent?: boolean | null
}

export interface Product {
  id: string
  slug: string
  sku: string | null
  /** Короткое название: карточки каталога, корзина, заказы («Химичка 3.0»). */
  name: string
  /**
   * Полный заголовок страницы товара с ключом («Набор химика для опытов
   * Химичка 3.0»): H1, AMP, Турбо, JSON-LD, YML. Пусто — берётся `name`.
   * Необязателен в типе, чтобы фикстуры витрины не обязаны были его знать.
   */
  h1?: string | null
  shortDescription: string | null
  longDescriptionBlocks: unknown[]
  priceRub: number
  compareAtPriceRub: number | null
  stockStatus: StockStatus
  isPublished: boolean
  sortOrder: number
  metaTitle: string | null
  metaDescription: string | null
  ogImage: string | null
  canonicalUrl: string | null
  noindex: boolean
  translations: Record<string, unknown>
  // Данные для доставки. Необязательны в типе, чтобы фикстуры витрины не
  // обязаны были их знать; API отдаёт их всегда.
  weightG?: number | null
  shipBoxes?: ShippingBox[]
  looseUnits?: number
  minBox?: ShippingBox | null
  /** Кнопка «Купить в 1 клик» в Яндексе (YCP). API отдаёт всегда. */
  ycpEnabled?: boolean
  /** Добавка к заказу (открытка, упаковка): вне каталога, только в корзине. */
  isAddon?: boolean
  /**
   * Вес и габариты одной штуки в упаковке; только в списке с include=shipping (фид)
   * и только у товаров с реальным weightG.
   */
  shippingUnit?: ProductShippingUnit
  images: ProductImage[]
  /** Слаги категорий. Есть в ответе карточки товара (`/api/public/products/:slug`). */
  categorySlugs?: string[]
  createdAt: string
  updatedAt: string
}

/** Вес и габариты одной штуки в упаковке (packCart на одну штуку). */
export interface ProductShippingUnit {
  weightG: number
  lengthCm: number
  widthCm: number
  heightCm: number
}
