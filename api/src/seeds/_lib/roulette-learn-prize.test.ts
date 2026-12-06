import 'reflect-metadata'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { findKidsPositioning } from '@ximi4ka-shop/shared/content/kidsPositioning'
import { AppDataSource } from '../../config/dataSource.js'
import { Product } from '../../entities/Product.js'
import { loadRoulettePools } from '../../lib/roulette/pools.js'
import {
  applyRouletteLearnPrize,
  LEARN_PRIZE_IMAGE_URL,
  LEARN_PRIZE_NAME,
  LEARN_PRIZE_SHORT_DESCRIPTION,
  LEARN_PRIZE_SLUG,
} from './roulette-learn-prize.js'

describe('тексты приза «Месяц платформы»', () => {
  it('без детского позиционирования', () => {
    expect(findKidsPositioning(LEARN_PRIZE_NAME, 'meta')).toEqual([])
    expect(findKidsPositioning(LEARN_PRIZE_SHORT_DESCRIPTION, 'meta')).toEqual([])
  })
})

describe('applyRouletteLearnPrize на настоящем Postgres', () => {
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

  const load = () =>
    AppDataSource.getRepository(Product).findOne({
      where: { slug: LEARN_PRIZE_SLUG },
      relations: { images: true, categories: true },
    })

  it('создаёт неопубликованный нефизический товар с картинкой — и он попадает в редкий пул', async () => {
    const report = await applyRouletteLearnPrize(AppDataSource)
    expect(report).toMatchObject({ action: 'created', isPublished: false, stockStatus: 'in_stock' })

    const p = await load()
    expect(p).not.toBeNull()
    expect(report.productId).toBe(p!.id)
    expect(p).toMatchObject({
      name: 'Месяц полного доступа к обучающей платформе',
      sku: 'LEARN1M',
      priceRub: 990,
      compareAtPriceRub: null,
      isPublished: false,
      stockStatus: 'in_stock',
      isAddon: false,
      weightG: 0,
      looseUnits: 0,
      shipBoxes: [],
      shortDescription: LEARN_PRIZE_SHORT_DESCRIPTION,
    })
    expect(p!.categories).toEqual([])
    expect(p!.images.map((i) => [i.url, i.alt])).toEqual([
      [LEARN_PRIZE_IMAGE_URL, LEARN_PRIZE_NAME],
    ])

    const pools = await loadRoulettePools(AppDataSource.manager)
    expect(pools.rare.map((x) => [x.slug, x.imageUrl])).toEqual([
      [LEARN_PRIZE_SLUG, LEARN_PRIZE_IMAGE_URL],
    ])
  })

  it('dry-run ничего не пишет', async () => {
    const dry = await applyRouletteLearnPrize(AppDataSource, { dryRun: true })
    expect(dry).toMatchObject({ action: 'created', dryRun: true, productId: null })
    expect(await load()).toBeNull()
  })

  it('повторный запуск — exists, существующий товар не трогает', async () => {
    await applyRouletteLearnPrize(AppDataSource)
    await AppDataSource.getRepository(Product).update(
      { slug: LEARN_PRIZE_SLUG },
      { priceRub: 1490, stockStatus: 'out_of_stock' },
    )

    const again = await applyRouletteLearnPrize(AppDataSource)
    expect(again).toMatchObject({ action: 'exists', stockStatus: 'out_of_stock' })
    const p = await load()
    expect(p!.priceRub).toBe(1490)
    expect(p!.images).toHaveLength(1)
  })

  it('удалённый товар не воскрешает', async () => {
    await applyRouletteLearnPrize(AppDataSource)
    await AppDataSource.getRepository(Product).softDelete({ slug: LEARN_PRIZE_SLUG })
    await expect(applyRouletteLearnPrize(AppDataSource)).rejects.toThrow(/удалён/)
  })
})
