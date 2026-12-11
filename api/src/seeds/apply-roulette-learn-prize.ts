// Цифровые призы рулетки — неопубликованные товары-заглушки: «Месяц полного доступа к
// обучающей платформе» (learn-platform-month, редкий пул) и «Три месяца полного доступа»
// (learn-platform-3-months, эпический пул, с 11.12.2026). Что и почему — в
// _lib/roulette-learn-prize.ts. Идемпотентно: уже существующий товар скрипт не трогает.
//
// Flags:
//   --dry-run  читает БД и печатает план, но ничего не пишет.
//
// Откат: удалить товар в админке (или строку products по slug); из пула он выпадет сам.
// Пока эпического товара нет, выпавший эпик отдаёт приз редкого пула (resolveTier).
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
  const { applyRouletteLearnPrize, applyRouletteLearn3mPrize } =
    await import('./_lib/roulette-learn-prize.js')

  await AppDataSource.initialize()
  try {
    for (const apply of [applyRouletteLearnPrize, applyRouletteLearn3mPrize]) {
      const report = await apply(AppDataSource, { dryRun })
      logger.info(report, dryRun ? 'dry-run — в БД ничего не записано' : report.action)
    }
  } finally {
    await AppDataSource.destroy()
  }
}

main().catch((err) => {
  logger.error({ err }, 'apply-roulette-learn-prize failed')
  process.exit(1)
})
