// Пересчёт product_images.transparent для фото, загруженных до этой колонки.
// Новые фото помечает сохранение товара в админке (routes/admin/products.ts);
// этот пересчёт нужен один раз после выкатки. Идемпотентно: по умолчанию берёт
// только непроверенные (null), --all — все.
import type { DataSource } from 'typeorm'
import { IsNull } from 'typeorm'
import { ProductImage } from '../../entities/ProductImage.js'
import { detectUploadTransparency } from '../../lib/images/transparency.js'

export interface TransparencyOutcome {
  slug: string
  url: string
  transparent: boolean | null
}

export async function backfillImageTransparency(
  dataSource: DataSource,
  options: { dryRun?: boolean; all?: boolean; baseDir?: string } = {},
): Promise<TransparencyOutcome[]> {
  const repo = dataSource.getRepository(ProductImage)
  const rows = await repo.find({
    where: options.all ? {} : { transparent: IsNull() },
    relations: { product: true },
    order: { productId: 'ASC', sortOrder: 'ASC' },
  })
  const report: TransparencyOutcome[] = []
  for (const row of rows) {
    const transparent = await detectUploadTransparency(row.url, options.baseDir)
    if (!options.dryRun && transparent !== row.transparent) {
      await repo.update({ id: row.id }, { transparent })
    }
    report.push({ slug: row.product.slug, url: row.url, transparent })
  }
  return report
}
