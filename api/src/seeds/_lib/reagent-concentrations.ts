// Концентрации растворов по этикеткам новых флаконов (рендеры от 28.11.2026; владелец
// подтвердил 29.11.2026: актуальны этикетки, тексты сайта устарели).
//
// fixConcentrations() правит процент, стоящий вплотную к названию реактива:
//   «хлорид бария 3%», «Сульфат железа (II) 5%», «серная кислота 7%, 65 мл»   — процент после названия;
//   «Готовый 3% раствор хлорида бария»                                        — процент перед названием.
// В текстах самой карточки реактива дополнительно правятся «концентрация раствора — 7%» и
// «разбавлен до 7%» (там речь только о нём). Проценты больше 20 не трогаются: это чистота
// вещества («чистота 99,9%»), а не концентрация раствора.
import type { DataSource, EntityManager } from 'typeorm'
import { BlogPost } from '../../entities/BlogPost.js'
import { Page } from '../../entities/Page.js'
import { Product } from '../../entities/Product.js'
import { ProductCategory } from '../../entities/ProductCategory.js'

interface Reagent {
  key: string
  percent: string
  stems: string[]
  // Слаг карточки реактива: в её собственных текстах правятся и «концентрация — N%».
  slug?: string
}

const L = '\\p{L}*' // окончание слова (кириллица): \w в JS кириллицу не ловит

export const LABEL_CONCENTRATIONS: ReadonlyArray<Reagent> = [
  { key: 'AgNO3', percent: '1', stems: [`нитрат${L} серебра`, 'AgNO3'], slug: 'nitrat-serebra' },
  {
    key: 'CaCl2',
    percent: '7',
    stems: [`хлорид${L} кальция`, 'CaCl2'],
    slug: 'hlorid-kaltsiya-rastvor',
  },
  { key: 'BaCl2', percent: '5', stems: [`хлорид${L} бария`, 'BaCl2'], slug: 'hlorid-bariya' },
  { key: 'NH3', percent: '10', stems: [`аммиак${L}`], slug: 'rastvor-ammiaka' },
  { key: 'KI', percent: '5', stems: [`[иИйЙ]одид${L} калия`], slug: 'iodid-kaliya' },
  {
    key: 'Al2(SO4)3',
    percent: '7',
    stems: [`сульфат${L} алюмини${L}`, `алюмини${L} сульфат${L}`],
    slug: 'sulfat-alyuminiya',
  },
  { key: 'K3PO4', percent: '5', stems: [`фосфат${L} калия`, 'K3PO4'], slug: 'fosfat-kaliya' },
  { key: 'K2CO3', percent: '7', stems: [`карбонат${L} калия`, 'K2CO3'], slug: 'karbonat-kaliya' },
  { key: 'NaBr', percent: '7', stems: [`бромид${L} натрия`, 'NaBr'], slug: 'bromid-natriya' },
  {
    key: 'H2O2',
    percent: '5',
    stems: [`перекис${L} водорода`, `пероксид${L} водорода`],
    slug: 'perekis-vodoroda',
  },
  { key: 'метилоранж', percent: '0,1', stems: [`метилоранж${L}`], slug: 'indikator-metiloranzh' },
  { key: 'FeSO4', percent: '7', stems: [`сульфат${L} железа`, 'FeSO4'], slug: 'sulfat-zheleza-ii' },
  { key: 'CuSO4', percent: '5', stems: [`сульфат${L} меди`, 'CuSO4'], slug: 'sulfat-medi-ii' },
  { key: 'FeCl3', percent: '7', stems: [`хлорид${L} железа`, 'FeCl3'], slug: 'hlorid-zheleza-iii' },
  {
    key: 'NaOH',
    percent: '10',
    stems: [`гидроксид${L} натрия`, 'NaOH'],
    slug: 'gidroksid-natriya',
  },
  { key: 'HCl', percent: '10', stems: [`солян${L} кислот${L}`], slug: 'solyanaya-kislota' },
  {
    key: 'Ca(OH)2',
    percent: '10',
    stems: [`гидроксид${L} кальция`],
    slug: 'gidroksid-kaltsiya',
  },
  { key: 'H2SO4', percent: '10', stems: [`серн${L} кислот${L}`, 'H2SO4'], slug: 'sernaya-kislota' },
  { key: 'фенолфталеин', percent: '1', stems: [`фенолфталеин${L}`], slug: 'fenolftalein' },
  {
    key: '(NH4)2CO3',
    percent: '7',
    stems: [`карбонат${L} аммония`],
    slug: 'karbonat-ammoniya',
  },
  { key: 'CoSO4', percent: '7', stems: [`сульфат${L} кобальта`, 'CoSO4'], slug: 'sulfat-kobalta' },
  {
    key: 'HNO3',
    percent: '10',
    stems: [`азотн${L} кислот${L}`, 'HNO3'],
    slug: 'azotnaya-kislota-10',
  },
  { key: 'K2Cr2O7', percent: '3', stems: [`дихромат${L} калия`], slug: 'dihromat-kaliya' },
  {
    key: 'KMnO4',
    percent: '1',
    stems: [`перманганат${L} калия`, 'KMnO4'],
    slug: 'permanganat-kaliya',
  },
  { key: 'Ni(NO3)2', percent: '5', stems: [`нитрат${L} никеля`], slug: 'nitrat-nikelya' },
  // Есть только в наборах (отдельной карточки нет), этикетки — из того же архива рендеров.
  { key: 'NH4Cl', percent: '7', stems: [`хлорид${L} аммония`, 'NH4Cl'] },
  { key: 'MgCl2', percent: '7', stems: [`хлорид${L} магния`, 'MgCl2'] },
  { key: 'ZnSO4', percent: '7', stems: [`сульфат${L} цинка`, 'ZnSO4'] },
  { key: 'NaHCO3', percent: '5', stems: [`гидрокарбонат${L} натрия`, 'NaHCO3'] },
]

const NUM = '(\\d+(?:[.,]\\d+)?)'
const OX = '(?:\\s*\\((?:I|II|III|IV)\\))?'
const MAX_SOLUTION_PERCENT = 20

export interface ConcentrationChange {
  key: string
  from: string
  to: string
  context: string
}

function sameNumber(a: string, b: string): boolean {
  return a.replace('.', ',') === b.replace('.', ',')
}

function contextOf(text: string, index: number, length: number): string {
  return text
    .slice(Math.max(0, index - 40), index + length + 20)
    .replace(/\s+/g, ' ')
    .trim()
}

// Заменяет число в группе `numGroup` совпадения на процент этикетки.
function rewrite(
  text: string,
  re: RegExp,
  reagent: Reagent,
  changes: ConcentrationChange[],
): string {
  return text.replace(re, (...args: unknown[]) => {
    const match = args[0] as string
    const groups = args.slice(1, -2) as Array<string | undefined>
    const offset = args[args.length - 2] as number
    const [before, num, after] = groups as [string, string, string]
    const value = Number(num.replace(',', '.'))
    if (value > MAX_SOLUTION_PERCENT || sameNumber(num, reagent.percent)) return match
    changes.push({
      key: reagent.key,
      from: `${num}%`,
      to: `${reagent.percent}%`,
      context: contextOf(text, offset, match.length),
    })
    return `${before}${reagent.percent}${after}`
  })
}

// Фразы, где концентрация записана словами (статья «Для чего используется серная кислота»).
const PHRASES: ReadonlyArray<{ key: string; from: string; to: string }> = [
  {
    key: 'H2SO4',
    from: 'в 100 граммах семипроцентного раствора около 7 граммов кислоты',
    to: 'в 100 граммах десятипроцентного раствора около 10 граммов кислоты',
  },
]

export function fixConcentrations(
  input: string,
  options: { ownSlug?: string } = {},
): { text: string; changes: ConcentrationChange[] } {
  const changes: ConcentrationChange[] = []
  let text = input
  for (const phrase of PHRASES) {
    const at = text.indexOf(phrase.from)
    if (at === -1) continue
    changes.push({
      key: phrase.key,
      from: phrase.from,
      to: phrase.to,
      context: contextOf(text, at, phrase.from.length),
    })
    text = text.split(phrase.from).join(phrase.to)
  }
  for (const reagent of LABEL_CONCENTRATIONS) {
    const stem = `(?:${reagent.stems.join('|')})`
    // «хлорид бария 3%», «Сульфат железа (II) 5%»
    text = rewrite(text, new RegExp(`(${stem}${OX}\\s+)${NUM}(\\s?%)`, 'giu'), reagent, changes)
    // «Готовый 3% раствор хлорида бария»
    text = rewrite(
      text,
      new RegExp(`()${NUM}(\\s?%\\s+(?:раствор${L}\\s+)?${stem})`, 'giu'),
      reagent,
      changes,
    )
    if (reagent.slug && reagent.slug === options.ownSlug) {
      // «концентрация раствора — 7%», «концентрация 7%», «разбавлен до 7%»
      text = rewrite(
        text,
        new RegExp(`(концентраци${L}(?:\\s+раствора)?\\s*(?:[—–:-]\\s*)?)${NUM}(\\s?%)`, 'giu'),
        reagent,
        changes,
      )
      text = rewrite(
        text,
        new RegExp(`(разбавлен${L}\\s+до\\s+)${NUM}(\\s?%)`, 'giu'),
        reagent,
        changes,
      )
    }
  }
  return { text, changes }
}

// Обходит строки внутри JSON (блоки, переводы) и правит каждую.
function fixDeep(
  value: unknown,
  ownSlug: string | undefined,
  changes: ConcentrationChange[],
): unknown {
  if (typeof value === 'string') {
    const r = fixConcentrations(value, { ownSlug })
    changes.push(...r.changes)
    return r.text
  }
  if (Array.isArray(value)) return value.map((v) => fixDeep(v, ownSlug, changes))
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, fixDeep(v, ownSlug, changes)]),
    )
  }
  return value
}

const TARGETS = [
  {
    table: 'products',
    entity: Product,
    fields: [
      'name',
      'shortDescription',
      'metaTitle',
      'metaDescription',
      'longDescriptionBlocks',
      'translations',
    ],
    ownSlug: true,
  },
  {
    table: 'blog_posts',
    entity: BlogPost,
    fields: ['title', 'excerpt', 'metaTitle', 'metaDescription', 'blocks', 'translations'],
  },
  {
    table: 'pages',
    entity: Page,
    fields: ['title', 'metaTitle', 'metaDescription', 'blocks', 'translations'],
  },
  {
    table: 'product_categories',
    entity: ProductCategory,
    fields: ['name', 'metaTitle', 'metaDescription', 'seoBlocks', 'translations'],
  },
] as const

export interface ConcentrationsReport {
  dryRun: boolean
  // before — прежние значения изменённых полей: по ним делается откат.
  rows: Array<{
    table: string
    slug: string
    fields: string[]
    before: Record<string, unknown>
    changes: ConcentrationChange[]
  }>
}

// Идемпотентно: второй запуск ничего не находит. Одна транзакция.
export async function applyReagentConcentrations(
  dataSource: DataSource,
  options: { dryRun?: boolean } = {},
): Promise<ConcentrationsReport> {
  const dryRun = options.dryRun === true
  return dataSource.transaction(async (em: EntityManager) => {
    const report: ConcentrationsReport = { dryRun, rows: [] }
    for (const target of TARGETS) {
      // withDeleted: черновики и скрытые записи тоже правим, чтобы не всплыли со старыми цифрами.
      const rows = (await em.find(target.entity as never, { withDeleted: true })) as Array<
        Record<string, unknown> & { id: string; slug: string }
      >
      for (const row of rows) {
        const ownSlug = 'ownSlug' in target ? row.slug : undefined
        const patch: Record<string, unknown> = {}
        const before: Record<string, unknown> = {}
        const changes: ConcentrationChange[] = []
        for (const field of target.fields) {
          const current = row[field]
          if (current == null) continue
          const fieldChanges: ConcentrationChange[] = []
          const next = fixDeep(current, ownSlug, fieldChanges)
          if (fieldChanges.length === 0) continue
          patch[field] = next
          before[field] = current
          changes.push(...fieldChanges)
        }
        if (changes.length === 0) continue
        report.rows.push({
          table: target.table,
          slug: row.slug,
          fields: Object.keys(patch),
          before,
          changes,
        })
        if (!dryRun) await em.update(target.entity as never, row.id, patch as never)
      }
    }
    return report
  })
}
