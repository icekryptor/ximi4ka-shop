// Одноразовая правка концентраций растворов в текстах сайта под этикетки новых флаконов:
// товары (название, описания, мета, блоки), статьи (вместе с черновиками), страницы, категории.
// Правила — в _lib/reagent-concentrations.ts.
//
// Flags:
//   --dry-run  читает БД и печатает каждую правку с контекстом, ничего не пишет.
//
// Печатает прежние значения изменённых полей — сохраните вывод: по нему делается откат.
import 'reflect-metadata'
import 'dotenv/config'
import pino from 'pino'

const logger = pino().child({ mod: 'apply-reagent-concentrations' })

async function main(): Promise<void> {
  const args = process.argv.slice(2)
  const unknown = args.filter((a) => a !== '--dry-run')
  if (unknown.length > 0) {
    console.error(`unknown argument: ${unknown.join(' ')}`)
    console.error('Usage: apply-reagent-concentrations [--dry-run]')
    process.exit(2)
  }
  const dryRun = args.includes('--dry-run')

  const { AppDataSource } = await import('../config/dataSource.js')
  const { applyReagentConcentrations } = await import('./_lib/reagent-concentrations.js')

  await AppDataSource.initialize()
  try {
    const report = await applyReagentConcentrations(AppDataSource, { dryRun })
    for (const row of report.rows) {
      logger.info(
        { table: row.table, slug: row.slug, changes: row.changes },
        `${row.table}/${row.slug}, правок: ${row.changes.length}`,
      )
    }
    logger.info(
      { before: report.rows.map((r) => ({ table: r.table, slug: r.slug, before: r.before })) },
      'прежние значения (для отката)',
    )
    const total = report.rows.reduce((n, r) => n + r.changes.length, 0)
    logger.info(
      { rows: report.rows.length, changes: total },
      dryRun ? 'dry-run — ничего не записано' : 'концентрации исправлены',
    )
  } finally {
    await AppDataSource.destroy()
  }
}

main().catch((err) => {
  logger.error({ err }, 'apply-reagent-concentrations failed')
  process.exit(1)
})
