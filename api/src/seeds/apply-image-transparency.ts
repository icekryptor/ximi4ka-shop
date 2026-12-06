// Один раз после выкатки колонки product_images.transparent: помечает фото без
// фона среди уже загруженных (что и почему — в _lib/image-transparency.ts).
// Идемпотентно. Откат не нужен: старый код колонку не читает.
//
// Flags:
//   --dry-run  читает файлы и БД, печатает план, ничего не пишет.
//   --all      пересчитать и уже проверенные фото (по умолчанию — только null).
import 'reflect-metadata'
import 'dotenv/config'
import pino from 'pino'

const logger = pino().child({ mod: 'apply-image-transparency' })

async function main(): Promise<void> {
  const args = process.argv.slice(2)
  const unknown = args.filter((a) => a !== '--dry-run' && a !== '--all')
  if (unknown.length > 0) {
    console.error(`unknown argument: ${unknown.join(' ')}`)
    console.error('Usage: tsx apply-image-transparency.ts [--dry-run] [--all]')
    process.exit(2)
  }
  const dryRun = args.includes('--dry-run')
  const all = args.includes('--all')

  const { AppDataSource } = await import('../config/dataSource.js')
  const { backfillImageTransparency } = await import('./_lib/image-transparency.js')

  await AppDataSource.initialize()
  try {
    const report = await backfillImageTransparency(AppDataSource, { dryRun, all })
    for (const r of report) logger.info(r, 'фото')
    const cutouts = report.filter((r) => r.transparent === true).map((r) => r.slug)
    logger.info(
      { checked: report.length, cutouts },
      dryRun ? 'dry-run — в БД ничего не записано' : 'прозрачность фото записана',
    )
  } finally {
    await AppDataSource.destroy()
  }
}

main().catch((err) => {
  logger.error({ err }, 'apply-image-transparency failed')
  process.exit(1)
})
