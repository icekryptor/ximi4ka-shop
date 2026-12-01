/**
 * Схемы к статьям блога — как в уроках learn.ximi4ka.ru: рисунок живёт в коде
 * (components/articleDiagrams), а статья знает только его имя. Статьи лежат в
 * базе как блоки, поэтому место схемы задаётся здесь: slug статьи + начало
 * текста заголовка раздела. Схема встаёт в конец раздела — перед следующим
 * заголовком h2/h3 (или в конец статьи).
 *
 * Данные каждой схемы взяты из текста самой статьи (правило «не выдумывать
 * факты»). Если заголовок в админке переименуют, схема просто не покажется —
 * статья при этом не ломается.
 */

export const ARTICLE_DIAGRAM_NAMES = [
  'activity-series',
  'sulfuric-dilute-vs-concentrated',
  'sulfuric-uses-dilute-vs-concentrated',
  'sulfuric-equations',
  'nitric-metals',
  'nitric-equations',
  'naoh-equations',
  'indicators',
  'permanganate-media',
  'valence-by-group',
  'valence-by-formula',
  'element-cell',
  'atom-particles',
  'periodic-trends',
  'home-experiments',
] as const

export type ArticleDiagramName = (typeof ARTICLE_DIAGRAM_NAMES)[number]

export interface DiagramPlacement {
  /** Начало текста заголовка раздела (без учёта регистра и лишних пробелов). */
  heading: string
  diagram: ArticleDiagramName
}

export const ARTICLE_DIAGRAMS: Record<string, DiagramPlacement[]> = {
  's-chem-reagiruet-sernaya-kislota': [
    { heading: 'Разбавленная и концентрированная', diagram: 'sulfuric-dilute-vs-concentrated' },
    { heading: 'Ряд активности', diagram: 'activity-series' },
    { heading: 'Уравнения реакций', diagram: 'sulfuric-equations' },
  ],
  'dlya-chego-ispolzuetsya-sernaya-kislota': [
    {
      heading: 'Разбавленная и концентрированная',
      diagram: 'sulfuric-uses-dilute-vs-concentrated',
    },
  ],
  's-chem-reagiruet-azotnaya-kislota': [
    { heading: 'Реакции с металлами', diagram: 'nitric-metals' },
    { heading: 'Уравнения реакций', diagram: 'nitric-equations' },
  ],
  'gidroksid-natriya-chto-eto': [
    { heading: 'Что делает щёлочь', diagram: 'indicators' },
    { heading: 'Уравнения реакций', diagram: 'naoh-equations' },
  ],
  'fenolftalein-chto-eto': [
    { heading: 'Как цвет меняют другие индикаторы', diagram: 'indicators' },
  ],
  'permanganat-kaliya-chto-eto': [{ heading: 'Три среды', diagram: 'permanganate-media' }],
  'kak-opredelit-valentnost-po-tablice-mendeleeva': [
    { heading: 'Как найти валентность по номеру группы', diagram: 'valence-by-group' },
    { heading: 'Как определить валентность по формуле', diagram: 'valence-by-formula' },
  ],
  'tablica-mendeleeva-chto-eto-kak-chitat-i-uchit': [
    { heading: 'Как читать клетку элемента', diagram: 'element-cell' },
    { heading: 'Как найти протоны', diagram: 'atom-particles' },
    { heading: 'Как закономерности меняются', diagram: 'periodic-trends' },
  ],
  'eksperimenty-dlya-detej-doma': [{ heading: 'Простые опыты', diagram: 'home-experiments' }],
}

export type ArticleSegment =
  | { kind: 'blocks'; blocks: unknown[] }
  | { kind: 'diagram'; name: ArticleDiagramName }

const HEADING_TEXT_RE = /<h[23](?:\s[^>]*)?>([\s\S]*?)<\/h[23]>/gi

function normalize(text: string): string {
  return text
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

/** Тексты заголовков h2/h3 внутри блока (абзац или текст layout-блока). */
function headingsOf(block: unknown): string[] {
  if (typeof block !== 'object' || block === null) return []
  const b = block as { type?: unknown; html?: unknown; text?: { html?: unknown } }
  const html =
    b.type === 'paragraph' && typeof b.html === 'string'
      ? b.html
      : b.type === 'layout' && typeof b.text?.html === 'string'
        ? b.text.html
        : null
  if (!html) return []
  return Array.from(html.matchAll(HEADING_TEXT_RE), (m) => normalize(m[1]))
}

/**
 * Делит блоки статьи на куски и вставляет схемы в конец нужных разделов.
 * Каждая схема ставится не больше одного раза — у первого подходящего раздела.
 */
export function placeArticleDiagrams(
  blocks: unknown[],
  placements: DiagramPlacement[] | undefined,
): ArticleSegment[] {
  if (!placements?.length) return blocks.length ? [{ kind: 'blocks', blocks }] : []

  const pending = placements.map((p) => ({ ...p, key: normalize(p.heading) }))
  const segments: ArticleSegment[] = []
  let chunk: unknown[] = []
  // Схемы раздела, который сейчас открыт: выводятся, когда он закончится.
  let open: ArticleDiagramName[] = []

  const flushChunk = () => {
    if (chunk.length) segments.push({ kind: 'blocks', blocks: chunk })
    chunk = []
  }
  const closeSection = () => {
    if (!open.length) return
    flushChunk()
    for (const name of open) segments.push({ kind: 'diagram', name })
    open = []
  }

  for (const block of blocks) {
    const headings = headingsOf(block)
    if (headings.length) {
      closeSection()
      // В одном HTML-блоке может быть несколько разделов — схема цепляется к
      // последнему заголовку блока, остальные разделы этого блока уже закрыты.
      const last = headings[headings.length - 1]
      for (let i = pending.length - 1; i >= 0; i--) {
        if (last.startsWith(pending[i].key)) {
          open.unshift(pending[i].diagram)
          pending.splice(i, 1)
        }
      }
    }
    chunk.push(block)
  }
  closeSection()
  flushChunk()
  return segments
}
