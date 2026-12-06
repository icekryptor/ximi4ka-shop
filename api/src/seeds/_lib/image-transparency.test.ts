import 'reflect-metadata'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { AppDataSource } from '../../config/dataSource.js'
import { Product } from '../../entities/Product.js'
import { ProductImage } from '../../entities/ProductImage.js'
import { backfillImageTransparency } from './image-transparency.js'

describe('backfillImageTransparency на настоящем Postgres', () => {
  let base: string
  beforeAll(async () => {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize()
    base = await mkdtemp(path.join(tmpdir(), 'uploads-'))
    await mkdir(path.join(base, '2026', '12'), { recursive: true })
    const box = await sharp({
      create: { width: 120, height: 120, channels: 4, background: '#ff3399' },
    })
      .png()
      .toBuffer()
    await writeFile(
      path.join(base, '2026', '12', 'cut.png'),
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
      path.join(base, '2026', '12', 'bg.png'),
      await sharp({ create: { width: 200, height: 200, channels: 4, background: '#7744cc' } })
        .png()
        .toBuffer(),
    )
  })
  afterAll(async () => {
    await rm(base, { recursive: true, force: true })
    if (AppDataSource.isInitialized) await AppDataSource.destroy()
  })
  beforeEach(async () => {
    await AppDataSource.query('TRUNCATE TABLE "products" RESTART IDENTITY CASCADE')
  })

  async function seed(images: { url: string; transparent: boolean | null }[]) {
    const p = await AppDataSource.getRepository(Product).save({
      slug: 'all-4-kits',
      name: 'Все четыре набора!',
      priceRub: 9990,
      isPublished: true,
    })
    await AppDataSource.getRepository(ProductImage).insert(
      images.map((img, i) => ({ productId: p.id, alt: '', sortOrder: i, ...img })),
    )
  }
  const stored = async () =>
    (await AppDataSource.getRepository(ProductImage).find({ order: { sortOrder: 'ASC' } })).map(
      (i) => i.transparent,
    )

  it('проверяет только непроверенные фото и пишет результат', async () => {
    await seed([
      { url: '/uploads/2026/12/cut.png', transparent: null },
      { url: '/uploads/2026/12/bg.png', transparent: null },
      { url: '/uploads/2026/12/missing.png', transparent: null },
      // уже проверено — не трогаем, даже если файл говорит иное
      { url: '/uploads/2026/12/cut.png', transparent: false },
    ])

    const report = await backfillImageTransparency(AppDataSource, { baseDir: base })
    expect(report.map((r) => [r.slug, r.url, r.transparent])).toEqual([
      ['all-4-kits', '/uploads/2026/12/cut.png', true],
      ['all-4-kits', '/uploads/2026/12/bg.png', false],
      ['all-4-kits', '/uploads/2026/12/missing.png', null],
    ])
    expect(await stored()).toEqual([true, false, null, false])
  })

  it('--all пересчитывает и проверенные; --dry-run ничего не пишет', async () => {
    await seed([{ url: '/uploads/2026/12/cut.png', transparent: false }])

    const dry = await backfillImageTransparency(AppDataSource, {
      baseDir: base,
      all: true,
      dryRun: true,
    })
    expect(dry.map((r) => r.transparent)).toEqual([true])
    expect(await stored()).toEqual([false])

    await backfillImageTransparency(AppDataSource, { baseDir: base, all: true })
    expect(await stored()).toEqual([true])
  })
})
