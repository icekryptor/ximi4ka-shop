import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { existsSync } from 'node:fs'
import path from 'node:path'
import type { Page, Product } from '@ximi4ka-shop/shared'
import {
  articleJsonLd,
  breadcrumbJsonLd,
  itemListJsonLd,
  organizationJsonLd,
  productJsonLd,
  websiteJsonLd,
} from './jsonLd'

const ORIGINAL_SITE_URL = process.env.NEXT_PUBLIC_SITE_URL

// Что реально попадёт в <script>: undefined-поля при сериализации пропадают.
const serialized = (data: unknown): Record<string, unknown> => JSON.parse(JSON.stringify(data))

function makeProduct(overrides: Partial<Product> = {}): Product {
  return {
    id: 'p1',
    slug: 'kit',
    sku: 'SKU-1',
    name: 'Kit',
    shortDescription: 'A cool kit',
    longDescriptionBlocks: [],
    priceRub: 1000,
    compareAtPriceRub: null,
    stockStatus: 'in_stock',
    isPublished: true,
    sortOrder: 0,
    metaTitle: null,
    metaDescription: null,
    ogImage: null,
    canonicalUrl: null,
    noindex: false,
    translations: {},
    images: [
      { id: 'i1', productId: 'p1', url: 'https://cdn.example.com/a.jpg', alt: '', sortOrder: 0 },
    ],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
    ...overrides,
  }
}

describe('JSON-LD helpers', () => {
  beforeEach(() => {
    delete process.env.NEXT_PUBLIC_SITE_URL
  })
  afterEach(() => {
    if (ORIGINAL_SITE_URL != null) process.env.NEXT_PUBLIC_SITE_URL = ORIGINAL_SITE_URL
  })

  it('organizationJsonLd has schema.org context + Organization type', () => {
    const out = organizationJsonLd()
    expect(out['@context']).toBe('https://schema.org')
    expect(out['@type']).toBe('Organization')
    expect(out.name).toBe('Химичка')
    expect(out.alternateName).toBe('Ximi4ka')
    expect(out.url).toBe('https://new.ximi4ka.ru')
    // Файл логотипа должен существовать в web/public.
    expect(out.logo).toBe('https://new.ximi4ka.ru/logo-himichka.svg')
    expect(existsSync(path.join(__dirname, '..', 'public', new URL(out.logo).pathname))).toBe(true)
    expect(out.sameAs).toContain('https://t.me/ximi4kapublic')
  })

  it('organizationJsonLd without options keeps the old fields and adds no contacts', () => {
    const out = serialized(organizationJsonLd())
    expect(out).not.toHaveProperty('telephone')
    expect(out).not.toHaveProperty('email')
    expect(out).not.toHaveProperty('contactPoint')
    expect(out.sameAs).toContain('https://t.me/ximi4kapublic')
  })

  it('organizationJsonLd sameAs lists all social profiles', () => {
    expect(organizationJsonLd().sameAs).toEqual([
      'https://t.me/ximi4kapublic',
      'https://www.instagram.com/ximi4kaaa/',
      'https://www.tiktok.com/@ximi4ka',
      'https://www.youtube.com/@chemxenia',
    ])
  })

  it('organizationJsonLd adds telephone, email and a full contactPoint when given', () => {
    const out = serialized(
      organizationJsonLd({
        phone: '+79859938311',
        email: 'info@ximi4ka.ru',
        supportUrl: 'https://t.me/ximi4ka_support',
      }),
    )
    expect(out.telephone).toBe('+79859938311')
    expect(out.email).toBe('info@ximi4ka.ru')
    expect(out.contactPoint).toEqual({
      '@type': 'ContactPoint',
      contactType: 'customer support',
      telephone: '+79859938311',
      email: 'info@ximi4ka.ru',
      url: 'https://t.me/ximi4ka_support',
      availableLanguage: 'ru',
    })
  })

  it('organizationJsonLd contactPoint carries only the given channels', () => {
    const out = serialized(organizationJsonLd({ supportUrl: 'https://t.me/ximi4ka_support' }))
    expect(out).not.toHaveProperty('telephone')
    expect(out.contactPoint).toEqual({
      '@type': 'ContactPoint',
      contactType: 'customer support',
      url: 'https://t.me/ximi4ka_support',
      availableLanguage: 'ru',
    })
  })

  it('websiteJsonLd has no SearchAction (there is no /search page)', () => {
    const out = websiteJsonLd()
    expect(out['@context']).toBe('https://schema.org')
    expect(out['@type']).toBe('WebSite')
    expect(out.name).toBe('Химичка')
    expect(out).not.toHaveProperty('potentialAction')
    expect(out.publisher).toEqual({ '@id': 'https://new.ximi4ka.ru/#organization' })
  })

  describe('breadcrumbJsonLd', () => {
    it('positions items starting at 1 and preserves absolute URLs', () => {
      const out = breadcrumbJsonLd([
        { name: 'Главная', href: '/' },
        { name: 'Каталог', href: '/catalog' },
        { name: 'Set', href: 'https://external.example.com/x' },
      ])
      expect(out['@context']).toBe('https://schema.org')
      expect(out['@type']).toBe('BreadcrumbList')
      expect(out.itemListElement).toHaveLength(3)
      expect(out.itemListElement[0]).toMatchObject({
        '@type': 'ListItem',
        position: 1,
        name: 'Главная',
        item: 'https://new.ximi4ka.ru/',
      })
      expect(out.itemListElement[1]).toMatchObject({
        position: 2,
        item: 'https://new.ximi4ka.ru/catalog',
      })
      // Already-absolute URLs passed through unchanged
      expect(out.itemListElement[2]).toMatchObject({
        position: 3,
        item: 'https://external.example.com/x',
      })
    })

    it('omits `item` for an element without href', () => {
      const out = breadcrumbJsonLd([{ name: 'Главная', href: '/' }, { name: 'Страница' }])
      expect(out.itemListElement[1]).toEqual({
        '@type': 'ListItem',
        position: 2,
        name: 'Страница',
      })
    })
  })

  describe('productJsonLd', () => {
    it('name — полный заголовок из h1, без h1 — короткое имя', () => {
      expect(
        productJsonLd(
          makeProduct({ name: 'Химичка 3.0', h1: 'Набор химика для опытов Химичка 3.0' }),
        ).name,
      ).toBe('Набор химика для опытов Химичка 3.0')
      expect(productJsonLd(makeProduct({ name: 'Химичка 3.0', h1: null })).name).toBe('Химичка 3.0')
    })

    it('maps in_stock → InStock', () => {
      const out = productJsonLd(makeProduct({ stockStatus: 'in_stock' }))
      expect(out['@context']).toBe('https://schema.org')
      expect(out['@type']).toBe('Product')
      expect(out.offers).toMatchObject({
        '@type': 'Offer',
        priceCurrency: 'RUB',
        price: 1000,
        availability: 'https://schema.org/InStock',
      })
    })
    it('maps preorder → PreOrder', () => {
      const out = productJsonLd(makeProduct({ stockStatus: 'preorder' }))
      expect(out.offers.availability).toBe('https://schema.org/PreOrder')
    })
    it('maps out_of_stock → OutOfStock', () => {
      const out = productJsonLd(makeProduct({ stockStatus: 'out_of_stock' }))
      expect(out.offers.availability).toBe('https://schema.org/OutOfStock')
    })
    it('includes sku, description, image URLs and product canonical URL on the offer', () => {
      const out = productJsonLd(makeProduct())
      expect(out.name).toBe('Kit')
      expect(out.description).toBe('A cool kit')
      expect(out.sku).toBe('SKU-1')
      expect(out.image).toEqual(['https://cdn.example.com/a.jpg'])
      expect(out.offers.url).toBe('https://new.ximi4ka.ru/product/kit')
      expect(out.brand).toEqual({ '@type': 'Brand', name: 'Химичка' })
      expect(out.offers.itemCondition).toBe('https://schema.org/NewCondition')
    })
    it('turns root-relative upload paths into absolute image URLs', () => {
      const p = makeProduct()
      const out = productJsonLd({
        ...p,
        images: [{ ...p.images[0], url: '/uploads/kit.jpg' }],
      })
      expect(out.image).toEqual(['https://new.ximi4ka.ru/uploads/kit.jpg'])
    })

    it('emits no aggregateRating / review without data', () => {
      const out = serialized(productJsonLd(makeProduct()))
      expect(out).not.toHaveProperty('aggregateRating')
      expect(out).not.toHaveProperty('review')
      expect(serialized(productJsonLd(makeProduct(), { reviews: [] }))).not.toHaveProperty('review')
      expect(
        serialized(
          productJsonLd(makeProduct(), { aggregateRating: { ratingValue: 5, reviewCount: 0 } }),
        ),
      ).not.toHaveProperty('aggregateRating')
    })

    it('emits aggregateRating when rating data is given', () => {
      const out = productJsonLd(makeProduct(), {
        aggregateRating: { ratingValue: 4.8, reviewCount: 12 },
      })
      expect(out.aggregateRating).toEqual({
        '@type': 'AggregateRating',
        ratingValue: 4.8,
        reviewCount: 12,
        bestRating: 5,
        worstRating: 1,
      })
    })

    it('emits review entries when reviews are given', () => {
      const out = productJsonLd(makeProduct(), {
        reviews: [
          { author: 'Анна', ratingValue: 5, body: 'Отличный набор', datePublished: '2026-09-01' },
          { author: 'Иван', ratingValue: 4 },
        ],
      })
      expect(out.review).toEqual([
        {
          '@type': 'Review',
          author: { '@type': 'Person', name: 'Анна' },
          reviewRating: { '@type': 'Rating', ratingValue: 5, bestRating: 5, worstRating: 1 },
          reviewBody: 'Отличный набор',
          datePublished: '2026-09-01',
        },
        {
          '@type': 'Review',
          author: { '@type': 'Person', name: 'Иван' },
          reviewRating: { '@type': 'Rating', ratingValue: 4, bestRating: 5, worstRating: 1 },
        },
      ])
    })
  })

  describe('itemListJsonLd', () => {
    it('gives each entry a 1-based position and a Product with absolute URL, price and availability', () => {
      const out = serialized(
        itemListJsonLd([
          makeProduct({ id: 'a', slug: 'a', name: 'A', priceRub: 1500 }),
          makeProduct({
            id: 'b',
            slug: 'b',
            name: 'B',
            priceRub: 990,
            stockStatus: 'out_of_stock',
          }),
        ]),
      )
      expect(out['@context']).toBe('https://schema.org')
      expect(out['@type']).toBe('ItemList')
      expect(out.itemListElement).toEqual([
        {
          '@type': 'ListItem',
          position: 1,
          item: {
            '@type': 'Product',
            name: 'A',
            url: 'https://new.ximi4ka.ru/product/a',
            image: 'https://cdn.example.com/a.jpg',
            offers: {
              '@type': 'Offer',
              url: 'https://new.ximi4ka.ru/product/a',
              priceCurrency: 'RUB',
              price: 1500,
              availability: 'https://schema.org/InStock',
              itemCondition: 'https://schema.org/NewCondition',
              seller: { '@id': 'https://new.ximi4ka.ru/#organization' },
            },
          },
        },
        {
          '@type': 'ListItem',
          position: 2,
          item: {
            '@type': 'Product',
            name: 'B',
            url: 'https://new.ximi4ka.ru/product/b',
            image: 'https://cdn.example.com/a.jpg',
            offers: {
              '@type': 'Offer',
              url: 'https://new.ximi4ka.ru/product/b',
              priceCurrency: 'RUB',
              price: 990,
              availability: 'https://schema.org/OutOfStock',
              itemCondition: 'https://schema.org/NewCondition',
              seller: { '@id': 'https://new.ximi4ka.ru/#organization' },
            },
          },
        },
      ])
    })

    it('maps preorder and omits image when the product has none', () => {
      const out = serialized(
        itemListJsonLd([makeProduct({ images: [], stockStatus: 'preorder' })]),
      ) as { itemListElement: Array<{ item: Record<string, unknown> }> }
      const item = out.itemListElement[0]!.item
      expect(item).not.toHaveProperty('image')
      expect((item.offers as { availability: string }).availability).toBe(
        'https://schema.org/PreOrder',
      )
    })

    it('matches the Offer that productJsonLd emits for the same product', () => {
      const product = makeProduct({ priceRub: 2490 })
      const list = serialized(itemListJsonLd([product])) as {
        itemListElement: Array<{ item: { offers: unknown } }>
      }
      expect(list.itemListElement[0]!.item.offers).toEqual(
        serialized(productJsonLd(product)).offers,
      )
    })
  })

  describe('articleJsonLd', () => {
    it('emits Article with headline, dates, author + publisher', () => {
      const page: Page = {
        id: 'pg1',
        slug: 'o-nas',
        title: 'О нас',
        blocks: [],
        metaTitle: null,
        metaDescription: null,
        ogImage: null,
        canonicalUrl: null,
        noindex: false,
        translations: {},
        isPublished: true,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-02T00:00:00.000Z',
      }
      const out = articleJsonLd(page)
      expect(out).toMatchObject({
        '@context': 'https://schema.org',
        '@type': 'Article',
        headline: 'О нас',
        datePublished: '2026-01-01T00:00:00.000Z',
        dateModified: '2026-01-02T00:00:00.000Z',
        author: { '@type': 'Organization', name: 'Химичка' },
        publisher: {
          '@type': 'Organization',
          name: 'Химичка',
          logo: { '@type': 'ImageObject', url: 'https://new.ximi4ka.ru/logo-himichka.svg' },
        },
      })
    })

    it('emits BlogPosting with description, absolute image and mainEntityOfPage', () => {
      const out = articleJsonLd(
        {
          title: 'Опыты дома',
          createdAt: '2026-05-01T00:00:00.000Z',
          updatedAt: '2026-05-02T00:00:00.000Z',
          description: 'Десять простых опытов',
          image: '/uploads/cover.jpg',
          url: '/blog/opyty',
        },
        'BlogPosting',
      )
      expect(out['@type']).toBe('BlogPosting')
      expect(out.description).toBe('Десять простых опытов')
      expect(out.image).toEqual(['https://new.ximi4ka.ru/uploads/cover.jpg'])
      expect(out.mainEntityOfPage).toEqual({
        '@type': 'WebPage',
        '@id': 'https://new.ximi4ka.ru/blog/opyty',
      })
    })

    it('prefers publishedAt over createdAt when set (blog posts)', () => {
      const out = articleJsonLd({
        title: 'Почему пламя синее',
        createdAt: '2026-05-01T00:00:00.000Z',
        updatedAt: '2026-06-02T00:00:00.000Z',
        publishedAt: '2026-06-01T00:00:00.000Z',
      })
      expect(out.headline).toBe('Почему пламя синее')
      expect(out.datePublished).toBe('2026-06-01T00:00:00.000Z')
      expect(out.dateModified).toBe('2026-06-02T00:00:00.000Z')
    })

    it('falls back to createdAt when publishedAt is null', () => {
      const out = articleJsonLd({
        title: 'Черновик',
        createdAt: '2026-05-01T00:00:00.000Z',
        updatedAt: '2026-05-02T00:00:00.000Z',
        publishedAt: null,
      })
      expect(out.datePublished).toBe('2026-05-01T00:00:00.000Z')
    })

    describe('автор статьи', () => {
      const base = {
        title: 'Почему пламя синее',
        createdAt: '2026-05-01T00:00:00.000Z',
        updatedAt: '2026-06-02T00:00:00.000Z',
      }

      it('без authorName автор остаётся Organization «Химичка»', () => {
        for (const input of [
          base,
          { ...base, authorName: null },
          { ...base, authorName: '   ', authorJobTitle: 'Химик', authorUrl: 'https://e.com/a' },
        ]) {
          expect(articleJsonLd(input, 'BlogPosting').author).toEqual({
            '@type': 'Organization',
            name: 'Химичка',
            url: 'https://new.ximi4ka.ru',
          })
        }
      })

      it('с authorName автор — Person (name, jobTitle, url, image), издатель — Organization', () => {
        const out = articleJsonLd(
          {
            ...base,
            authorName: ' Имя Фамилия ',
            authorJobTitle: 'Должность',
            authorUrl: 'https://example.com/profile',
            authorPhotoUrl: '/uploads/blog/author.jpg',
          },
          'BlogPosting',
        )
        expect(out.author).toEqual({
          '@type': 'Person',
          name: 'Имя Фамилия',
          jobTitle: 'Должность',
          url: 'https://example.com/profile',
          image: 'https://new.ximi4ka.ru/uploads/blog/author.jpg',
        })
        expect(out.publisher).toMatchObject({ '@type': 'Organization', name: 'Химичка' })
      })

      it('в Person нет пустых необязательных полей', () => {
        const out = articleJsonLd({ ...base, authorName: 'Имя', authorJobTitle: '' }, 'BlogPosting')
        expect(out.author).toEqual({ '@type': 'Person', name: 'Имя' })
        expect(JSON.stringify(out.author)).not.toContain('jobTitle')
      })

      it('ссылка не на http(s) в разметку не попадает', () => {
        const out = articleJsonLd(
          { ...base, authorName: 'Имя', authorUrl: 'javascript:alert(1)' },
          'BlogPosting',
        )
        expect(out.author).toEqual({ '@type': 'Person', name: 'Имя' })
      })
    })
  })
})
