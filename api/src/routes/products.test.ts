import 'reflect-metadata'
import { randomUUID } from 'node:crypto'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import request from 'supertest'
import sharp from 'sharp'
import { AppDataSource } from '../config/dataSource.js'
import { UPLOADS_DIR } from '../lib/storage/index.js'
import { createApp } from '../app.js'
import { authHeaders, loginAsAdmin, type AdminAuth } from './testUtils.js'

describe('Product routes', () => {
  let app: ReturnType<typeof createApp>
  let auth: AdminAuth

  beforeAll(async () => {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize()
    app = createApp()
  })
  afterAll(async () => {
    if (AppDataSource.isInitialized) await AppDataSource.destroy()
  })
  beforeEach(async () => {
    await AppDataSource.query(
      'TRUNCATE products, product_images, product_categories, product_category_links, admin_sessions, admin_users RESTART IDENTITY CASCADE',
    )
    auth = await loginAsAdmin(app)
  })

  describe('POST /api/admin/products', () => {
    it('creates a product with valid input', async () => {
      const res = await request(app).post('/api/admin/products').set(authHeaders(auth)).send({
        slug: 'test-kit',
        name: 'Test Kit',
        priceRub: 1500,
      })
      expect(res.status).toBe(201)
      expect(res.body.data).toMatchObject({
        slug: 'test-kit',
        name: 'Test Kit',
        priceRub: 1500,
        isPublished: false,
      })
      expect(res.body.data.id).toBeTruthy()
    })
    it('rejects invalid slug (400 validation_error)', async () => {
      const res = await request(app).post('/api/admin/products').set(authHeaders(auth)).send({
        slug: 'Invalid Slug!',
        name: 'X',
        priceRub: 100,
      })
      expect(res.status).toBe(400)
      expect(res.body.error.code).toBe('validation_error')
    })
    it('rejects duplicate slug (409 slug_conflict)', async () => {
      await request(app)
        .post('/api/admin/products')
        .set(authHeaders(auth))
        .send({ slug: 'dup', name: 'A', priceRub: 100 })
      const res = await request(app)
        .post('/api/admin/products')
        .set(authHeaders(auth))
        .send({ slug: 'dup', name: 'B', priceRub: 200 })
      expect(res.status).toBe(409)
      expect(res.body.error.code).toBe('slug_conflict')
    })
  })

  describe('GET /api/public/products', () => {
    it('фото в списке идут по sortOrder: карточка каталога берёт первое', async () => {
      const created = await request(app)
        .post('/api/admin/products')
        .set(authHeaders(auth))
        .send({ slug: 'img-order', name: 'Порядок фото', priceRub: 100 })
      const productId = created.body.data.id as string
      await request(app)
        .post(`/api/admin/products/${productId}/publish`)
        .set(authHeaders(auth))
        .send()
      // Строки вставлены «вторым первым» — без сортировки база отдала бы их так.
      await AppDataSource.query(
        `INSERT INTO product_images (product_id, url, alt, sort_order) VALUES
          ($1, '/uploads/second.png', '', 1), ($1, '/uploads/first.png', '', 0)`,
        [productId],
      )
      const res = await request(app).get('/api/public/products?limit=10')
      const listed = res.body.data.find((p: { slug: string }) => p.slug === 'img-order')
      expect(listed.images.map((i: { url: string }) => i.url)).toEqual([
        '/uploads/first.png',
        '/uploads/second.png',
      ])
    })

    it('returns only published products', async () => {
      await request(app)
        .post('/api/admin/products')
        .set(authHeaders(auth))
        .send({ slug: 'pub', name: 'P', priceRub: 100 })
      const {
        body: {
          data: { id },
        },
      } = await request(app)
        .post('/api/admin/products')
        .set(authHeaders(auth))
        .send({ slug: 'hidden', name: 'H', priceRub: 200 })
      await request(app).post(`/api/admin/products/${id}/publish`).set(authHeaders(auth)).send()
      const res = await request(app).get('/api/public/products')
      expect(res.status).toBe(200)
      expect(res.body.data).toHaveLength(1)
      expect(res.body.data[0].slug).toBe('hidden')
    })
    it('returns categoryIds when include=categories is passed', async () => {
      // Create two categories and a published product linked to both.
      const catA = await request(app)
        .post('/api/admin/categories')
        .set(authHeaders(auth))
        .send({ slug: 'cat-a', name: 'A' })
      const catB = await request(app)
        .post('/api/admin/categories')
        .set(authHeaders(auth))
        .send({ slug: 'cat-b', name: 'B' })
      expect(catA.status).toBe(201)
      expect(catB.status).toBe(201)

      const {
        body: {
          data: { id },
        },
      } = await request(app)
        .post('/api/admin/products')
        .set(authHeaders(auth))
        .send({ slug: 'linked', name: 'L', priceRub: 100 })

      // The admin uses the categories PATCH endpoint to set links; but
      // since this test doesn't care about the HTTP surface we write the
      // join row directly.
      await AppDataSource.query(
        `INSERT INTO product_category_links (category_id, product_id) VALUES ($1, $2), ($3, $2)`,
        [catA.body.data.id, id, catB.body.data.id],
      )
      await request(app).post(`/api/admin/products/${id}/publish`).set(authHeaders(auth)).send()

      const withInclude = await request(app).get('/api/public/products?include=categories')
      expect(withInclude.status).toBe(200)
      expect(withInclude.body.data[0]).toHaveProperty('categoryIds')
      expect(withInclude.body.data[0].categoryIds).toEqual(
        expect.arrayContaining([catA.body.data.id, catB.body.data.id]),
      )

      // Without the flag, response stays backwards-compatible.
      const noInclude = await request(app).get('/api/public/products')
      expect(noInclude.status).toBe(200)
      expect(noInclude.body.data[0]).not.toHaveProperty('categoryIds')
    })

    it('отдаёт вес и габариты штуки в упаковке при include=shipping', async () => {
      const {
        body: {
          data: { id },
        },
      } = await request(app)
        .post('/api/admin/products')
        .set(authHeaders(auth))
        .send({ slug: 'ship-kit', name: 'Kit', priceRub: 100, weightG: 1200, shipBoxes: ['large'] })
      await request(app).post(`/api/admin/products/${id}/publish`).set(authHeaders(auth)).send()

      const withShipping = await request(app).get(
        '/api/public/products?include=categories,shipping',
      )
      expect(withShipping.body.data[0].shippingUnit).toEqual({
        weightG: 1200,
        lengthCm: 40,
        widthCm: 32,
        heightCm: 8,
      })
      expect(withShipping.body.data[0].ycpEnabled).toBe(false)
      expect(withShipping.body.data[0]).toHaveProperty('categoryIds')

      const plain = await request(app).get('/api/public/products')
      expect(plain.body.data[0]).not.toHaveProperty('shippingUnit')
    })

    it('не отдаёт shippingUnit для товара без реального веса (фид без выдуманных данных)', async () => {
      const {
        body: {
          data: { id },
        },
      } = await request(app)
        .post('/api/admin/products')
        .set(authHeaders(auth))
        .send({ slug: 'no-weight', name: 'NoW', priceRub: 100 })
      await request(app).post(`/api/admin/products/${id}/publish`).set(authHeaders(auth)).send()

      const res = await request(app).get('/api/public/products?include=categories,shipping')
      expect(res.status).toBe(200)
      expect(res.body.data[0].weightG).toBeNull()
      expect(res.body.data[0]).not.toHaveProperty('shippingUnit')
    })

    it('paginates with limit and offset', async () => {
      for (let i = 0; i < 25; i++) {
        const {
          body: {
            data: { id },
          },
        } = await request(app)
          .post('/api/admin/products')
          .set(authHeaders(auth))
          .send({
            slug: `p-${i}`,
            name: `P${i}`,
            priceRub: 100,
          })
        await request(app).post(`/api/admin/products/${id}/publish`).set(authHeaders(auth))
      }
      const res = await request(app).get('/api/public/products?limit=10&offset=5')
      expect(res.status).toBe(200)
      expect(res.body.data).toHaveLength(10)
      expect(res.body.pagination).toEqual({ limit: 10, offset: 5, total: 25 })
    })
  })

  describe('GET /api/public/products/:slug', () => {
    it('returns a published product', async () => {
      const {
        body: {
          data: { id },
        },
      } = await request(app).post('/api/admin/products').set(authHeaders(auth)).send({
        slug: 'visible',
        name: 'V',
        priceRub: 100,
      })
      await request(app).post(`/api/admin/products/${id}/publish`).set(authHeaders(auth)).send()
      const res = await request(app).get('/api/public/products/visible')
      expect(res.status).toBe(200)
      expect(res.body.data.slug).toBe('visible')
    })
    it('returns 404 for unpublished', async () => {
      await request(app)
        .post('/api/admin/products')
        .set(authHeaders(auth))
        .send({ slug: 'private', name: 'X', priceRub: 100 })
      const res = await request(app).get('/api/public/products/private')
      expect(res.status).toBe(404)
      expect(res.body.error.code).toBe('product_not_found')
    })
    it('returns 404 for missing', async () => {
      const res = await request(app).get('/api/public/products/nope')
      expect(res.status).toBe(404)
    })
  })

  describe('PATCH /api/admin/products/:id', () => {
    it('updates fields', async () => {
      const {
        body: {
          data: { id },
        },
      } = await request(app).post('/api/admin/products').set(authHeaders(auth)).send({
        slug: 'upd',
        name: 'Orig',
        priceRub: 100,
      })
      const res = await request(app)
        .patch(`/api/admin/products/${id}`)
        .set(authHeaders(auth))
        .send({ name: 'Updated', priceRub: 200 })
      expect(res.status).toBe(200)
      expect(res.body.data.name).toBe('Updated')
      expect(res.body.data.priceRub).toBe(200)
      expect(res.body.data.slug).toBe('upd')
    })
    // Быстрая правка в таблице админки шлёт одно поле. Значения по умолчанию
    // из схемы создания не должны подставляться в PATCH и затирать товар.
    it('PATCH одного поля не сбрасывает остальные поля к значениям по умолчанию', async () => {
      const created = await request(app)
        .post('/api/admin/products')
        .set(authHeaders(auth))
        .send({
          slug: 'partial-patch',
          name: 'P',
          priceRub: 100,
          longDescriptionBlocks: [{ type: 'paragraph', text: 'Описание' }],
          stockStatus: 'preorder',
          sortOrder: 7,
          noindex: true,
          translations: { en: { name: 'P en' } },
        })
      expect(created.status).toBe(201)
      const res = await request(app)
        .patch(`/api/admin/products/${created.body.data.id}`)
        .set(authHeaders(auth))
        .send({ priceRub: 300 })
      expect(res.status).toBe(200)
      expect(res.body.data.priceRub).toBe(300)
      expect(res.body.data.longDescriptionBlocks).toEqual([{ type: 'paragraph', text: 'Описание' }])
      expect(res.body.data.stockStatus).toBe('preorder')
      expect(res.body.data.sortOrder).toBe(7)
      expect(res.body.data.noindex).toBe(true)
      expect(res.body.data.translations).toEqual({ en: { name: 'P en' } })
    })
    it('returns 404 for missing id', async () => {
      const res = await request(app)
        .patch('/api/admin/products/00000000-0000-0000-0000-000000000000')
        .set(authHeaders(auth))
        .send({ name: 'X' })
      expect(res.status).toBe(404)
    })
    it('флаг «Купить в 1 клик»: по умолчанию выключен, PATCH включает, прочие PATCH его не сбрасывают', async () => {
      const created = await request(app)
        .post('/api/admin/products')
        .set(authHeaders(auth))
        .send({ slug: 'ycp-flag', name: 'Y', priceRub: 100 })
      expect(created.body.data.ycpEnabled).toBe(false)
      const id = created.body.data.id
      const on = await request(app)
        .patch(`/api/admin/products/${id}`)
        .set(authHeaders(auth))
        .send({ ycpEnabled: true })
      expect(on.body.data.ycpEnabled).toBe(true)
      const renamed = await request(app)
        .patch(`/api/admin/products/${id}`)
        .set(authHeaders(auth))
        .send({ name: 'Y2' })
      expect(renamed.body.data.ycpEnabled).toBe(true)
      const bad = await request(app)
        .patch(`/api/admin/products/${id}`)
        .set(authHeaders(auth))
        .send({ ycpEnabled: 'yes' })
      expect(bad.status).toBe(400)
    })

    it('полный заголовок h1: по умолчанию пуст, PATCH задаёт, прочие PATCH не трогают, витрина отдаёт', async () => {
      const created = await request(app)
        .post('/api/admin/products')
        .set(authHeaders(auth))
        .send({ slug: 'himichka-30', name: 'Химичка 3.0', priceRub: 100 })
      expect(created.body.data.h1).toBeNull()
      const id = created.body.data.id
      const set = await request(app)
        .patch(`/api/admin/products/${id}`)
        .set(authHeaders(auth))
        .send({ h1: 'Набор химика для опытов Химичка 3.0' })
      expect(set.status).toBe(200)
      expect(set.body.data).toMatchObject({
        name: 'Химичка 3.0',
        h1: 'Набор химика для опытов Химичка 3.0',
      })
      await request(app)
        .patch(`/api/admin/products/${id}`)
        .set(authHeaders(auth))
        .send({ priceRub: 200 })
      await request(app).post(`/api/admin/products/${id}/publish`).set(authHeaders(auth))
      const pub = await request(app).get('/api/public/products/himichka-30')
      expect(pub.body.data).toMatchObject({
        name: 'Химичка 3.0',
        h1: 'Набор химика для опытов Химичка 3.0',
      })
      const cleared = await request(app)
        .patch(`/api/admin/products/${id}`)
        .set(authHeaders(auth))
        .send({ h1: null })
      expect(cleared.body.data.h1).toBeNull()
      const tooLong = await request(app)
        .patch(`/api/admin/products/${id}`)
        .set(authHeaders(auth))
        .send({ h1: 'я'.repeat(256) })
      expect(tooLong.status).toBe(400)
    })
  })

  describe('product images (admin gallery)', () => {
    async function createPublished(slug: string, images?: unknown) {
      const created = await request(app)
        .post('/api/admin/products')
        .set(authHeaders(auth))
        .send({ slug, name: 'Kit', priceRub: 100, ...(images ? { images } : {}) })
      const id = created.body.data.id as string
      await request(app).post(`/api/admin/products/${id}/publish`).set(authHeaders(auth)).send()
      return id
    }

    it('PATCH с images заменяет галерею, и витрина отдаёт новые фото, а не старые', async () => {
      const id = await createPublished('img-replace', [{ url: '/uploads/old.jpg', alt: 'старое' }])

      const res = await request(app)
        .patch(`/api/admin/products/${id}`)
        .set(authHeaders(auth))
        .send({
          images: [
            { url: '/uploads/new-1.webp', alt: 'первое' },
            { url: '/uploads/new-2.webp', alt: 'второе' },
          ],
        })
      expect(res.status).toBe(200)
      expect(res.body.data.images.map((i: { url: string }) => i.url)).toEqual([
        '/uploads/new-1.webp',
        '/uploads/new-2.webp',
      ])

      const pub = await request(app).get('/api/public/products/img-replace')
      expect(pub.body.data.images.map((i: { url: string }) => i.url)).toEqual([
        '/uploads/new-1.webp',
        '/uploads/new-2.webp',
      ])
    })

    it('PATCH без images оставляет галерею как есть', async () => {
      const id = await createPublished('img-keep', [{ url: '/uploads/keep.jpg', alt: '' }])
      await request(app)
        .patch(`/api/admin/products/${id}`)
        .set(authHeaders(auth))
        .send({ name: 'Renamed' })
      const pub = await request(app).get('/api/public/products/img-keep')
      expect(pub.body.data.images.map((i: { url: string }) => i.url)).toEqual(['/uploads/keep.jpg'])
    })

    it('PATCH с пустым images очищает галерею', async () => {
      const id = await createPublished('img-clear', [{ url: '/uploads/x.jpg', alt: '' }])
      await request(app)
        .patch(`/api/admin/products/${id}`)
        .set(authHeaders(auth))
        .send({ images: [] })
      const pub = await request(app).get('/api/public/products/img-clear')
      expect(pub.body.data.images).toEqual([])
    })

    it('GET /api/admin/products/:id отдаёт галерею по порядку', async () => {
      const id = await createPublished('img-admin-get', [
        { url: '/uploads/a.jpg', alt: 'a' },
        { url: '/uploads/b.jpg', alt: 'b' },
      ])
      const res = await request(app).get(`/api/admin/products/${id}`).set(authHeaders(auth))
      expect(res.status).toBe(200)
      expect(res.body.data.images.map((i: { url: string }) => i.url)).toEqual([
        '/uploads/a.jpg',
        '/uploads/b.jpg',
      ])
    })

    it('помечает фото без фона по самому файлу: витрина видит transparent', async () => {
      const dir = path.join(UPLOADS_DIR, `test-transparency-${randomUUID()}`)
      await mkdir(dir, { recursive: true })
      try {
        const box = await sharp({
          create: { width: 120, height: 120, channels: 4, background: '#ff3399' },
        })
          .png()
          .toBuffer()
        await writeFile(
          path.join(dir, 'cut.png'),
          await sharp({
            create: {
              width: 200,
              height: 200,
              channels: 4,
              background: { r: 0, g: 0, b: 0, alpha: 0 },
            },
          })
            .composite([{ input: box, gravity: 'center' }])
            .png()
            .toBuffer(),
        )
        await writeFile(
          path.join(dir, 'bg.png'),
          await sharp({ create: { width: 200, height: 200, channels: 4, background: '#7744cc' } })
            .png()
            .toBuffer(),
        )
        const rel = `/uploads/${path.basename(dir)}`
        const id = await createPublished('img-transparency')

        const res = await request(app)
          .patch(`/api/admin/products/${id}`)
          .set(authHeaders(auth))
          .send({
            images: [
              { url: `${rel}/cut.png`, alt: '' },
              { url: `${rel}/bg.png`, alt: '' },
              { url: `${rel}/missing.png`, alt: '' },
            ],
          })
        expect(res.status).toBe(200)

        const pub = await request(app).get('/api/public/products/img-transparency')
        expect(
          pub.body.data.images.map((i: { transparent: boolean | null }) => i.transparent),
        ).toEqual([true, false, null])
        const combo = await request(app).get('/api/public/products?limit=10')
        const listed = combo.body.data.find((p: { slug: string }) => p.slug === 'img-transparency')
        expect(listed.images[0].transparent).toBe(true)
      } finally {
        await rm(dir, { recursive: true, force: true })
      }
    })

    it('отклоняет images с пустым url', async () => {
      const id = await createPublished('img-bad')
      const res = await request(app)
        .patch(`/api/admin/products/${id}`)
        .set(authHeaders(auth))
        .send({ images: [{ url: '', alt: '' }] })
      expect(res.status).toBe(400)
    })
  })

  describe('publish / unpublish', () => {
    it('publishes and unpublishes', async () => {
      const {
        body: {
          data: { id },
        },
      } = await request(app).post('/api/admin/products').set(authHeaders(auth)).send({
        slug: 'toggle',
        name: 'T',
        priceRub: 100,
      })
      const p1 = await request(app).post(`/api/admin/products/${id}/publish`).set(authHeaders(auth))
      expect(p1.status).toBe(200)
      expect(p1.body.data.isPublished).toBe(true)
      const p2 = await request(app)
        .post(`/api/admin/products/${id}/unpublish`)
        .set(authHeaders(auth))
      expect(p2.status).toBe(200)
      expect(p2.body.data.isPublished).toBe(false)
    })
  })

  describe('GET /api/admin/products?q=', () => {
    it('matches by name case-insensitively', async () => {
      await request(app)
        .post('/api/admin/products')
        .set(authHeaders(auth))
        .send({ slug: 'a', name: 'Набор Юного Химика', priceRub: 100 })
      await request(app)
        .post('/api/admin/products')
        .set(authHeaders(auth))
        .send({ slug: 'b', name: 'Что-то другое', priceRub: 200 })
      const res = await request(app).get('/api/admin/products?q=юного').set(authHeaders(auth))
      expect(res.status).toBe(200)
      expect(res.body.data).toHaveLength(1)
      expect(res.body.data[0].slug).toBe('a')
    })
    it('matches by sku', async () => {
      await request(app)
        .post('/api/admin/products')
        .set(authHeaders(auth))
        .send({ slug: 'c', name: 'Thing', sku: 'SKU-001', priceRub: 100 })
      await request(app)
        .post('/api/admin/products')
        .set(authHeaders(auth))
        .send({ slug: 'd', name: 'Other', sku: 'OTHER-999', priceRub: 100 })
      const res = await request(app).get('/api/admin/products?q=sku-001').set(authHeaders(auth))
      expect(res.status).toBe(200)
      expect(res.body.data).toHaveLength(1)
      expect(res.body.data[0].slug).toBe('c')
    })
  })

  describe('GET /api/admin/products?categoryId=', () => {
    async function seed() {
      const create = (slug: string) =>
        request(app)
          .post('/api/admin/products')
          .set(authHeaders(auth))
          .send({ slug, name: slug, priceRub: 100 })
      const [p1, p2, p3] = await Promise.all([create('in-a'), create('in-a-b'), create('in-b')])
      const catA = await request(app)
        .post('/api/admin/categories')
        .set(authHeaders(auth))
        .send({ slug: 'filter-a', name: 'A' })
      const catB = await request(app)
        .post('/api/admin/categories')
        .set(authHeaders(auth))
        .send({ slug: 'filter-b', name: 'B' })
      await AppDataSource.query(
        'INSERT INTO product_category_links (category_id, product_id) VALUES ($1, $2), ($1, $3), ($4, $3), ($4, $5)',
        [catA.body.data.id, p1.body.data.id, p2.body.data.id, catB.body.data.id, p3.body.data.id],
      )
      return { catA: catA.body.data.id as string }
    }
    it('возвращает только товары категории, total — по фильтру', async () => {
      const { catA } = await seed()
      const res = await request(app)
        .get(`/api/admin/products?categoryId=${catA}`)
        .set(authHeaders(auth))
      expect(res.status).toBe(200)
      expect(res.body.data.map((p: { slug: string }) => p.slug).sort()).toEqual(['in-a', 'in-a-b'])
      expect(res.body.pagination.total).toBe(2)
    })
    it('сочетается с поиском q', async () => {
      const { catA } = await seed()
      const res = await request(app)
        .get(`/api/admin/products?categoryId=${catA}&q=in-a-b`)
        .set(authHeaders(auth))
      expect(res.body.data.map((p: { slug: string }) => p.slug)).toEqual(['in-a-b'])
    })
    it('некорректный categoryId → 400', async () => {
      const res = await request(app)
        .get('/api/admin/products?categoryId=bad')
        .set(authHeaders(auth))
      expect(res.status).toBe(400)
    })
  })

  describe('categoryIds в админке товара', () => {
    async function makeCategory(slug: string): Promise<string> {
      const res = await request(app)
        .post('/api/admin/categories')
        .set(authHeaders(auth))
        .send({ slug, name: slug })
      expect(res.status).toBe(201)
      return res.body.data.id
    }
    async function linkedIds(productId: string): Promise<string[]> {
      const rows: Array<{ category_id: string }> = await AppDataSource.query(
        'SELECT category_id FROM product_category_links WHERE product_id = $1',
        [productId],
      )
      return rows.map((r) => r.category_id).sort()
    }
    async function createProduct(body: Record<string, unknown> = {}) {
      return request(app)
        .post('/api/admin/products')
        .set(authHeaders(auth))
        .send({ slug: 'kit-cat', name: 'Набор', priceRub: 1000, ...body })
    }

    it('POST с categoryIds заводит связи и отдаёт categoryIds', async () => {
      const a = await makeCategory('cat-a')
      const b = await makeCategory('cat-b')
      const res = await createProduct({ categoryIds: [a, b, a] })
      expect(res.status).toBe(201)
      expect([...res.body.data.categoryIds].sort()).toEqual([a, b].sort())
      expect(res.body.data.categories).toBeUndefined()
      expect(await linkedIds(res.body.data.id)).toEqual([a, b].sort())
    })

    it('POST без categoryIds — товар без категорий, GET отдаёт []', async () => {
      const res = await createProduct()
      expect(res.status).toBe(201)
      const get = await request(app)
        .get(`/api/admin/products/${res.body.data.id}`)
        .set(authHeaders(auth))
      expect(get.body.data.categoryIds).toEqual([])
    })

    it('GET отдаёт categoryIds', async () => {
      const a = await makeCategory('cat-a')
      const { body } = await createProduct({ categoryIds: [a] })
      const get = await request(app)
        .get(`/api/admin/products/${body.data.id}`)
        .set(authHeaders(auth))
      expect(get.status).toBe(200)
      expect(get.body.data.categoryIds).toEqual([a])
    })

    it('PATCH с categoryIds заменяет связи целиком', async () => {
      const a = await makeCategory('cat-a')
      const b = await makeCategory('cat-b')
      const c = await makeCategory('cat-c')
      const { body } = await createProduct({ categoryIds: [a, b] })
      const res = await request(app)
        .patch(`/api/admin/products/${body.data.id}`)
        .set(authHeaders(auth))
        .send({ categoryIds: [c] })
      expect(res.status).toBe(200)
      expect(res.body.data.categoryIds).toEqual([c])
      expect(await linkedIds(body.data.id)).toEqual([c])
    })

    it('PATCH без categoryIds не трогает связи', async () => {
      const a = await makeCategory('cat-a')
      const b = await makeCategory('cat-b')
      const { body } = await createProduct({ categoryIds: [a, b] })
      const res = await request(app)
        .patch(`/api/admin/products/${body.data.id}`)
        .set(authHeaders(auth))
        .send({ name: 'Новое имя' })
      expect(res.status).toBe(200)
      expect(res.body.data.name).toBe('Новое имя')
      expect(await linkedIds(body.data.id)).toEqual([a, b].sort())
    })

    it('PATCH с пустым массивом снимает все категории', async () => {
      const a = await makeCategory('cat-a')
      const { body } = await createProduct({ categoryIds: [a] })
      const res = await request(app)
        .patch(`/api/admin/products/${body.data.id}`)
        .set(authHeaders(auth))
        .send({ categoryIds: [] })
      expect(res.status).toBe(200)
      expect(res.body.data.categoryIds).toEqual([])
      expect(await linkedIds(body.data.id)).toEqual([])
    })

    it('неизвестный id категории → 400, связи и товар не меняются', async () => {
      const a = await makeCategory('cat-a')
      const { body } = await createProduct({ categoryIds: [a] })
      const ghost = randomUUID()
      const res = await request(app)
        .patch(`/api/admin/products/${body.data.id}`)
        .set(authHeaders(auth))
        .send({ name: 'Не должно сохраниться', categoryIds: [a, ghost] })
      expect(res.status).toBe(400)
      expect(res.body.error.code).toBe('unknown_category')
      expect(res.body.error.details).toEqual({ missing: [ghost] })
      expect(await linkedIds(body.data.id)).toEqual([a])
      const get = await request(app)
        .get(`/api/admin/products/${body.data.id}`)
        .set(authHeaders(auth))
      expect(get.body.data.name).toBe('Набор')
    })

    it('POST с неизвестным id → 400 и товар не создаётся', async () => {
      const res = await createProduct({ categoryIds: [randomUUID()] })
      expect(res.status).toBe(400)
      expect(res.body.error.code).toBe('unknown_category')
      const list = await request(app).get('/api/admin/products').set(authHeaders(auth))
      expect(list.body.data).toHaveLength(0)
    })

    it('не-uuid в categoryIds → 400 validation_error', async () => {
      const res = await createProduct({ categoryIds: ['not-a-uuid'] })
      expect(res.status).toBe(400)
      expect(res.body.error.code).toBe('validation_error')
    })

    it('связи из админки видит публичная страница категории', async () => {
      const a = await makeCategory('cat-a')
      const { body } = await createProduct({ categoryIds: [a] })
      await request(app).post(`/api/admin/products/${body.data.id}/publish`).set(authHeaders(auth))
      const pub = await request(app).get('/api/public/categories/cat-a/products')
      expect(pub.status).toBe(200)
      expect(pub.body.data.map((p: { slug: string }) => p.slug)).toEqual(['kit-cat'])
    })
  })

  describe('DELETE /api/admin/products/:id', () => {
    it('soft-deletes and removes from both public and admin lists', async () => {
      const {
        body: {
          data: { id },
        },
      } = await request(app).post('/api/admin/products').set(authHeaders(auth)).send({
        slug: 'gone',
        name: 'G',
        priceRub: 100,
      })
      await request(app).post(`/api/admin/products/${id}/publish`).set(authHeaders(auth))
      const del = await request(app).delete(`/api/admin/products/${id}`).set(authHeaders(auth))
      expect(del.status).toBe(204)
      const pub = await request(app).get('/api/public/products')
      expect(pub.body.data).toHaveLength(0)
      const adm = await request(app).get('/api/admin/products').set(authHeaders(auth))
      expect(adm.body.data).toHaveLength(0)
    })
  })

  describe('translations validation', () => {
    it('accepts a well-formed translations blob for a non-default locale', async () => {
      const res = await request(app)
        .post('/api/admin/products')
        .set(authHeaders(auth))
        .send({
          slug: 'kit-tr',
          name: 'Набор',
          priceRub: 1000,
          translations: {
            en: {
              name: 'Kit',
              metaTitle: 'Kit | Ximi4ka',
              metaDescription: 'A kit.',
            },
          },
        })
      expect(res.status).toBe(201)
      expect(res.body.data.translations.en.name).toBe('Kit')
    })

    it('rejects translations with an unsupported locale key', async () => {
      const res = await request(app)
        .post('/api/admin/products')
        .set(authHeaders(auth))
        .send({
          slug: 'kit-bad-loc',
          name: 'Набор',
          priceRub: 1000,
          translations: { fr: { name: 'Kit' } },
        })
      expect(res.status).toBe(400)
      expect(res.body.error.code).toBe('validation_error')
    })

    it('rejects translations with wrong field types', async () => {
      const res = await request(app)
        .post('/api/admin/products')
        .set(authHeaders(auth))
        .send({
          slug: 'kit-bad-type',
          name: 'Набор',
          priceRub: 1000,
          // `name` must be a string; passing a number should fail validation.
          translations: { en: { name: 123 } },
        })
      expect(res.status).toBe(400)
      expect(res.body.error.code).toBe('validation_error')
    })
  })
})
