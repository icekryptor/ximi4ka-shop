// Одноразово: новогодний каталог — медная проволока, раствор иодата калия, мини-набор,
// ОВР-набор, цветные реактивы, открытка и подарочная упаковка; «Трём кислотам» — 555 ₽.
// Данные и логика — в _lib/new-year-catalog.ts. Идемпотентно: существующим товарам
// трогает только цену (и флаг добавки у открытки и упаковки).
//
// Flags:
//   --dry-run  читает БД и печатает план, ничего не пишет.
//   --publish  новые товары сразу опубликованы (по умолчанию — черновики).
//
// Печатает прежние цены (from/compareAtFrom) — сохраните вывод: по нему делается откат.
import 'reflect-metadata'
import 'dotenv/config'
import pino from 'pino'

const logger = pino().child({ mod: 'apply-new-year-catalog' })
const FLAGS = ['--dry-run', '--publish']

async function main(): Promise<void> {
  const args = process.argv.slice(2)
  const unknown = args.filter((a) => !FLAGS.includes(a))
  if (unknown.length > 0) {
    console.error(`unknown argument: ${unknown.join(' ')}`)
    console.error('Usage: apply-new-year-catalog [--dry-run] [--publish]')
    process.exit(2)
  }
  const dryRun = args.includes('--dry-run')
  const publish = args.includes('--publish')

  const { AppDataSource } = await import('../config/dataSource.js')
  const { applyNewYearCatalog } = await import('./_lib/new-year-catalog.js')

  await AppDataSource.initialize()
  try {
    const report = await applyNewYearCatalog(AppDataSource, { dryRun, publish })
    for (const c of report.created) logger.info(c, 'товар создан')
    for (const c of report.priceChanges) logger.info(c, 'цена (from/compareAtFrom — для отката)')
    logger.info(dryRun ? 'dry-run — в БД ничего не записано' : 'новогодний каталог записан')
  } finally {
    await AppDataSource.destroy()
  }
}

main().catch((err) => {
  logger.error({ err }, 'apply-new-year-catalog failed')
  process.exit(1)
})
