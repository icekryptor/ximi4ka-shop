// Одноразово после «Чёрной пятницы»: обычные цены наборов и комбо без зачёркнутых
// и новые обложки коробок. Данные и логика — в _lib/after-black-friday.ts, файлы —
// api/data/kit-covers/.
//
// Flags:
//   --dry-run  читает БД, печатает «до» и «после», ничего не пишет.
//
// Печатает прежние цены и фото — сохраните вывод: по нему делается откат.
import 'reflect-metadata'
import 'dotenv/config'
import pino from 'pino'

const logger = pino().child({ mod: 'apply-after-black-friday' })

async function main(): Promise<void> {
  const args = process.argv.slice(2)
  const unknown = args.filter((a) => a !== '--dry-run')
  if (unknown.length > 0) {
    console.error(`unknown argument: ${unknown.join(' ')}`)
    console.error('Usage: apply-after-black-friday [--dry-run]')
    process.exit(2)
  }
  const dryRun = args.includes('--dry-run')

  const { AppDataSource } = await import('../config/dataSource.js')
  const { UPLOADS_DIR } = await import('../lib/storage/index.js')
  const { applyAfterBlackFriday } = await import('./_lib/after-black-friday.js')

  await AppDataSource.initialize()
  try {
    const report = await applyAfterBlackFriday(AppDataSource, { uploadsDir: UPLOADS_DIR, dryRun })
    for (const c of report.prices) logger.info(c, 'цена (from/compareAtFrom — для отката)')
    for (const c of report.images) logger.info(c, 'фото (before — для отката)')
    for (const c of report.ogImages) logger.info(c, 'og_image (before — для отката)')
    logger.info(dryRun ? 'dry-run — в БД ничего не записано' : 'цены и обложки записаны')
  } finally {
    await AppDataSource.destroy()
  }
}

main().catch((err) => {
  logger.error({ err }, 'apply-after-black-friday failed')
  process.exit(1)
})
