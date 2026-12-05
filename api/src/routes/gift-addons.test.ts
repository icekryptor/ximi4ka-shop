import 'reflect-metadata'
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import request from 'supertest'
import { AppDataSource } from '../config/dataSource.js'
import { Product } from '../entities/Product.js'
import { ProductCategory } from '../entities/ProductCategory.js'
import { createApp } from '../app.js'
import { authHeaders, loginAsAdmin } from './testUtils.js'
import { loadYcpLines } from '../lib/ycp/pricing.js'

async function seed(overrides: Partial<Product>): Promise<Product> {
  const repo = AppDataSource.getRepository(Product)
  return repo.save(
    repo.create({
      slug: `p-${Math.random().toString(36).slice(2, 10)}`,
      name: 'Товар',
      sku: `SKU-${Math.random().toString(36).slice(2, 8)}`,
      priceRub: 100,
      stockStatus: 'in_stock',
      isPublished: true,
      longDescriptionBlocks: [],
      translations: {},
      ...overrides,
    }),
  )
}

describe('добавки к заказу', () => {
  let app: ReturnType<typeof createApp>

  beforeAll(async () => {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize()
    app = createApp()
  })
  afterAll(async () => {
    if (AppDataSource.isInitialized) await AppDataSource.destroy()
  })
  beforeEach(async () => {
    await AppDataSource.query(
      'TRUNCATE products, product_images, product_categories, product_category_links RESTART IDENTITY CASCADE',
    )
  })

  const get = (url: string) => request(app).get(url)
  const addon = (o: Partial<Product>) =>
    seed({
      isAddon: true,
      ycpEnabled: true,
      name: 'Открытка',
      slug: 'otkrytka',
      priceRub: 50,
      ...o,
    })
  const wrapOpts: Partial<Product> = {
    slug: 'podarochnaya-upakovka',
    name: 'Подарочная упаковка',
    priceRub: 200,
  }

  async function seedCatalog() {
    const regular = await seed({ slug: 'sulfat-medi-ii', name: 'Сульфат меди', ycpEnabled: true })
    const card = await addon({})
    const cat = AppDataSource.getRepository(ProductCategory)
    await cat.save(
      cat.create({
        slug: 'reagents',
        name: 'reagents',
        translations: {},
        products: [regular, card],
      }),
    )
    return { regular, card }
  }

  it('добавки нет в /products, /products/:slug → 404, нет в категории и поиске', async () => {
    await seedCatalog()
    expect((await get('/api/public/products')).body.data.map((p: Product) => p.slug)).toEqual([
      'sulfat-medi-ii',
    ])
    expect((await get('/api/public/products/otkrytka')).status).toBe(404)
    expect(
      (await get('/api/public/categories/reagents/products')).body.data.map((p: Product) => p.slug),
    ).toEqual(['sulfat-medi-ii'])
    expect((await get('/api/public/search?q=Открытка')).body.data.products).toEqual([])
  })

  it('loadYcpLines не берёт добавку даже с ycpEnabled', async () => {
    const { card } = await seedCatalog()
    expect((await loadYcpLines([{ id: card.id, quantity: 1 }])).size).toBe(0)
  })

  it('/gift-addons: обе добавки по порядку с ценами', async () => {
    const wrap = await addon(wrapOpts)
    const card = await addon({})
    expect((await get('/api/public/gift-addons')).body.data).toEqual([
      { id: card.id, slug: 'otkrytka', name: 'Открытка', priceRub: 50 },
      { id: wrap.id, slug: 'podarochnaya-upakovka', name: 'Подарочная упаковка', priceRub: 200 },
    ])
  })

  it.each([
    ['снята с публикации', { isPublished: false }],
    ['закончилась', { stockStatus: 'out_of_stock' as const }],
    ['удалена', { deletedAt: new Date() }],
    ['без флага', { isAddon: false }],
    ['чужой слаг', { slug: 'chuzhaya-dobavka' }],
  ])('/gift-addons: %s → пусто', async (_name, patch) => {
    await addon(patch as Partial<Product>)
    const res = await get('/api/public/gift-addons')
    expect(res.status).toBe(200)
    expect(res.body.data).toEqual([])
  })

  it('админка показывает добавки', async () => {
    await AppDataSource.query('TRUNCATE admin_sessions, admin_users RESTART IDENTITY CASCADE')
    const auth = await loginAsAdmin(app)
    await addon({})
    const res = await request(app).get('/api/admin/products').set(authHeaders(auth))
    expect(res.body.data.map((p: Product) => p.slug)).toEqual(['otkrytka'])
  })
})
