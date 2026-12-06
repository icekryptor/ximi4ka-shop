import 'reflect-metadata'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { AppDataSource } from '../../config/dataSource.js'
import { Product } from '../../entities/Product.js'
import { applyNewYearPrices, NEW_YEAR_PRICES } from './new-year-prices.js'

describe('цены новогодней распродажи', () => {
  it('цены владельца от 07.12.2026', () => {
    expect(NEW_YEAR_PRICES).toEqual({
      'himichka-30': 2990,
      elektrohimichka: 2900,
      'bolshoi-nabor-dlya-oge': 3440,
      'mini-himichka': 1649,
      'all-4-kits': 8880,
      'himichka-elektro-oge': 7770,
      'himichka-i-elektrohimichka': 5599,
      'vse-tri-nabora': 6660,
      'zapas-reaktivov-1': 3990,
      'zapas-vseh-reaktivov': 7700,
    })
  })
})

describe('applyNewYearPrices на настоящем Postgres', () => {
  const repo = () => AppDataSource.getRepository(Product)

  beforeAll(async () => {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize()
  })
  afterAll(async () => {
    if (AppDataSource.isInitialized) await AppDataSource.destroy()
  })
  beforeEach(async () => {
    await AppDataSource.query('TRUNCATE TABLE "products" RESTART IDENTITY CASCADE')
  })

  async function seedAll(price = 1000) {
    for (const slug of Object.keys(NEW_YEAR_PRICES)) {
      await repo().save({ slug, name: `Товар ${slug}`, priceRub: price, compareAtPriceRub: null })
    }
  }

  it('ставит цены владельца, зачёркнутые не трогает, отчёт хранит прежние', async () => {
    await seedAll()
    await repo().update({ slug: 'himichka-30' }, { compareAtPriceRub: 3500 })
    const report = await applyNewYearPrices(AppDataSource)
    for (const [slug, price] of Object.entries(NEW_YEAR_PRICES)) {
      expect((await repo().findOneByOrFail({ slug })).priceRub).toBe(price)
    }
    expect((await repo().findOneByOrFail({ slug: 'himichka-30' })).compareAtPriceRub).toBe(3500)
    expect(report.prices.find((c) => c.slug === 'all-4-kits')).toEqual({
      slug: 'all-4-kits',
      name: 'Товар all-4-kits',
      from: 1000,
      to: 8880,
      unchanged: false,
    })
  })

  it('--dry-run ничего не пишет', async () => {
    await seedAll()
    const report = await applyNewYearPrices(AppDataSource, { dryRun: true })
    expect(report.dryRun).toBe(true)
    expect((await repo().findOneByOrFail({ slug: 'himichka-30' })).priceRub).toBe(1000)
  })

  it('повторный запуск ничего не меняет и помечает цены как unchanged', async () => {
    await seedAll()
    await applyNewYearPrices(AppDataSource)
    const again = await applyNewYearPrices(AppDataSource)
    expect(again.prices.every((c) => c.unchanged)).toBe(true)
  })

  it('нет товара — ошибка до любой записи', async () => {
    await seedAll()
    await repo().delete({ slug: 'vse-tri-nabora' })
    await expect(applyNewYearPrices(AppDataSource)).rejects.toThrow(/vse-tri-nabora/)
    expect((await repo().findOneByOrFail({ slug: 'himichka-30' })).priceRub).toBe(1000)
  })
})
