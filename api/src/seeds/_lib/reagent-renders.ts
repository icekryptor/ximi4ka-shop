// Новые рендеры флаконов реактивов (архив XIMI4KA_final_renders от 28.11.2026):
// заменяют главное фото карточки — старые снимки с Tilda.
//
// Файлы — api/data/reagent-renders/<slug>.webp (1200×1200, сжаты из PNG 1254×1254).
// Скрипт копирует их в том uploads (uploads/reagents/<slug>-<хеш>.webp) и меняет адрес
// у первого по sortOrder фото карточки. Остальные фото, alt и порядок не трогаются;
// у карточки без фото рендер добавляется с alt = название товара.
// Хеш содержимого в имени файла: заменённый рендер получит новый адрес, и кеш
// браузеров и next/image не покажет старую картинку.
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { In, type DataSource } from 'typeorm'
import { Product } from '../../entities/Product.js'
import { ProductImage } from '../../entities/ProductImage.js'

// src/seeds/_lib/ и dist/seeds/_lib/ — на одной глубине от api/.
const thisDir = path.dirname(fileURLToPath(import.meta.url))
export const REAGENT_RENDERS_DIR = path.resolve(thisDir, '../../..', 'data', 'reagent-renders')

// Слаг карточки и формула на этикетке рендера (для сверки глазами).
export const REAGENT_RENDERS: ReadonlyArray<{ slug: string; label: string }> = [
  { slug: 'nitrat-serebra', label: 'AgNO3 1%' },
  { slug: 'hlorid-kaltsiya-rastvor', label: 'CaCl2 7%' },
  { slug: 'hlorid-bariya', label: 'BaCl2 5%' },
  { slug: 'rastvor-ammiaka', label: 'NH3 10%' },
  { slug: 'iodid-kaliya', label: 'KI 5%' },
  { slug: 'sulfat-alyuminiya', label: 'Al2(SO4)3 7%' },
  { slug: 'fosfat-kaliya', label: 'K3PO4 5%' },
  { slug: 'karbonat-kaliya', label: 'K2CO3 7%' },
  { slug: 'bromid-natriya', label: 'NaBr 7%' },
  { slug: 'perekis-vodoroda', label: 'H2O2 5%' },
  { slug: 'indikator-metiloranzh', label: 'метилоранж 0,1%' },
  { slug: 'sulfat-zheleza-ii', label: 'FeSO4 7%' },
  { slug: 'sulfat-medi-ii', label: 'CuSO4 5%' },
  { slug: 'hlorid-zheleza-iii', label: 'FeCl3 7%' },
  { slug: 'gidroksid-natriya', label: 'NaOH 10%' },
  { slug: 'solyanaya-kislota', label: 'HCl 10%' },
  { slug: 'gidroksid-kaltsiya', label: 'Ca(OH)2 10%' },
  { slug: 'sernaya-kislota', label: 'H2SO4 10%' },
  { slug: 'fenolftalein', label: 'фенолфталеин 1%' },
  { slug: 'karbonat-ammoniya', label: '(NH4)2CO3 7%' },
  { slug: 'sulfat-kobalta', label: 'CoSO4 7%' },
  { slug: 'azotnaya-kislota-10', label: 'HNO3 10%' },
  { slug: 'dihromat-kaliya', label: 'K2Cr2O7 3%' },
  { slug: 'permanganat-kaliya', label: 'KMnO4 1%' },
  { slug: 'nitrat-nikelya', label: 'Ni(NO3)2 5%' },
]

export function renderFileName(slug: string, content: Buffer): string {
  const hash = createHash('sha256').update(content).digest('hex').slice(0, 8)
  return `${slug}-${hash}.webp`
}

export interface ReagentRendersReport {
  dryRun: boolean
  // before — прежнее главное фото (null, если фото не было): по нему делается откат.
  updated: Array<{
    slug: string
    before: { url: string; alt: string; sortOrder: number } | null
    after: string
  }>
}

export async function applyReagentRenders(
  dataSource: DataSource,
  options: { uploadsDir: string; dryRun?: boolean; only?: string[]; sourceDir?: string },
): Promise<ReagentRendersReport> {
  const dryRun = options.dryRun === true
  const sourceDir = options.sourceDir ?? REAGENT_RENDERS_DIR

  const known = new Set(REAGENT_RENDERS.map((r) => r.slug))
  const unknown = (options.only ?? []).filter((s) => !known.has(s))
  if (unknown.length > 0) throw new Error(`Нет рендера для слагов: ${unknown.join(', ')}`)
  const targets = options.only
    ? REAGENT_RENDERS.filter((r) => options.only!.includes(r.slug))
    : REAGENT_RENDERS

  // Читаем все файлы заранее: нет файла — падаем до любой записи.
  const files = await Promise.all(
    targets.map(async (r) => {
      const content = await readFile(path.join(sourceDir, `${r.slug}.webp`))
      return { slug: r.slug, content, name: renderFileName(r.slug, content) }
    }),
  )

  return dataSource.transaction(async (em) => {
    const products = await em.find(Product, {
      where: { slug: In(targets.map((r) => r.slug)) },
      relations: { images: true },
    })
    const bySlug = new Map(products.map((p) => [p.slug, p]))
    const missing = targets.filter((r) => !bySlug.has(r.slug)).map((r) => r.slug)
    if (missing.length > 0) throw new Error(`Товары не найдены в БД: ${missing.join(', ')}`)

    const report: ReagentRendersReport = { dryRun, updated: [] }
    const outDir = path.join(options.uploadsDir, 'reagents')
    if (!dryRun) await mkdir(outDir, { recursive: true })

    for (const file of files) {
      const product = bySlug.get(file.slug)!
      const main = [...product.images].sort((a, b) => a.sortOrder - b.sortOrder)[0]
      const url = `/uploads/reagents/${file.name}`
      report.updated.push({
        slug: file.slug,
        before: main ? { url: main.url, alt: main.alt, sortOrder: main.sortOrder } : null,
        after: url,
      })
      if (dryRun) continue

      await writeFile(path.join(outDir, file.name), file.content)
      if (main) {
        // Новый файл — прежняя отметка «без фона» к нему не относится (null — не проверено).
        await em.update(ProductImage, main.id, { url, transparent: null })
      } else {
        await em.insert(ProductImage, {
          productId: product.id,
          url,
          alt: product.name,
          sortOrder: 1,
        })
      }
    }
    return report
  })
}
