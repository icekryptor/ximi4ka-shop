// Одноразово: комбо «Химичка 3.0 + Электро + ОГЭ» (himichka-elektro-oge) за 7777 ₽
// в категории «Комбо». Что и почему — в _lib/heo-combo.ts. Идемпотентно: если товар
// уже есть, скрипт его не трогает.
//
// Flags:
//   --dry-run  читает БД и печатает план, но ничего не пишет.
//   --publish  товар сразу опубликован (по умолчанию — черновик).
//
// Откат: удалить товар в админке (или строку products по slug).
import 'reflect-metadata'
import 'dotenv/config'
import pino from 'pino'

const logger = pino().child({ mod: 'apply-heo-combo' })
const FLAGS = ['--dry-run', '--publish']

async function main(): Promise<void> {
  const args = process.argv.slice(2)
  const unknown = args.filter((a) => !FLAGS.includes(a))
  if (unknown.length > 0) {
    console.error(`unknown argument: ${unknown.join(' ')}`)
    console.error('Usage: tsx apply-heo-combo.ts [--dry-run] [--publish]')
    process.exit(2)
  }
  const dryRun = args.includes('--dry-run')
  const publish = args.includes('--publish')

  const { AppDataSource } = await import('../config/dataSource.js')
  const { applyHeoCombo } = await import('./_lib/heo-combo.js')

  await AppDataSource.initialize()
  try {
    const report = await applyHeoCombo(AppDataSource, { dryRun, publish })
    logger.info(report, dryRun ? 'dry-run — в БД ничего не записано' : 'комбо')
  } finally {
    await AppDataSource.destroy()
  }
}

main().catch((err) => {
  logger.error({ err }, 'apply-heo-combo failed')
  process.exit(1)
})
