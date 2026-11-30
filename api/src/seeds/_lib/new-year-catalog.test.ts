import 'reflect-metadata'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { findKidsPositioning } from '@ximi4ka-shop/shared/content/kidsPositioning'
import { AppDataSource } from '../../config/dataSource.js'
import { Product } from '../../entities/Product.js'
import { ProductCategory } from '../../entities/ProductCategory.js'
import { applyNewYearCatalog } from './new-year-catalog.js'

const NEW_SLUGS = [
  'mednaya-provoloka',
  'rastvor-iodata-kaliya',
  'mini-nabor',
  'ovr-nabor',
  'cvetnye-reaktivy',
  'otkrytka',
  'podarochnaya-upakovka',
]

// slug, вес, места, minBox — компоненты комплектов и аналоги новых реактивов.
const FIXTURE: [slug: string, weightG: number, looseUnits: number, minBox: string | null][] = [
  ['nabor-dlya-elektroliza', 250, 2, 'medium'],
  ['hlorid-olova-ii', 60, 1, null],
  ['gidrosulfat-natriya', 40, 1, null],
  ['permanganat-kaliya', 50, 1, null],
  ['dihromat-kaliya', 55, 1, null],
  ['perekis-vodoroda', 70, 1, null],
  ['iodid-kaliya', 45, 1, null],
  ['tiosulfat-natriya', 48, 1, null],
  ['sulfat-medi-ii', 52, 1, null],
  ['sulfat-zheleza-ii', 53, 1, null],
  ['sulfat-kobalta', 54, 1, null],
  ['nitrat-nikelya', 56, 1, null],
  ['gidroksid-natriya', 65, 1, null],
]

describe('applyNewYearCatalog на настоящем Postgres', () => {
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

  async function seedCatalog(opts: { skip?: string[] } = {}) {
    const cat = await AppDataSource.getRepository(ProductCategory).save({
      slug: 'reagents',
      name: 'Реактивы',
    })
    const repo = AppDataSource.getRepository(Product)
    for (const [slug, weightG, looseUnits, minBox] of FIXTURE) {
      if (opts.skip?.includes(slug)) continue
      const p = await repo.save({
        slug,
        name: `Имя ${slug}`,
        priceRub: 100,
        weightG,
        looseUnits,
        minBox: minBox as 'medium' | null,
        sortOrder: slug === 'gidrosulfat-natriya' ? 7 : 1,
        isPublished: true,
      })
      await AppDataSource.createQueryBuilder()
        .relation(ProductCategory, 'products')
        .of(cat)
        .add(p.id)
    }
    const tri = await repo.save({
      slug: 'tri-kisloti',
      sku: 'HHH',
      name: 'Три кислоты',
      priceRub: 690,
      compareAtPriceRub: 700,
      looseUnits: 3,
      sortOrder: 55,
      isPublished: true,
    })
    await AppDataSource.createQueryBuilder()
      .relation(ProductCategory, 'products')
      .of(cat)
      .add(tri.id)
  }

  const loadOne = (slug: string) =>
    AppDataSource.getRepository(Product).findOne({
      where: { slug },
      relations: { categories: true },
      withDeleted: true,
    })

  async function bySlug(slugs: string[]) {
    const out: [string | null, number, boolean, string[]][] = []
    for (const s of slugs) {
      const p = await loadOne(s)
      expect(p, s).not.toBeNull()
      out.push([p!.sku, p!.priceRub, p!.isAddon, p!.categories.map((c) => c.slug)])
    }
    return out
  }

  const price = async (slug: string) => {
    const p = await loadOne(slug)
    return { priceRub: p!.priceRub, compareAtPriceRub: p!.compareAtPriceRub }
  }

  const count = () => AppDataSource.getRepository(Product).count({ withDeleted: true })

  it('создаёт семь товаров по таблице и ставит «Трём кислотам» 555', async () => {
    await seedCatalog()
    await applyNewYearCatalog(AppDataSource, { publish: true })
    expect(await bySlug(NEW_SLUGS)).toEqual([
      ['CUWIRE', 69, false, ['reagents']],
      ['KIO3-SOL', 209, false, ['reagents']],
      ['MINI26', 555, false, ['reagents']],
      ['OVR26', 666, false, ['reagents']],
      ['CVET26', 777, false, ['reagents']],
      ['CARD26', 50, true, []],
      ['WRAP26', 200, true, []],
    ])
    expect(await price('tri-kisloti')).toEqual({ priceRub: 555, compareAtPriceRub: null })
    const mini = await loadOne('mini-nabor')
    expect(mini).toMatchObject({
      stockStatus: 'in_stock',
      isPublished: true,
      ycpEnabled: false,
      sortOrder: 55,
      shipBoxes: [],
    })
    expect(mini!.shortDescription).toBe(
      'Комплект: Набор для электролиза, Хлорид олова (II), Медная проволока, Гидросульфат натрия',
    )
    const wire = await loadOne('mednaya-provoloka')
    expect(wire).toMatchObject({ sortOrder: 7, shortDescription: null, longDescriptionBlocks: [] })
    expect((await loadOne('otkrytka'))!.shortDescription).toBe(
      'Напечатаем ваш текст на открытке и вложим в посылку',
    )
    expect((await loadOne('podarochnaya-upakovka'))!.shortDescription).toBe(
      'Упакуем заказ в подарочную упаковку',
    )
  })

  it('вес и места комплекта — сумма состава; проволока — как гидросульфат', async () => {
    await seedCatalog()
    await applyNewYearCatalog(AppDataSource, { publish: true })
    const wire = await loadOne('mednaya-provoloka')
    expect(wire).toMatchObject({ weightG: 40, looseUnits: 1 })
    expect(await loadOne('rastvor-iodata-kaliya')).toMatchObject({ weightG: 65, looseUnits: 1 })
    // mini-nabor: электролиз 250 + олово 60 + проволока 40 + гидросульфат 40
    expect(await loadOne('mini-nabor')).toMatchObject({
      weightG: 390,
      looseUnits: 5,
      minBox: 'medium',
      shipBoxes: [],
    })
    // ovr-nabor: 50 + 55 + 70 + 45 + раствор иодата 65 + 48
    expect(await loadOne('ovr-nabor')).toMatchObject({ weightG: 333, looseUnits: 6, minBox: null })
    // cvetnye-reaktivy: 52 + 53 + 55 + 54 + 56 + 65
    expect(await loadOne('cvetnye-reaktivy')).toMatchObject({ weightG: 335, looseUnits: 6 })
    const blocks = (await loadOne('ovr-nabor'))!.longDescriptionBlocks as { html: string }[]
    expect(blocks).toHaveLength(1)
    expect(blocks[0]!.html).toContain('<h3>Состав</h3>')
    expect(blocks[0]!.html).toContain('<li>Имя permanganat-kaliya</li>')
    expect(blocks[0]!.html).toContain('<li>Раствор иодата калия</li>')
  })

  it('открытка 20 г, упаковка 150 г, без коробок', async () => {
    await seedCatalog()
    await applyNewYearCatalog(AppDataSource)
    for (const [slug, weightG] of [
      ['otkrytka', 20],
      ['podarochnaya-upakovka', 150],
    ] as const) {
      expect(await loadOne(slug)).toMatchObject({
        weightG,
        shipBoxes: [],
        looseUnits: 1,
        minBox: null,
        stockStatus: 'in_stock',
        ycpEnabled: false,
        isAddon: true,
      })
    }
  })

  it('повтор: дублей нет, правки админки целы, цены снова по спеке', async () => {
    await seedCatalog()
    await applyNewYearCatalog(AppDataSource, { publish: true })
    const total = await count()
    await AppDataSource.getRepository(Product).update(
      { slug: 'mini-nabor' },
      { name: 'Мини-набор (правка)', stockStatus: 'out_of_stock', priceRub: 999 },
    )
    await AppDataSource.getRepository(Product).update(
      { slug: 'tri-kisloti' },
      { priceRub: 800, compareAtPriceRub: 900 },
    )
    await AppDataSource.getRepository(Product).update({ slug: 'otkrytka' }, { isAddon: false })
    const report = await applyNewYearCatalog(AppDataSource, { publish: true })
    expect(report.created).toEqual([])
    expect(await count()).toBe(total)
    expect(await loadOne('mini-nabor')).toMatchObject({
      name: 'Мини-набор (правка)',
      stockStatus: 'out_of_stock',
      priceRub: 555,
    })
    expect(await price('tri-kisloti')).toEqual({ priceRub: 555, compareAtPriceRub: null })
    expect((await loadOne('otkrytka'))!.isAddon).toBe(true)
    // третий запуск — полный no-op
    const third = await applyNewYearCatalog(AppDataSource, { publish: true })
    expect(third.created).toEqual([])
    expect(third.priceChanges).toEqual([])
  })

  it('без --publish товары скрыты', async () => {
    await seedCatalog()
    const report = await applyNewYearCatalog(AppDataSource)
    expect(report.created).toHaveLength(7)
    expect(report.created.every((c) => c.isPublished === false)).toBe(true)
    for (const slug of NEW_SLUGS) expect((await loadOne(slug))!.isPublished).toBe(false)
  })

  it('dry-run ничего не пишет, но считает веса комплектов с виртуальными реактивами', async () => {
    await seedCatalog()
    const report = await applyNewYearCatalog(AppDataSource, { dryRun: true, publish: true })
    expect(report.dryRun).toBe(true)
    expect(report.created.map((c) => c.slug)).toEqual(NEW_SLUGS)
    expect(report.created.find((c) => c.slug === 'mini-nabor')).toMatchObject({
      weightG: 390,
      looseUnits: 5,
      isPublished: true,
    })
    expect(report.priceChanges).toEqual([
      { slug: 'tri-kisloti', from: 690, to: 555, compareAtFrom: 700, compareAtTo: null },
    ])
    for (const slug of NEW_SLUGS) expect(await loadOne(slug)).toBeNull()
    expect(await price('tri-kisloti')).toEqual({ priceRub: 690, compareAtPriceRub: 700 })
  })

  it('нет компонента — ошибка, в базе ничего нового', async () => {
    await seedCatalog({ skip: ['sulfat-kobalta'] })
    const before = await count()
    await expect(applyNewYearCatalog(AppDataSource, { publish: true })).rejects.toThrow(
      /sulfat-kobalta/,
    )
    expect(await count()).toBe(before)
    expect(await loadOne('mednaya-provoloka')).toBeNull()
    expect(await price('tri-kisloti')).toEqual({ priceRub: 690, compareAtPriceRub: 700 })
  })

  it('нет категории reagents — ошибка', async () => {
    await seedCatalog()
    await AppDataSource.query('TRUNCATE TABLE "product_categories" RESTART IDENTITY CASCADE')
    await expect(applyNewYearCatalog(AppDataSource)).rejects.toThrow(/reagents/)
    expect(await loadOne('mini-nabor')).toBeNull()
  })

  it('мягко удалённый слаг — ошибка, ничего не записано', async () => {
    await seedCatalog()
    await applyNewYearCatalog(AppDataSource)
    await AppDataSource.getRepository(Product).softDelete({ slug: 'otkrytka' })
    await AppDataSource.getRepository(Product).update({ slug: 'tri-kisloti' }, { priceRub: 690 })
    await expect(applyNewYearCatalog(AppDataSource)).rejects.toThrow(/otkrytka/)
    expect((await price('tri-kisloti')).priceRub).toBe(690)
  })

  it('тексты сида проходят проверку 14+', async () => {
    await seedCatalog()
    await applyNewYearCatalog(AppDataSource, { publish: true })
    for (const slug of NEW_SLUGS) {
      const p = await loadOne(slug)
      const text = [
        p!.name,
        p!.shortDescription ?? '',
        JSON.stringify(p!.longDescriptionBlocks),
      ].join(' ')
      expect(findKidsPositioning(text), slug).toEqual([])
    }
  })
})
