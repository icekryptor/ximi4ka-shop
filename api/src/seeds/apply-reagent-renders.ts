// Одноразовая замена главного фото у 25 реактивов на новые рендеры флаконов.
// Данные и логика — в _lib/reagent-renders.ts, файлы — api/data/reagent-renders/.
//
// Flags:
//   --dry-run          читает БД, печатает «до» и «после», ничего не пишет.
//   --only=slug1,slug2 только перечисленные карточки.
//
// Печатает прежние фото — сохраните вывод: по нему делается откат.
import 'reflect-metadata'
import 'dotenv/config'
import pino from 'pino'

const logger = pino().child({ mod: 'apply-reagent-renders' })

async function main(): Promise<void> {
  const args = process.argv.slice(2)
  const unknown = args.filter((a) => a !== '--dry-run' && !a.startsWith('--only='))
  if (unknown.length > 0) {
    console.error(`unknown argument: ${unknown.join(' ')}`)
    console.error('Usage: apply-reagent-renders [--dry-run] [--only=slug1,slug2]')
    process.exit(2)
  }
  const dryRun = args.includes('--dry-run')
  const onlyArg = args.find((a) => a.startsWith('--only='))
  const only = onlyArg
    ?.slice('--only='.length)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)

  const { AppDataSource } = await import('../config/dataSource.js')
  const { UPLOADS_DIR } = await import('../lib/storage/index.js')
  const { applyReagentRenders } = await import('./_lib/reagent-renders.js')

  await AppDataSource.initialize()
  try {
    const report = await applyReagentRenders(AppDataSource, {
      uploadsDir: UPLOADS_DIR,
      dryRun,
      only,
    })
    logger.info({ updated: report.updated }, 'фото до и после (для отката)')
    logger.info(
      { count: report.updated.length },
      dryRun ? 'dry-run — ничего не записано' : 'фото заменены',
    )
  } finally {
    await AppDataSource.destroy()
  }
}

main().catch((err) => {
  logger.error({ err }, 'apply-reagent-renders failed')
  process.exit(1)
})
