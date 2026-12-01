import { z } from 'zod'
import { TranslationsSchema } from './i18n.js'

export const ShippingBoxSchema = z.enum(['small', 'medium', 'elektro', 'large'])

// Галерея товара. Приходит целиком: непустой массив заменяет прежние фото,
// пустой — очищает, отсутствие поля — не трогает. Порядок = порядок в массиве.
export const ProductImageInputSchema = z.object({
  url: z.string().trim().min(1).max(500),
  alt: z.string().max(255).default(''),
})

// Базовые поля без значений по умолчанию. В zod 4 `.default()` срабатывает
// и после `.partial()`, поэтому схема PATCH строится отсюда: иначе PATCH одного
// поля (быстрая правка в таблице админки) сбрасывал описание, переводы,
// наличие, порядок и noindex к значениям по умолчанию.
const ProductBaseSchema = z.object({
  slug: z
    .string()
    .min(1)
    .max(255)
    .regex(/^[a-z0-9-]+$/, 'slug must be lowercase kebab-case'),
  sku: z.string().max(64).nullable().optional(),
  name: z.string().min(1).max(500),
  // Полный заголовок H1 страницы товара; null — витрина берёт name.
  h1: z.string().max(255).nullable().optional(),
  shortDescription: z.string().max(2000).nullable().optional(),
  longDescriptionBlocks: z.array(z.unknown()),
  priceRub: z.number().int().nonnegative(),
  compareAtPriceRub: z.number().int().nonnegative().nullable().optional(),
  stockStatus: z.enum(['in_stock', 'out_of_stock', 'preorder']),
  sortOrder: z.number().int(),
  metaTitle: z.string().max(255).nullable().optional(),
  metaDescription: z.string().max(2000).nullable().optional(),
  ogImage: z.string().max(500).nullable().optional(),
  canonicalUrl: z.string().max(500).nullable().optional(),
  noindex: z.boolean(),
  // Кнопка «Купить в 1 клик» в Яндексе (YCP). Без поля — колонка не трогается
  // (при создании — default false из базы).
  ycpEnabled: z.boolean().optional(),
  images: z.array(ProductImageInputSchema).max(50).optional(),
  // Категории товара (таблица product_category_links) — как images: массив
  // заменяет связи целиком, пустой снимает все, отсутствие поля — не трогает.
  // Неизвестный id — 400 unknown_category.
  categoryIds: z.array(z.uuid()).max(200).optional(),
  translations: TranslationsSchema,
  // Доставка СДЭК — см. api/src/lib/shipping/pack.ts.
  weightG: z.number().int().positive().max(50_000).nullable().optional(),
  shipBoxes: z.array(ShippingBoxSchema).max(10).optional(),
  looseUnits: z.number().int().min(1).max(500).optional(),
  minBox: ShippingBoxSchema.nullable().optional(),
})

export const CreateProductSchema = ProductBaseSchema.extend({
  longDescriptionBlocks: ProductBaseSchema.shape.longDescriptionBlocks.default([]),
  stockStatus: ProductBaseSchema.shape.stockStatus.default('in_stock'),
  sortOrder: ProductBaseSchema.shape.sortOrder.default(0),
  noindex: ProductBaseSchema.shape.noindex.default(false),
  translations: ProductBaseSchema.shape.translations.default({}),
})

export const UpdateProductSchema = ProductBaseSchema.partial()

export const ListQuerySchema = z.object({
  // Admin listing is paginated; feed-style bulk reads use the public
  // endpoint which raises this cap separately.
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
  q: z.string().trim().min(1).max(100).optional(),
  // Фильтр по категории — точное совпадение, как на витрине
  // (/api/public/categories/:slug/products), без подкатегорий.
  categoryId: z.uuid().optional(),
})

// Public listing accepts a much larger limit because external consumers
// (YML feed, sitemap, Turbo RSS) enumerate the full catalog. 5000 is
// generous for the foreseeable catalog size without risking runaway memory.
export const PublicListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(5000).default(20),
  offset: z.coerce.number().int().min(0).default(0),
  // Opt-in relation loader. `categories` triggers a left-join on the
  // product_category_links table and returns a `categoryIds` string[] on
  // each row. Comma-separated to keep room for future `include` targets
  // (e.g. `images`), though images are already eager-loaded elsewhere.
  include: z
    .string()
    .trim()
    .max(200)
    .optional()
    .transform((v) =>
      v
        ? v
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : [],
    ),
})
