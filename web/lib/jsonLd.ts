import type { Product } from '@ximi4ka-shop/shared'
import { siteUrl } from './metadata'
import { SOCIAL_URLS } from './contacts'
import { productHeading } from './productHeading'

// Бренд в разметке — «Химичка» (рекомендации SEO-аудита). Юрлицо и ИНН
// не указываем, пока владелец не подтвердит, какое из ИП выводить.
export const BRAND_NAME = 'Химичка'
const BRAND_ALT_NAME = 'Ximi4ka'
const LOGO_PATH = '/logo-himichka.svg'

/** Корневой путь (/uploads/…) → абсолютный URL сайта; абсолютные не трогаем. */
export function absoluteUrl(url: string): string {
  if (/^https?:\/\//i.test(url)) return url
  return `${siteUrl()}${url.startsWith('/') ? '' : '/'}${url}`
}

export interface OrganizationLd {
  '@context': 'https://schema.org'
  '@type': 'Organization'
  '@id': string
  name: string
  alternateName: string
  url: string
  logo: string
  sameAs: string[]
  telephone?: string
  email?: string
  contactPoint?: {
    '@type': 'ContactPoint'
    contactType: 'customer support'
    telephone?: string
    email?: string
    url?: string
    availableLanguage: 'ru'
  }
}

export interface OrganizationLdOptions {
  /** Телефон и e-mail магазина (см. lib/contacts.ts); без них поля не выводятся. */
  phone?: string
  email?: string
  /** Ссылка на чат поддержки (Telegram). */
  supportUrl?: string
}

export function organizationJsonLd(options: OrganizationLdOptions = {}): OrganizationLd {
  const base = siteUrl()
  const { phone, email, supportUrl } = options
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    '@id': `${base}/#organization`,
    name: BRAND_NAME,
    alternateName: BRAND_ALT_NAME,
    url: base,
    logo: `${base}${LOGO_PATH}`,
    sameAs: [...SOCIAL_URLS],
    telephone: phone,
    email,
    contactPoint:
      phone || email || supportUrl
        ? {
            '@type': 'ContactPoint',
            contactType: 'customer support',
            telephone: phone,
            email,
            url: supportUrl,
            availableLanguage: 'ru',
          }
        : undefined,
  }
}

export interface WebSiteLd {
  '@context': 'https://schema.org'
  '@type': 'WebSite'
  name: string
  url: string
  publisher: { '@id': string }
}

// Без SearchAction: страницы /search нет, поиск живёт только в шапке, а
// SearchAction на несуществующий адрес — ошибка разметки.
export function websiteJsonLd(): WebSiteLd {
  const base = siteUrl()
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: BRAND_NAME,
    url: base,
    publisher: { '@id': `${base}/#organization` },
  }
}

/**
 * Один элемент цепочки хлебных крошек. Тот же массив рисует компонент
 * `Breadcrumbs` и строит BreadcrumbList, чтобы видимое и размеченное не
 * расходились.
 */
export interface BreadcrumbItem {
  name: string
  /**
   * Absolute or root-relative URL; relative paths are turned absolute using the site URL.
   * У последнего (текущая страница) в видимых крошках ссылки нет, но href нужен
   * для разметки. Без href поле `item` в разметке опускается.
   */
  href?: string
}

export interface BreadcrumbListLd {
  '@context': 'https://schema.org'
  '@type': 'BreadcrumbList'
  itemListElement: Array<{
    '@type': 'ListItem'
    position: number
    name: string
    item?: string
  }>
}

export function breadcrumbJsonLd(items: BreadcrumbItem[]): BreadcrumbListLd {
  const base = siteUrl()
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: item.name,
      ...(item.href != null && {
        item: item.href.startsWith('http') ? item.href : `${base}${item.href}`,
      }),
    })),
  }
}

function availabilityUrl(status: Product['stockStatus']): string {
  switch (status) {
    case 'in_stock':
      return 'https://schema.org/InStock'
    case 'preorder':
      return 'https://schema.org/PreOrder'
    case 'out_of_stock':
    default:
      return 'https://schema.org/OutOfStock'
  }
}

/** Оценка 1–5. Отзывов в системе пока нет — вход необязателен и по умолчанию ничего не выводит. */
export interface ProductRatingInput {
  ratingValue: number
  reviewCount: number
}

export interface ProductReviewInput {
  author: string
  ratingValue: number
  body?: string | null
  /** ISO-дата публикации отзыва. */
  datePublished?: string | null
}

export interface ProductLdExtras {
  aggregateRating?: ProductRatingInput | null
  reviews?: ProductReviewInput[] | null
}

interface RatingLd {
  '@type': 'Rating'
  ratingValue: number
  bestRating: 5
  worstRating: 1
}

export interface OfferLd {
  '@type': 'Offer'
  url: string
  priceCurrency: 'RUB'
  price: number
  availability: string
  itemCondition: 'https://schema.org/NewCondition'
  seller: { '@id': string }
}

export interface ProductLd {
  '@context': 'https://schema.org'
  '@type': 'Product'
  name: string
  description?: string
  sku?: string
  image?: string[]
  brand: { '@type': 'Brand'; name: string }
  aggregateRating?: {
    '@type': 'AggregateRating'
    ratingValue: number
    reviewCount: number
    bestRating: 5
    worstRating: 1
  }
  review?: Array<{
    '@type': 'Review'
    author: { '@type': 'Person'; name: string }
    reviewRating: RatingLd
    reviewBody?: string
    datePublished?: string
  }>
  offers: OfferLd
}

/** Цена и наличие — только из базы; один построитель на карточку товара и на списки. */
function offerJsonLd(product: Product): OfferLd {
  const base = siteUrl()
  return {
    '@type': 'Offer',
    url: `${base}/product/${product.slug}`,
    priceCurrency: 'RUB',
    price: product.priceRub,
    availability: availabilityUrl(product.stockStatus),
    itemCondition: 'https://schema.org/NewCondition',
    seller: { '@id': `${base}/#organization` },
  }
}

export function productJsonLd(product: Product, extras: ProductLdExtras = {}): ProductLd {
  const { aggregateRating, reviews } = extras
  const images = product.images?.map((img) => absoluteUrl(img.url))
  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: productHeading(product),
    description: product.shortDescription ?? undefined,
    sku: product.sku ?? undefined,
    image: images && images.length > 0 ? images : undefined,
    brand: { '@type': 'Brand', name: BRAND_NAME },
    // Рейтинг и отзывы — только если переданы реальные данные.
    aggregateRating:
      aggregateRating && aggregateRating.reviewCount > 0
        ? {
            '@type': 'AggregateRating',
            ratingValue: aggregateRating.ratingValue,
            reviewCount: aggregateRating.reviewCount,
            bestRating: 5,
            worstRating: 1,
          }
        : undefined,
    review:
      reviews && reviews.length > 0
        ? reviews.map((r) => ({
            '@type': 'Review' as const,
            author: { '@type': 'Person' as const, name: r.author },
            reviewRating: {
              '@type': 'Rating' as const,
              ratingValue: r.ratingValue,
              bestRating: 5 as const,
              worstRating: 1 as const,
            },
            reviewBody: r.body?.trim() || undefined,
            datePublished: r.datePublished ?? undefined,
          }))
        : undefined,
    offers: offerJsonLd(product),
  }
}

export interface ItemListLd {
  '@context': 'https://schema.org'
  '@type': 'ItemList'
  itemListElement: Array<{
    '@type': 'ListItem'
    position: number
    item: {
      '@type': 'Product'
      name: string
      url: string
      image?: string
      offers: OfferLd
    }
  }>
}

export function itemListJsonLd(products: Product[]): ItemListLd {
  const base = siteUrl()
  return {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    itemListElement: products.map((p, i) => {
      const firstImage = p.images?.[0]
      return {
        '@type': 'ListItem',
        position: i + 1,
        item: {
          '@type': 'Product',
          name: p.name,
          url: `${base}/product/${p.slug}`,
          image: firstImage ? absoluteUrl(firstImage.url) : undefined,
          offers: offerJsonLd(p),
        },
      }
    }),
  }
}

export type ArticleAuthorLd =
  | { '@type': 'Organization'; name: string; url: string }
  | { '@type': 'Person'; name: string; jobTitle?: string; url?: string; image?: string }

export interface ArticleLd {
  '@context': 'https://schema.org'
  '@type': 'Article' | 'BlogPosting'
  headline: string
  description?: string
  image?: string[]
  datePublished: string
  dateModified: string
  mainEntityOfPage?: { '@type': 'WebPage'; '@id': string }
  author: ArticleAuthorLd
  publisher: {
    '@type': 'Organization'
    name: string
    logo: { '@type': 'ImageObject'; url: string }
  }
}

// Structural input so both CMS Pages and BlogPosts fit. Blog posts carry an
// editorial `publishedAt` which — when set — is the true publication date;
// CMS pages only have createdAt.
export interface ArticleLdInput {
  title: string
  createdAt: string
  updatedAt: string
  publishedAt?: string | null
  description?: string | null
  image?: string | null
  /** Путь или абсолютный URL страницы — для mainEntityOfPage. */
  url?: string
  /** Автор-человек (поля BlogPost). Без authorName автор — Organization. */
  authorName?: string | null
  authorJobTitle?: string | null
  authorUrl?: string | null
  authorPhotoUrl?: string | null
}

// Автор-Person появляется только при заданном имени; пустые поля в разметку
// не попадают, а ссылка — только http(s) (в админке то же правило).
function articleAuthor(page: ArticleLdInput): ArticleAuthorLd {
  const name = page.authorName?.trim()
  if (!name) return { '@type': 'Organization', name: BRAND_NAME, url: siteUrl() }
  const jobTitle = page.authorJobTitle?.trim()
  const url = page.authorUrl?.trim()
  const photo = page.authorPhotoUrl?.trim()
  return {
    '@type': 'Person',
    name,
    ...(jobTitle ? { jobTitle } : {}),
    ...(url && /^https?:\/\//i.test(url) ? { url } : {}),
    ...(photo ? { image: absoluteUrl(photo) } : {}),
  }
}

export function articleJsonLd(
  page: ArticleLdInput,
  type: 'Article' | 'BlogPosting' = 'Article',
): ArticleLd {
  const base = siteUrl()
  return {
    '@context': 'https://schema.org',
    '@type': type,
    headline: page.title,
    description: page.description?.trim() || undefined,
    image: page.image ? [absoluteUrl(page.image)] : undefined,
    datePublished: page.publishedAt ?? page.createdAt,
    dateModified: page.updatedAt,
    mainEntityOfPage: page.url ? { '@type': 'WebPage', '@id': absoluteUrl(page.url) } : undefined,
    author: articleAuthor(page),
    publisher: {
      '@type': 'Organization',
      name: BRAND_NAME,
      logo: { '@type': 'ImageObject', url: `${base}${LOGO_PATH}` },
    },
  }
}
