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
  applyReagentRenders,
  REAGENT_RENDERS,
  REAGENT_RENDERS_DIR,
  renderFileName,
} from './reagent-renders.js'

describe('данные рендеров реактивов', () => {
  it('25 рендеров, слаги без повторов', () => {
    expect(REAGENT_RENDERS).toHaveLength(25)
    expect(new Set(REAGENT_RENDERS.map((r) => r.slug)).size).toBe(25)
  })

  it('для каждого слага в репозитории лежит webp, лишних файлов нет', async () => {
    const files = (await readdir(REAGENT_RENDERS_DIR)).filter((f) => f.endsWith('.webp')).sort()
    expect(files).toEqual(REAGENT_RENDERS.map((r) => `${r.slug}.webp`).sort())
  })

  it('имя файла в uploads зависит от содержимого: новый рендер — новый адрес, старый кеш не мешает', () => {
    const a = renderFileName('nitrat-serebra', Buffer.from('one'))
    const b = renderFileName('nitrat-serebra', Buffer.from('two'))
    expect(a).toMatch(/^nitrat-serebra-[0-9a-f]{8}\.webp$/)
    expect(a).not.toBe(b)
    expect(renderFileName('nitrat-serebra', Buffer.from('one'))).toBe(a)
  })
})

describe('applyReagentRenders на настоящем Postgres', () => {
  let uploadsDir: string
  const repo = () => AppDataSource.getRepository(Product)
  const images = () => AppDataSource.getRepository(ProductImage)

  beforeAll(async () => {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize()
  })
  afterAll(async () => {
    if (AppDataSource.isInitialized) await AppDataSource.destroy()
  })
  beforeEach(async () => {
    await AppDataSource.query('TRUNCATE TABLE "products" RESTART IDENTITY CASCADE')
    uploadsDir = await mkdtemp(path.join(os.tmpdir(), 'reagent-renders-'))
  })
  afterEach(async () => {
    await rm(uploadsDir, { recursive: true, force: true })
  })

  async function seedAll() {
    for (const [i, r] of REAGENT_RENDERS.entries()) {
      const p = await repo().save({ slug: r.slug, name: `Реактив ${i}`, priceRub: 100 })
      await images().insert([
        { productId: p.id, url: `/uploads/tilda/${r.slug}.png`, alt: `Реактив ${i}`, sortOrder: 1 },
        { productId: p.id, url: `/uploads/tilda/${r.slug}-2.png`, alt: 'второе', sortOrder: 2 },
      ])
    }
  }

  async function imagesOf(slug: string) {
    const p = await repo().findOneOrFail({ where: { slug }, relations: { images: true } })
    return [...p.images].sort((a, b) => a.sortOrder - b.sortOrder)
  }

  it('заменяет главное фото, остальные фото не трогает, файл копирует в uploads/reagents', async () => {
    await seedAll()
    const report = await applyReagentRenders(AppDataSource, { uploadsDir })

    expect(report.updated).toHaveLength(25)
    const imgs = await imagesOf('nitrat-serebra')
    expect(imgs).toHaveLength(2)
    expect(imgs[0].url).toMatch(/^\/uploads\/reagents\/nitrat-serebra-[0-9a-f]{8}\.webp$/)
    expect(imgs[0].alt).toBe('Реактив 0')
    expect(imgs[0].sortOrder).toBe(1)
    expect(imgs[1].url).toBe('/uploads/tilda/nitrat-serebra-2.png')

    const onDisk = path.join(uploadsDir, imgs[0].url.replace('/uploads/', ''))
    const source = await readFile(path.join(REAGENT_RENDERS_DIR, 'nitrat-serebra.webp'))
    expect(await readFile(onDisk)).toEqual(source)
  })

  it('печатает прежние фото для отката', async () => {
    await seedAll()
    const report = await applyReagentRenders(AppDataSource, { uploadsDir })
    const entry = report.updated.find((u) => u.slug === 'hlorid-bariya')
    expect(entry?.before).toEqual({
      url: '/uploads/tilda/hlorid-bariya.png',
      alt: 'Реактив 2',
      sortOrder: 1,
    })
    expect(entry?.after).toMatch(/^\/uploads\/reagents\/hlorid-bariya-[0-9a-f]{8}\.webp$/)
  })

  it('идемпотентен: повторный запуск даёт то же состояние и не плодит файлы', async () => {
    await seedAll()
    await applyReagentRenders(AppDataSource, { uploadsDir })
    const first = await imagesOf('sulfat-kobalta')
    await applyReagentRenders(AppDataSource, { uploadsDir })
    expect(await imagesOf('sulfat-kobalta')).toEqual(first)
    expect(await readdir(path.join(uploadsDir, 'reagents'))).toHaveLength(25)
  })

  it('товар без фото получает рендер первой картинкой', async () => {
    await seedAll()
    const p = await repo().findOneOrFail({ where: { slug: 'fenolftalein' } })
    await images().delete({ productId: p.id })
    await applyReagentRenders(AppDataSource, { uploadsDir })
    const imgs = await imagesOf('fenolftalein')
    expect(imgs).toHaveLength(1)
    expect(imgs[0].alt).toBe(p.name)
    expect(imgs[0].sortOrder).toBe(1)
  })

  it('--dry-run ничего не пишет ни в БД, ни на диск', async () => {
    await seedAll()
    const report = await applyReagentRenders(AppDataSource, { uploadsDir, dryRun: true })
    expect(report.updated).toHaveLength(25)
    expect((await imagesOf('nitrat-serebra'))[0].url).toBe('/uploads/tilda/nitrat-serebra.png')
    expect(existsSync(path.join(uploadsDir, 'reagents'))).toBe(false)
  })

  it('--only меняет только перечисленные карточки', async () => {
    await seedAll()
    const report = await applyReagentRenders(AppDataSource, {
      uploadsDir,
      only: ['nitrat-serebra', 'iodid-kaliya'],
    })
    expect(report.updated.map((u) => u.slug).sort()).toEqual(['iodid-kaliya', 'nitrat-serebra'])
    expect((await imagesOf('hlorid-bariya'))[0].url).toBe('/uploads/tilda/hlorid-bariya.png')
  })

  it('--only с незнакомым слагом — ошибка до записи', async () => {
    await seedAll()
    await expect(
      applyReagentRenders(AppDataSource, { uploadsDir, only: ['nitrat-serebra', 'opechatka'] }),
    ).rejects.toThrow(/opechatka/)
    expect((await imagesOf('nitrat-serebra'))[0].url).toBe('/uploads/tilda/nitrat-serebra.png')
  })

  it('нет карточки в БД — падает целиком, ничего не записано', async () => {
    await seedAll()
    await repo().delete({ slug: 'perekis-vodoroda' })
    await expect(applyReagentRenders(AppDataSource, { uploadsDir })).rejects.toThrow(
      /perekis-vodoroda/,
    )
    expect((await imagesOf('nitrat-serebra'))[0].url).toBe('/uploads/tilda/nitrat-serebra.png')
    expect(existsSync(path.join(uploadsDir, 'reagents'))).toBe(false)
  })
})
