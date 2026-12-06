// Откат «Чёрной пятницы» (решение владельца от 30.11.2026): обычные цены наборов и
// комбо, без зачёркнутых цен, и новые фото коробок на обложках наборов и комбо.
//
// 1. Цены — PRICES. Зачёркнутая цена (compare_at_price_rub) обнуляется у всех товаров
//    списка: после акции сравнение остаётся только с Wildberries (web/lib/wbPrices.ts).
// 2. Обложки — api/data/kit-covers/<slug>.webp (1200×1200, сжаты из 1254×1254 от
//    владельца). Файл копируется в том uploads (uploads/kits/<slug>-<хеш>.webp) и меняет
//    адрес у первого по sortOrder фото. Остальные фото, alt и порядок не трогаются;
//    у карточки без фото обложка добавляется с alt = название товара.
//    У комбо «Химичка 3.0 + Электро + ОГЭ» своей обложки нет: его фото — главные фото
//    трёх наборов, поэтому каждое такое фото меняется на новую обложку того же набора.
//    og_image, совпадавший со старым фото, меняется вместе с ним.
//
// Одна транзакция; нет товара или файла — ошибка до любой записи. Отчёт хранит
// значения «до» — по нему делается откат.
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { In, IsNull, type DataSource } from 'typeorm'
import { Product } from '../../entities/Product.js'
import { ProductImage } from '../../entities/ProductImage.js'

// src/seeds/_lib/ и dist/seeds/_lib/ — на одной глубине от api/.
const thisDir = path.dirname(fileURLToPath(import.meta.url))
export const KIT_COVERS_DIR = path.resolve(thisDir, '../../..', 'data', 'kit-covers')

/** Цены после акции, ₽ (владелец, 30.11.2026). */
export const PRICES: Readonly<Record<string, number>> = {
  'himichka-30': 3299,
  elektrohimichka: 3199,
  'mini-himichka': 1699,
  'bolshoi-nabor-dlya-oge': 3690,
  'himichka-i-elektrohimichka': 5990,
  'vse-tri-nabora': 6990,
  'himichka-elektro-oge': 8400,
  'all-4-kits': 9990,
  // «Запас всех реактивов по 1 шт» и «Запас всех реактивов» (по 2 шт)
  'zapas-reaktivov-1': 4400,
  'zapas-vseh-reaktivov': 8400,
}

/** Товары, у которых своя новая обложка: файл <slug>.webp в KIT_COVERS_DIR. */
export const COVER_SLUGS = [
  'himichka-30',
  'elektrohimichka',
  'mini-himichka',
  'bolshoi-nabor-dlya-oge',
  'himichka-i-elektrohimichka',
  'vse-tri-nabora',
  'all-4-kits',
] as const

/** Комбо, чьи фото — главные фото наборов: меняются на новые обложки тех же наборов. */
export const COMPOSED_COVER_SLUGS = ['himichka-elektro-oge'] as const

export function coverFileName(slug: string, content: Buffer): string {
  const hash = createHash('sha256').update(content).digest('hex').slice(0, 8)
  return `${slug}-${hash}.webp`
}

export interface AfterBlackFridayReport {
  dryRun: boolean
  /** from/compareAtFrom — значения до записи, для отката */
  prices: Array<{
    slug: string
    from: number
    to: number
    compareAtFrom: number | null
    compareAtTo: null
  }>
  /** before — прежнее фото (null, если фото не было), для отката */
  images: Array<{
    slug: string
    before: { url: string; sortOrder: number } | null
    after: string
  }>
  ogImages: Array<{ slug: string; before: string; after: string }>
}

function sortedImages(p: Product): ProductImage[] {
  return [...(p.images ?? [])].sort((a, b) => a.sortOrder - b.sortOrder)
}

export async function applyAfterBlackFriday(
  dataSource: DataSource,
  options: { uploadsDir: string; dryRun?: boolean; sourceDir?: string },
): Promise<AfterBlackFridayReport> {
  const dryRun = options.dryRun === true
  const sourceDir = options.sourceDir ?? KIT_COVERS_DIR

  // Читаем все файлы заранее: нет файла — падаем до любой записи.
  const files = await Promise.all(
    COVER_SLUGS.map(async (slug) => {
      const content = await readFile(path.join(sourceDir, `${slug}.webp`))
      return { slug, content, url: `/uploads/kits/${coverFileName(slug, content)}` }
    }),
  )

  return dataSource.transaction(async (em) => {
    const slugs = [...new Set([...Object.keys(PRICES), ...COVER_SLUGS, ...COMPOSED_COVER_SLUGS])]
    const products = await em.find(Product, {
      where: { slug: In(slugs), deletedAt: IsNull() },
      relations: { images: true },
    })
    const bySlug = new Map(products.map((p) => [p.slug, p]))
    const missing = slugs.filter((s) => !bySlug.has(s))
    if (missing.length > 0) throw new Error(`Товары не найдены в БД: ${missing.join(', ')}`)

    const report: AfterBlackFridayReport = { dryRun, prices: [], images: [], ogImages: [] }

    // 1. Цены без зачёркнутых.
    for (const [slug, to] of Object.entries(PRICES)) {
      const p = bySlug.get(slug)!
      report.prices.push({
        slug,
        from: p.priceRub,
        to,
        compareAtFrom: p.compareAtPriceRub,
        compareAtTo: null,
      })
      if (!dryRun) await em.update(Product, p.id, { priceRub: to, compareAtPriceRub: null })
    }

    // 2. Обложки. Старый адрес главного фото набора → новый: по нему же меняются
    //    фото комбо, собранного из главных фото наборов.
    const outDir = path.join(options.uploadsDir, 'kits')
    if (!dryRun) await mkdir(outDir, { recursive: true })
    const replaced = new Map<string, string>()
    const setOgImage = async (p: Product, from: string, to: string) => {
      if (p.ogImage !== from) return
      report.ogImages.push({ slug: p.slug, before: from, after: to })
      if (!dryRun) await em.update(Product, p.id, { ogImage: to })
    }

    for (const file of files) {
      const p = bySlug.get(file.slug)!
      const main = sortedImages(p)[0]
      report.images.push({
        slug: file.slug,
        before: main ? { url: main.url, sortOrder: main.sortOrder } : null,
        after: file.url,
      })
      if (main) {
        replaced.set(main.url, file.url)
        await setOgImage(p, main.url, file.url)
      }
      if (dryRun) continue

      await writeFile(path.join(outDir, path.basename(file.url)), file.content)
      if (main) {
        // Новый файл — прежняя отметка «без фона» к нему не относится (null — не проверено).
        await em.update(ProductImage, main.id, { url: file.url, transparent: null })
      } else {
        await em.insert(ProductImage, {
          productId: p.id,
          url: file.url,
          alt: p.name,
          sortOrder: 1,
        })
      }
    }

    for (const slug of COMPOSED_COVER_SLUGS) {
      const p = bySlug.get(slug)!
      for (const img of sortedImages(p)) {
        const to = replaced.get(img.url)
        if (!to) continue
        report.images.push({ slug, before: { url: img.url, sortOrder: img.sortOrder }, after: to })
        await setOgImage(p, img.url, to)
        if (!dryRun) await em.update(ProductImage, img.id, { url: to, transparent: null })
      }
    }
    return report
  })
}
