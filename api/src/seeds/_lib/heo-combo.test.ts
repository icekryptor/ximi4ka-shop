import 'reflect-metadata'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { AppDataSource } from '../../config/dataSource.js'
import { Product } from '../../entities/Product.js'
import { ProductCategory } from '../../entities/ProductCategory.js'
import { ProductImage } from '../../entities/ProductImage.js'
import {
  applyHeoCombo,
  buildHeoLongDescription,
  HEO_META_DESCRIPTION,
  HEO_META_TITLE,
  HEO_PRICE_RUB,
  HEO_SLUG,
} from './heo-combo.js'

const KITS: [slug: string, name: string, price: number, weightG: number][] = [
  ['himichka-30', 'Химичка 3.0', 2949, 1300],
  ['elektrohimichka', 'Электрохимичка', 2949, 1000],
  ['bolshoi-nabor-dlya-oge', 'Химичка ОГЭ', 3390, 1300],
]

describe('тексты комбо Химичка 3.0 + Электро + ОГЭ', () => {
  it('мета в нормах WORKFLOW 6.3', () => {
    expect(HEO_META_TITLE.length).toBeLessThanOrEqual(65)
    expect(HEO_META_DESCRIPTION.length).toBeLessThanOrEqual(160)
  })

  it('описание 300–500 слов, с разделом безопасности, формулой возраста и FAQ', () => {
    const blocks = buildHeoLongDescription() as Array<{ type: string; html?: string }>
    const text = blocks
      .map((b) => b.html ?? '')
      .join(' ')
      .replace(/<[^>]+>/g, ' ')
    const words = text.split(/\s+/).filter((w) => /[А-Яа-яЁё]/.test(w)).length
    expect(words).toBeGreaterThanOrEqual(300)
    expect(words).toBeLessThanOrEqual(500)
    expect(text).toContain('Меры предосторожности')
    expect(text).toContain(
      'Для самостоятельного применения с 14 лет. Младше 14 лет — только вместе со взрослыми.',
    )
    expect(blocks.some((b) => b.type === 'faq')).toBe(true)
    expect(text).toContain('Состав')
    expect(text).toContain('Характеристики')
  })
})

describe('applyHeoCombo на настоящем Postgres', () => {
  beforeAll(async () => {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize()
  })
  afterAll(async () => {
    if (AppDataSource.isInitialized) await AppDataSource.destroy()
  })
  beforeEach(async () => {
    await AppDataSource.query(
      'TRUNCATE TABLE "products", "product_categories" RESTART IDENTITY CASCADE',
    )
  })

  async function seedCatalog() {
    await AppDataSource.getRepository(ProductCategory).save({ slug: 'combo', name: 'Комбо' })
    for (const [slug, name, priceRub, weightG] of KITS) {
      const p = await AppDataSource.getRepository(Product).save({
        slug,
        name,
        priceRub,
        weightG,
        isPublished: true,
      })
      // Главное фото — с наименьшим sortOrder; второе в комбо не попадает.
      for (const i of [1, 0]) {
        await AppDataSource.getRepository(ProductImage).save({
          productId: p.id,
          url: `/uploads/${slug}/${i}.png`,
          alt: name,
          sortOrder: i,
        })
      }
    }
  }

  const load = () =>
    AppDataSource.getRepository(Product).findOne({
      where: { slug: HEO_SLUG },
      relations: { images: true, categories: true },
    })

  it('создаёт опубликованное комбо в категории «Комбо» с ценой, фото, коробками и весом', async () => {
    await seedCatalog()
    const report = await applyHeoCombo(AppDataSource, { publish: true })
    expect(report.action).toBe('created')

    const p = await load()
    expect(p).not.toBeNull()
    expect(p!.priceRub).toBe(HEO_PRICE_RUB)
    expect(p!.compareAtPriceRub).toBe(2949 + 2949 + 3390)
    expect(p!.isPublished).toBe(true)
    expect(p!.stockStatus).toBe('in_stock')
    expect(p!.metaTitle).toBe(HEO_META_TITLE)
    expect(p!.weightG).toBe(3600)
    expect(p!.shipBoxes).toEqual(['large', 'elektro', 'large'])
    expect(p!.categories.map((c) => c.slug)).toEqual(['combo'])
    expect([...p!.images].sort((a, b) => a.sortOrder - b.sortOrder).map((i) => i.url)).toEqual([
      '/uploads/himichka-30/0.png',
      '/uploads/elektrohimichka/0.png',
      '/uploads/bolshoi-nabor-dlya-oge/0.png',
    ])
    expect(p!.ogImage).toBe('/uploads/himichka-30/0.png')
  })

  it('без --publish — черновик; dry-run ничего не пишет', async () => {
    await seedCatalog()
    const dry = await applyHeoCombo(AppDataSource, { dryRun: true, publish: true })
    expect(dry.action).toBe('created')
    expect(dry).toMatchObject({
      weightG: 3600,
      shipBoxes: ['large', 'elektro', 'large'],
      stockStatus: 'in_stock',
      images: 3,
    })
    expect(await load()).toBeNull()

    await applyHeoCombo(AppDataSource)
    expect((await load())!.isPublished).toBe(false)
  })

  it('повторный запуск не трогает существующий товар', async () => {
    await seedCatalog()
    await applyHeoCombo(AppDataSource, { publish: true })
    await AppDataSource.getRepository(Product).update({ slug: HEO_SLUG }, { priceRub: 7000 })

    const again = await applyHeoCombo(AppDataSource, { publish: true })
    expect(again.action).toBe('exists')
    const p = await load()
    expect(p!.priceRub).toBe(7000)
    expect(p!.images).toHaveLength(3)
  })

  it('без веса у набора берёт вес из таблицы коробок, а не 100 г по умолчанию', async () => {
    await seedCatalog()
    await AppDataSource.getRepository(Product).update(
      { slug: 'bolshoi-nabor-dlya-oge' },
      { weightG: null },
    )
    await applyHeoCombo(AppDataSource, { publish: true })
    expect((await load())!.weightG).toBe(3600)
  })

  it('падает, если набора нет в каталоге', async () => {
    await AppDataSource.getRepository(ProductCategory).save({ slug: 'combo', name: 'Комбо' })
    await expect(applyHeoCombo(AppDataSource)).rejects.toThrow(/не найден/)
  })
})
