// Одноразово: приз рулетки «Месяц полного доступа к обучающей платформе»
// (learn-platform-month) — неопубликованный товар редкого пула. Что и почему — в
// _lib/roulette-learn-prize.ts. Идемпотентно: если товар уже есть, скрипт его не трогает.
//
// Flags:
//   --dry-run  читает БД и печатает план, но ничего не пишет.
//
// Откат: удалить товар в админке (или строку products по slug); из пула он выпадет сам.
import 'reflect-metadata'
import 'dotenv/config'
import pino from 'pino'

const logger = pino().child({ mod: 'apply-roulette-learn-prize' })
const FLAGS = ['--dry-run']

async function main(): Promise<void> {
  const args = process.argv.slice(2)
  const unknown = args.filter((a) => !FLAGS.includes(a))
  if (unknown.length > 0) {
    console.error(`unknown argument: ${unknown.join(' ')}`)
    console.error('Usage: tsx apply-roulette-learn-prize.ts [--dry-run]')
    process.exit(2)
  }
  const dryRun = args.includes('--dry-run')

  const { AppDataSource } = await import('../config/dataSource.js')
  const { applyRouletteLearnPrize } = await import('./_lib/roulette-learn-prize.js')

  await AppDataSource.initialize()
  try {
    const report = await applyRouletteLearnPrize(AppDataSource, { dryRun })
    logger.info(report, dryRun ? 'dry-run — в БД ничего не записано' : report.action)
  } finally {
    await AppDataSource.destroy()
  }
}

main().catch((err) => {
  logger.error({ err }, 'apply-roulette-learn-prize failed')
  process.exit(1)
})
