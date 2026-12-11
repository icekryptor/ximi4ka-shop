import 'reflect-metadata'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { AppDataSource } from '../../config/dataSource.js'
import { Product } from '../../entities/Product.js'
import { ProductCategory } from '../../entities/ProductCategory.js'
import { ProductImage } from '../../entities/ProductImage.js'
import { resetMaterialTables, seedProduct } from '../materials/testUtils.js'
import { loadRoulettePools } from './pools.js'

const products = () => AppDataSource.getRepository(Product)

let reagentsCategory: ProductCategory
let otherCategory: ProductCategory

async function ensureCategory(slug: string): Promise<ProductCategory> {
  const repo = AppDataSource.getRepository(ProductCategory)
  const found = await repo.findOne({ where: { slug } })
  return found ?? repo.save(repo.create({ slug, name: slug }))
}

async function link(product: Product, category: ProductCategory): Promise<void> {
  await AppDataSource.query(
    'INSERT INTO product_category_links (product_id, category_id) VALUES ($1, $2)',
    [product.id, category.id],
  )
}

/** Реактив в категории `reagents`. */
async function seedReagent(
  slug: string,
  priceRub: number,
  patch: Partial<Product> = {},
): Promise<Product> {
  const p = await seedProduct(slug, priceRub)
  if (Object.keys(patch).length > 0) await products().update(p.id, patch as never)
  await link(p, reagentsCategory)
  return p
}

async function addImage(product: Product, url: string, sortOrder: number): Promise<void> {
  await AppDataSource.getRepository(ProductImage).save({
    productId: product.id,
    url,
    alt: url,
    sortOrder,
  })
}

const slugs = (list: { slug: string }[]) => list.map((p) => p.slug).sort()

describe('пулы рулетки из каталога', () => {
  beforeAll(async () => {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize()
  })
  afterAll(async () => {
    if (AppDataSource.isInitialized) await AppDataSource.destroy()
  })
  beforeEach(async () => {
    await resetMaterialTables()
    reagentsCategory = await ensureCategory('reagents')
    otherCategory = await ensureCategory('equipment')
  })

  it('реактив 119 ₽ — серый пул, 120 ₽ — зелёный', async () => {
    await seedReagent('r-119', 119)
    await seedReagent('r-120', 120)
    const pools = await loadRoulettePools(AppDataSource.manager)
    expect(slugs(pools.common)).toEqual(['r-119'])
    expect(slugs(pools.uncommon)).toEqual(['r-120'])
    expect(pools.rare).toEqual([])
    expect(pools.epic).toEqual([])
    expect(pools.legendary).toEqual([])
  })

  it('ни в один пул не попадают неподходящие товары', async () => {
    await seedReagent('ok', 100)
    await seedReagent('unpublished', 100, { isPublished: false })
    await seedReagent('oos', 100, { stockStatus: 'out_of_stock' })
    await seedReagent('preorder', 100, { stockStatus: 'preorder' })
    const deleted = await seedReagent('deleted', 100)
    await products().softDelete(deleted.id)
    await seedReagent('addon', 50, { isAddon: true })
    await seedReagent('tri-kisloti', 555)
    await seedReagent('rrr-bundle', 200, { sku: 'RRR' })
    await seedReagent('rrr1-bundle', 200, { sku: 'RRR1' })
    await seedReagent('mini-nabor', 555)
    const outside = await seedProduct('outside', 100)
    await link(outside, otherCategory)

    const pools = await loadRoulettePools(AppDataSource.manager)
    expect(slugs(pools.common)).toEqual(['ok'])
    expect(pools.uncommon).toEqual([])
    // R4: комплекты — только в редком пуле, и только раз
    expect(slugs(pools.rare)).toEqual(['mini-nabor', 'tri-kisloti'])
  })

  it('фиксированные пулы: только опубликованные, в наличии, не удалённые, не допы', async () => {
    await seedProduct('mini-nabor', 555)
    await seedProduct('tri-kisloti', 555)
    await seedProduct('himichka-30', 9000)
    await seedProduct('elektrohimichka', 7000)
    await seedProduct('bolshoi-nabor-dlya-oge', 8000)
    // выбывают
    await products().update({ slug: 'mini-nabor' }, { stockStatus: 'out_of_stock' })
    await products().update({ slug: 'elektrohimichka' }, { isPublished: false })
    await products().update({ slug: 'himichka-30' }, { isAddon: true })
    await products().softDelete({ slug: 'bolshoi-nabor-dlya-oge' })
    await seedProduct('other-product', 100)

    const pools = await loadRoulettePools(AppDataSource.manager)
    expect(slugs(pools.rare)).toEqual(['tri-kisloti'])
    expect(pools.epic).toEqual([])
    expect(pools.legendary).toEqual([])
    expect(pools.common).toEqual([])
    expect(pools.uncommon).toEqual([])
  })

  it('11.12.2026: ОВР, «Цветные реактивы» и «Мини-Химичка» в призы не попадают; эпик — три месяца платформы', async () => {
    // на проде комплекты лежат в категории reagents — в зелёный пул они попасть не должны
    await seedReagent('ovr-nabor', 666)
    await seedReagent('cvetnye-reaktivy', 777)
    await seedProduct('mini-himichka', 1649)
    await seedProduct('tri-kisloti', 555)
    const threeMonths = await seedProduct('learn-platform-3-months', 2970)
    await products().update(threeMonths.id, { isPublished: false })

    const pools = await loadRoulettePools(AppDataSource.manager)
    expect(slugs(pools.rare)).toEqual(['tri-kisloti'])
    expect(slugs(pools.epic)).toEqual(['learn-platform-3-months'])
    const all = [
      ...pools.common,
      ...pools.uncommon,
      ...pools.rare,
      ...pools.epic,
      ...pools.legendary,
    ]
    for (const slug of ['ovr-nabor', 'cvetnye-reaktivy', 'mini-himichka']) {
      expect(slugs(all)).not.toContain(slug)
    }
  })

  it('месяц платформы не опубликован, но в редком пуле; наличие и «не допа» проверяются', async () => {
    await seedProduct('tri-kisloti', 555)
    const learn = await seedProduct('learn-platform-month', 990)
    await products().update(learn.id, { isPublished: false })
    await addImage(learn, '/img/promo/learn-tablet-2.webp', 0)
    // чужой неопубликованный товар с другим слагом по-прежнему не проходит
    await products().update({ slug: 'tri-kisloti' }, { isPublished: false })

    let pools = await loadRoulettePools(AppDataSource.manager)
    expect(slugs(pools.rare)).toEqual(['learn-platform-month'])
    expect(pools.rare[0].imageUrl).toBe('/img/promo/learn-tablet-2.webp')

    await products().update(learn.id, { stockStatus: 'out_of_stock' })
    pools = await loadRoulettePools(AppDataSource.manager)
    expect(pools.rare).toEqual([])

    await products().update(learn.id, { stockStatus: 'in_stock', isAddon: true })
    pools = await loadRoulettePools(AppDataSource.manager)
    expect(pools.rare).toEqual([])
  })

  it('imageUrl — картинка с наименьшим sortOrder; поля товара переносятся', async () => {
    const p = await seedReagent('with-images', 90, { sku: 'WI1' })
    await addImage(p, '/img/second.jpg', 5)
    await addImage(p, '/img/first.jpg', 1)
    await seedReagent('no-images', 90)

    const pools = await loadRoulettePools(AppDataSource.manager)
    const withImages = pools.common.find((x) => x.slug === 'with-images')!
    expect(withImages).toMatchObject({
      id: p.id,
      name: 'with-images',
      sku: 'WI1',
      priceRub: 90,
      imageUrl: '/img/first.jpg',
    })
    expect(withImages.collage).toBeUndefined()
    const noImages = pools.common.find((x) => x.slug === 'no-images')!
    expect(noImages.imageUrl).toBeNull()
    expect(noImages.collage).toBeUndefined()
  })

  it('у комплекта без фото collage — до 4 картинок состава; с фото collage нет', async () => {
    await seedProduct('mini-nabor', 555)
    const comps = [
      'nabor-dlya-elektroliza',
      'hlorid-olova-ii',
      'mednaya-provoloka',
      'gidrosulfat-natriya',
    ]
    for (const [i, slug] of comps.entries()) {
      const c = await seedProduct(slug, 100)
      await addImage(c, `/img/${slug}-b.jpg`, 9)
      await addImage(c, `/img/${slug}.jpg`, i)
    }
    await seedProduct('tri-kisloti', 555)

    let pools = await loadRoulettePools(AppDataSource.manager)
    const mini = pools.rare.find((x) => x.slug === 'mini-nabor')!
    expect(mini.imageUrl).toBeNull()
    expect(mini.collage).toEqual(comps.map((s) => `/img/${s}.jpg`))
    const tri = pools.rare.find((x) => x.slug === 'tri-kisloti')!
    expect(tri.imageUrl).toBeNull()
    expect(tri.collage).toBeUndefined()

    // своё фото у комплекта — коллаж не нужен
    const miniProduct = await products().findOneByOrFail({ slug: 'mini-nabor' })
    await addImage(miniProduct, '/img/mini-own.jpg', 0)
    pools = await loadRoulettePools(AppDataSource.manager)
    const miniWithPhoto = pools.rare.find((x) => x.slug === 'mini-nabor')!
    expect(miniWithPhoto.imageUrl).toBe('/img/mini-own.jpg')
    expect(miniWithPhoto.collage).toBeUndefined()
  })

  // Ограничение коллажа 4 картинками (COLLAGE_MAX) сейчас не проверить: с 11.12.2026 в
  // пулах нет комплекта больше чем из 4 компонентов (ОВР и «Цветные» ушли из редкого).
  it('коллаж пропускает компоненты без фото', async () => {
    await seedProduct('mini-nabor', 555)
    const order = [
      'nabor-dlya-elektroliza',
      'hlorid-olova-ii',
      'mednaya-provoloka',
      'gidrosulfat-natriya',
    ]
    for (const slug of order) {
      const c = await seedProduct(slug, 100)
      if (slug !== 'hlorid-olova-ii') await addImage(c, `/img/${slug}.jpg`, 0)
    }
    const pools = await loadRoulettePools(AppDataSource.manager)
    const mini = pools.rare.find((x) => x.slug === 'mini-nabor')!
    expect(mini.collage).toEqual(
      ['nabor-dlya-elektroliza', 'mednaya-provoloka', 'gidrosulfat-natriya'].map(
        (s) => `/img/${s}.jpg`,
      ),
    )
  })

  it('легенда и бывший эпик «Мини-Химичка» в категории reagents не попадают в серый и зелёный пулы', async () => {
    await seedReagent('mini-himichka', 50)
    await seedReagent('himichka-30', 150)
    const pools = await loadRoulettePools(AppDataSource.manager)
    expect(pools.common).toEqual([])
    expect(pools.uncommon).toEqual([])
    expect(pools.epic).toEqual([])
    expect(slugs(pools.legendary)).toEqual(['himichka-30'])
  })

  it('реактив в двух категориях встречается в пуле один раз, пул отсортирован по слагу', async () => {
    const a = await seedReagent('b-reagent', 50)
    await link(a, otherCategory)
    await seedReagent('a-reagent', 60)
    const pools = await loadRoulettePools(AppDataSource.manager)
    expect(pools.common.map((p) => p.slug)).toEqual(['a-reagent', 'b-reagent'])
  })
})
