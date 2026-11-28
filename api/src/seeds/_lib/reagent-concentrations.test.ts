import 'reflect-metadata'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { AppDataSource } from '../../config/dataSource.js'
import { BlogPost } from '../../entities/BlogPost.js'
import { Page } from '../../entities/Page.js'
import { Product } from '../../entities/Product.js'
import { ProductCategory } from '../../entities/ProductCategory.js'
import { applyReagentConcentrations, fixConcentrations } from './reagent-concentrations.js'

const fix = (s: string, ownSlug?: string) => fixConcentrations(s, { ownSlug }).text

describe('fixConcentrations: тексты с прода → проценты этикеток', () => {
  it('название, мета-заголовок и «Готовый N% раствор …»', () => {
    expect(fix('Хлорид бария 3%, 35 мл')).toBe('Хлорид бария 5%, 35 мл')
    expect(fix('Купить сульфат железа (II) 5%, 35 мл | Железо сернокислое')).toBe(
      'Купить сульфат железа (II) 7%, 35 мл | Железо сернокислое',
    )
    expect(fix('Готовый 7% раствор гидроксида натрия (щёлочь), 65 мл')).toBe(
      'Готовый 10% раствор гидроксида натрия (щёлочь), 65 мл',
    )
    expect(fix('Готовый 5% раствор хлорида железа (III), объем 35 мл.')).toBe(
      'Готовый 7% раствор хлорида железа (III), объем 35 мл.',
    )
    expect(fix('<p>Раствор алюминия сульфата 5% объемом 35 мл</p>')).toBe(
      '<p>Раствор алюминия сульфата 7% объемом 35 мл</p>',
    )
  })

  it('упоминания других реактивов в тексте карточки, статье и составе набора', () => {
    expect(fix('обычно берут хлорид бария 3%, гидроксид натрия 7%, цинк в гранулах')).toBe(
      'обычно берут хлорид бария 5%, гидроксид натрия 10%, цинк в гранулах',
    )
    expect(
      fix('<a href="/product/sernaya-kislota">серная кислота 7%, 65 мл</a>, соляная кислота 10%'),
    ).toBe('<a href="/product/sernaya-kislota">серная кислота 10%, 65 мл</a>, соляная кислота 10%')
    expect(fix('<strong>CuSO<sub>4</sub></strong> — раствор сульфата меди 6%</li>')).toBe(
      '<strong>CuSO<sub>4</sub></strong> — раствор сульфата меди 5%</li>',
    )
    expect(fix('— раствор сульфата цинка 5%</li>')).toBe('— раствор сульфата цинка 7%</li>')
    expect(fix('<p>— Карбонат аммония 5%, 35 мл — 2 шт</p>')).toBe(
      '<p>— Карбонат аммония 7%, 35 мл — 2 шт</p>',
    )
  })

  it('«концентрация — N%» и «разбавлен до N%» — только в карточке самого реактива', () => {
    const own = 'По данным карточки товара, концентрация раствора — 7%, объём — 65 мл'
    expect(fix(own, 'sernaya-kislota')).toBe(
      'По данным карточки товара, концентрация раствора — 10%, объём — 65 мл',
    )
    expect(fix('Нет, раствор уже разбавлен до 7%.', 'sernaya-kislota')).toBe(
      'Нет, раствор уже разбавлен до 10%.',
    )
    expect(fix('Раствор готовый, концентрация 7%, объём 65 мл.', 'gidroksid-natriya')).toBe(
      'Раствор готовый, концентрация 10%, объём 65 мл.',
    )
    // В статьях и карточках не-реактивов (наборы) «концентрация 7%» может быть о чём угодно.
    expect(fix(own)).toBe(own)
    expect(fix(own, 'zapas-vseh-reaktivov')).toBe(own)
  })

  it('фраза прописью из статьи про серную кислоту', () => {
    expect(fix('в 100 граммах семипроцентного раствора около 7 граммов кислоты, остальное')).toBe(
      'в 100 граммах десятипроцентного раствора около 10 граммов кислоты, остальное',
    )
  })

  it('не трогает: верные проценты, чистоту вещества, «3-замещенный», чужие числа', () => {
    for (const s of [
      'Сульфат меди (II) 5%, 35 мл',
      'Нитрат серебра 1%, 35 мл',
      'Готовый 1% раствор нитрата серебра, 35 мл, квалификация ХЧ, чистота 99,9%.',
      'Фосфат калия 3-замещенный 5%, 35 мл',
      'Соляная кислота 10%, 65 мл',
      'Индикатор метилоранж 0,1%',
      'Скидка 7% на набор, серная кислота в комплекте',
      'Цинк в гранулах 4-4,5 г',
    ]) {
      expect(fix(s, 'sulfat-medi-ii')).toBe(s)
    }
  })

  it('отчёт о правке: реактив, было и стало, контекст', () => {
    const { changes } = fixConcentrations('Хлорид бария 3%, 35 мл')
    expect(changes).toEqual([
      { key: 'BaCl2', from: '3%', to: '5%', context: 'Хлорид бария 3%, 35 мл' },
    ])
  })

  it('идемпотентно', () => {
    const once = fix('Готовый 7% раствор серной кислоты; хлорид бария 3%', 'sernaya-kislota')
    expect(fixConcentrations(once, { ownSlug: 'sernaya-kislota' }).changes).toEqual([])
  })
})

describe('applyReagentConcentrations на настоящем Postgres', () => {
  beforeAll(async () => {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize()
  })
  afterAll(async () => {
    if (AppDataSource.isInitialized) await AppDataSource.destroy()
  })
  beforeEach(async () => {
    await AppDataSource.query(
      'TRUNCATE TABLE "products", "blog_posts", "pages", "product_categories" RESTART IDENTITY CASCADE',
    )
  })

  async function seed() {
    await AppDataSource.getRepository(Product).save([
      {
        slug: 'sernaya-kislota',
        name: 'Серная кислота 7%, 65 мл',
        priceRub: 119,
        shortDescription: 'Готовый 7% раствор серной кислоты, объем 65 мл.',
        metaTitle: 'Купить серную кислоту 7%, 65 мл',
        metaDescription: null,
        longDescriptionBlocks: [
          { type: 'paragraph', html: '<p>Концентрация раствора — 7%.</p>' },
          { type: 'faq', items: [{ question: 'Разбавлять?', answer: 'Нет, разбавлен до 7%.' }] },
        ] as never,
      },
      { slug: 'sulfat-medi-ii', name: 'Сульфат меди (II) 5%, 35 мл', priceRub: 99 },
    ])
    await AppDataSource.getRepository(BlogPost).save({
      slug: 'chernovik',
      title: 'Черновик',
      blocks: [{ type: 'paragraph', html: '<p>гидроксид натрия 7%, 65 мл</p>' }],
      isPublished: false,
    })
    await AppDataSource.getRepository(Page).save({
      slug: 'faq',
      title: 'FAQ',
      blocks: [{ type: 'paragraph', html: '<p>Без реактивов</p>' }],
    })
    await AppDataSource.getRepository(ProductCategory).save({
      slug: 'reagents',
      name: 'Реактивы',
      seoBlocks: [{ type: 'paragraph', html: '<p>серная кислота 7%, 65 мл</p>' }],
    })
  }

  it('правит товары, черновики статей и категории; не тронутое не пишет', async () => {
    await seed()
    const report = await applyReagentConcentrations(AppDataSource)

    expect(report.rows.map((r) => `${r.table}/${r.slug}`).sort()).toEqual([
      'blog_posts/chernovik',
      'product_categories/reagents',
      'products/sernaya-kislota',
    ])
    const p = await AppDataSource.getRepository(Product).findOneByOrFail({
      slug: 'sernaya-kislota',
    })
    expect(p.name).toBe('Серная кислота 10%, 65 мл')
    expect(p.shortDescription).toBe('Готовый 10% раствор серной кислоты, объем 65 мл.')
    expect(p.metaTitle).toBe('Купить серную кислоту 10%, 65 мл')
    expect(p.longDescriptionBlocks).toEqual([
      { type: 'paragraph', html: '<p>Концентрация раствора — 10%.</p>' },
      { type: 'faq', items: [{ question: 'Разбавлять?', answer: 'Нет, разбавлен до 10%.' }] },
    ])
    const post = await AppDataSource.getRepository(BlogPost).findOneByOrFail({ slug: 'chernovik' })
    expect(post.blocks).toEqual([{ type: 'paragraph', html: '<p>гидроксид натрия 10%, 65 мл</p>' }])
    const cat = await AppDataSource.getRepository(ProductCategory).findOneByOrFail({
      slug: 'reagents',
    })
    expect(cat.seoBlocks).toEqual([{ type: 'paragraph', html: '<p>серная кислота 10%, 65 мл</p>' }])
  })

  it('в отчёте прежние значения изменённых полей — для отката', async () => {
    await seed()
    const report = await applyReagentConcentrations(AppDataSource)
    const row = report.rows.find((r) => r.slug === 'sernaya-kislota')!
    expect(row.fields.sort()).toEqual(
      ['longDescriptionBlocks', 'metaTitle', 'name', 'shortDescription'].sort(),
    )
    expect(row.before.name).toBe('Серная кислота 7%, 65 мл')
    expect(row.changes.length).toBe(5)
  })

  it('--dry-run ничего не пишет', async () => {
    await seed()
    const report = await applyReagentConcentrations(AppDataSource, { dryRun: true })
    expect(report.rows).toHaveLength(3)
    const p = await AppDataSource.getRepository(Product).findOneByOrFail({
      slug: 'sernaya-kislota',
    })
    expect(p.name).toBe('Серная кислота 7%, 65 мл')
  })

  it('повторный запуск ничего не находит', async () => {
    await seed()
    await applyReagentConcentrations(AppDataSource)
    expect((await applyReagentConcentrations(AppDataSource)).rows).toEqual([])
  })
})
