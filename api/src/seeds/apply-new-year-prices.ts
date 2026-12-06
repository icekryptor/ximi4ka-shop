// Новогодняя распродажа: цены наборов, комбо и «Запаса всех реактивов».
// Данные и логика — в _lib/new-year-prices.ts.
//
// Flags:
//   --dry-run  читает БД, печатает «до» и «после», ничего не пишет.
//
// Печатает прежние цены — сохраните вывод: по нему делается откат.
import 'reflect-metadata'
import 'dotenv/config'
import pino from 'pino'

const logger = pino().child({ mod: 'apply-new-year-prices' })

async function main(): Promise<void> {
  const args = process.argv.slice(2)
  const unknown = args.filter((a) => a !== '--dry-run')
  if (unknown.length > 0) {
    console.error(`unknown argument: ${unknown.join(' ')}`)
    console.error('Usage: apply-new-year-prices [--dry-run]')
    process.exit(2)
  }
  const dryRun = args.includes('--dry-run')

  const { AppDataSource } = await import('../config/dataSource.js')
  const { applyNewYearPrices } = await import('./_lib/new-year-prices.js')

  await AppDataSource.initialize()
  try {
    const report = await applyNewYearPrices(AppDataSource, { dryRun })
    for (const c of report.prices) logger.info(c, 'цена (from — для отката)')
    logger.info(dryRun ? 'dry-run — в БД ничего не записано' : 'цены записаны')
  } finally {
    await AppDataSource.destroy()
  }
}

main().catch((err) => {
  logger.error({ err }, 'apply-new-year-prices failed')
  process.exit(1)
})
