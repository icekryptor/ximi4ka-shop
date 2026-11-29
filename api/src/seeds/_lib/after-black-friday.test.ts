import 'reflect-metadata'
import { existsSync } from 'node:fs'
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { AppDataSource } from '../../config/dataSource.js'
import { Product } from '../../entities/Product.js'
import { ProductImage } from '../../entities/ProductImage.js'
import {
  applyAfterBlackFriday,
  COMPOSED_COVER_SLUGS,
  COVER_SLUGS,
  coverFileName,
  KIT_COVERS_DIR,
  PRICES,
} from './after-black-friday.js'

describe('данные отката «Чёрной пятницы»', () => {
  it('цены владельца от 30.11.2026', () => {
    expect(PRICES).toEqual({
      'himichka-30': 3299,
      elektrohimichka: 3199,
      'mini-himichka': 1699,
      'bolshoi-nabor-dlya-oge': 3690,
      'himichka-i-elektrohimichka': 5990,
      'vse-tri-nabora': 6990,
      'himichka-elektro-oge': 8400,
      'all-4-kits': 9990,
      'zapas-reaktivov-1': 4400,
      'zapas-vseh-reaktivov': 8400,
    })
  })

  it('для каждой обложки в репозитории лежит webp, лишних файлов нет', async () => {
    const files = (await readdir(KIT_COVERS_DIR)).filter((f) => f.endsWith('.webp')).sort()
    expect(files).toEqual(COVER_SLUGS.map((s) => `${s}.webp`).sort())
  })

  it('имя файла в uploads зависит от содержимого', () => {
    const a = coverFileName('himichka-30', Buffer.from('one'))
    expect(a).toMatch(/^himichka-30-[0-9a-f]{8}\.webp$/)
    expect(coverFileName('himichka-30', Buffer.from('two'))).not.toBe(a)
  })
})

describe('applyAfterBlackFriday на настоящем Postgres', () => {
  let uploadsDir: string
  const repo = () => AppDataSource.getRepository(Product)
  const images = () => AppDataSource.getRepository(ProductImage)
  const old = (slug: string) => `/uploads/tilda/${slug}.png`

  beforeAll(async () => {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize()
  })
  afterAll(async () => {
    if (AppDataSource.isInitialized) await AppDataSource.destroy()
  })
  beforeEach(async () => {
    await AppDataSource.query('TRUNCATE TABLE "products" RESTART IDENTITY CASCADE')
    uploadsDir = await mkdtemp(path.join(os.tmpdir(), 'after-bf-'))
  })
  afterEach(async () => {
    await rm(uploadsDir, { recursive: true, force: true })
  })

  // Как на проде: акционные цены с зачёркнутыми, у наборов по два фото,
  // у комбо ОГЭ — главные фото трёх наборов, og_image = первое из них.
  async function seedAll() {
    for (const slug of Object.keys(PRICES)) {
      if ((COMPOSED_COVER_SLUGS as readonly string[]).includes(slug)) continue
      const p = await repo().save({
        slug,
        name: `Товар ${slug}`,
        priceRub: 1000,
        compareAtPriceRub: 5000,
      })
      await images().insert([
        { productId: p.id, url: old(slug), alt: `Товар ${slug}`, sortOrder: 0 },
        { productId: p.id, url: `/uploads/tilda/${slug}-2.png`, alt: 'второе', sortOrder: 1 },
      ])
    }
    const heo = await repo().save({
      slug: 'himichka-elektro-oge',
      name: 'Химичка 3.0 + Электро + ОГЭ',
      priceRub: 7777,
      compareAtPriceRub: 9288,
      ogImage: old('himichka-30'),
    })
    await images().insert(
      ['himichka-30', 'elektrohimichka', 'bolshoi-nabor-dlya-oge'].map((s, i) => ({
        productId: heo.id,
        url: old(s),
        alt: s,
        sortOrder: i,
      })),
    )
  }

  async function bySlug(slug: string) {
    const p = await repo().findOneOrFail({ where: { slug }, relations: { images: true } })
    return { ...p, images: [...p.images].sort((a, b) => a.sortOrder - b.sortOrder) }
  }

  it('ставит цены владельца и убирает зачёркнутые', async () => {
    await seedAll()
    const report = await applyAfterBlackFriday(AppDataSource, { uploadsDir })
    for (const [slug, price] of Object.entries(PRICES)) {
      const p = await bySlug(slug)
      expect(p.priceRub).toBe(price)
      expect(p.compareAtPriceRub).toBeNull()
    }
    expect(report.prices.find((c) => c.slug === 'himichka-elektro-oge')).toEqual({
      slug: 'himichka-elektro-oge',
      from: 7777,
      to: 8400,
      compareAtFrom: 9288,
      compareAtTo: null,
    })
  })

  it('меняет главное фото наборов и комбо, остальные фото не трогает, файл кладёт в uploads/kits', async () => {
    await seedAll()
    await applyAfterBlackFriday(AppDataSource, { uploadsDir })
    const p = await bySlug('all-4-kits')
    expect(p.images).toHaveLength(2)
    expect(p.images[0].url).toMatch(/^\/uploads\/kits\/all-4-kits-[0-9a-f]{8}\.webp$/)
    expect(p.images[0].alt).toBe('Товар all-4-kits')
    expect(p.images[1].url).toBe('/uploads/tilda/all-4-kits-2.png')

    const onDisk = path.join(uploadsDir, p.images[0].url.replace('/uploads/', ''))
    const source = await readFile(path.join(KIT_COVERS_DIR, 'all-4-kits.webp'))
    expect(await readFile(onDisk)).toEqual(source)
    expect(await readdir(path.join(uploadsDir, 'kits'))).toHaveLength(COVER_SLUGS.length)
  })

  it('у реактивов фото не меняется — только цена', async () => {
    await seedAll()
    await applyAfterBlackFriday(AppDataSource, { uploadsDir })
    expect((await bySlug('zapas-vseh-reaktivov')).images[0].url).toBe(old('zapas-vseh-reaktivov'))
  })

  it('комбо ОГЭ получает новые обложки трёх наборов и новый og_image', async () => {
    await seedAll()
    await applyAfterBlackFriday(AppDataSource, { uploadsDir })
    const heo = await bySlug('himichka-elektro-oge')
    const mains = await Promise.all(
      ['himichka-30', 'elektrohimichka', 'bolshoi-nabor-dlya-oge'].map(
        async (s) => (await bySlug(s)).images[0].url,
      ),
    )
    expect(heo.images.map((i) => i.url)).toEqual(mains)
    expect(heo.ogImage).toBe(mains[0])
  })

  it('идемпотентен: повторный запуск даёт то же состояние', async () => {
    await seedAll()
    await applyAfterBlackFriday(AppDataSource, { uploadsDir })
    const first = await bySlug('himichka-elektro-oge')
    await applyAfterBlackFriday(AppDataSource, { uploadsDir })
    expect(await bySlug('himichka-elektro-oge')).toEqual({ ...first, updatedAt: expect.any(Date) })
    expect(await readdir(path.join(uploadsDir, 'kits'))).toHaveLength(COVER_SLUGS.length)
  })

  it('--dry-run ничего не пишет ни в БД, ни на диск', async () => {
    await seedAll()
    const report = await applyAfterBlackFriday(AppDataSource, { uploadsDir, dryRun: true })
    expect(report.images).toHaveLength(COVER_SLUGS.length + 3)
    expect(report.ogImages).toHaveLength(1)
    const p = await bySlug('himichka-30')
    expect(p.priceRub).toBe(1000)
    expect(p.compareAtPriceRub).toBe(5000)
    expect(p.images[0].url).toBe(old('himichka-30'))
    expect(existsSync(path.join(uploadsDir, 'kits'))).toBe(false)
  })

  it('нет товара в БД — падает целиком, ничего не записано', async () => {
    await seedAll()
    await repo().delete({ slug: 'zapas-reaktivov-1' })
    await expect(applyAfterBlackFriday(AppDataSource, { uploadsDir })).rejects.toThrow(
      /zapas-reaktivov-1/,
    )
    expect((await bySlug('himichka-30')).priceRub).toBe(1000)
    expect(existsSync(path.join(uploadsDir, 'kits'))).toBe(false)
  })
})
