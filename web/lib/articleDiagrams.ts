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

import type { ReactionSceneId } from './reactionScene/catalog'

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

/** Карточка опыта: заголовок и 1–3 сцены из `REACTION_SCENES`. */
export interface ScenesPlacement {
  title: string
  ids: ReactionSceneId[]
}

/**
 * Что поставить в конец раздела: схему или карточку опыта со сценами реакций.
 * `heading` — начало текста заголовка раздела (без учёта регистра и лишних пробелов).
 * Если в разделе есть и схема, и сцены, схема идёт первой.
 */
export type DiagramPlacement =
  | { heading: string; diagram: ArticleDiagramName }
  | { heading: string; scenes: ScenesPlacement }

export const ARTICLE_DIAGRAMS: Record<string, DiagramPlacement[]> = {
  's-chem-reagiruet-sernaya-kislota': [
    { heading: 'Разбавленная и концентрированная', diagram: 'sulfuric-dilute-vs-concentrated' },
    { heading: 'Ряд активности', diagram: 'activity-series' },
    { heading: 'Уравнения реакций', diagram: 'sulfuric-equations' },
    {
      heading: 'Как увидеть реакции в пробирке',
      scenes: {
        title: 'Кислота с цинком, содой и солью бария',
        ids: ['h2so4-zn', 'h2so4-soda', 'h2so4-barium'],
      },
    },
  ],
  'dlya-chego-ispolzuetsya-sernaya-kislota': [
    {
      heading: 'Разбавленная и концентрированная',
      diagram: 'sulfuric-uses-dilute-vs-concentrated',
    },
  ],
  's-chem-reagiruet-azotnaya-kislota': [
    {
      heading: 'Реакции, как у обычной сильной кислоты',
      scenes: {
        title: 'Азотная кислота с индикаторами и карбонатом',
        ids: ['hno3-litmus', 'hno3-phenolphthalein', 'hno3-carbonate'],
      },
    },
    { heading: 'Реакции с металлами', diagram: 'nitric-metals' },
    { heading: 'Уравнения реакций', diagram: 'nitric-equations' },
  ],
  'gidroksid-natriya-chto-eto': [
    { heading: 'Что делает щёлочь', diagram: 'indicators' },
    {
      heading: 'Что делает щёлочь',
      scenes: {
        title: 'Щёлочь с индикатором и солями металлов',
        ids: ['naoh-phenolphthalein', 'copper-salt-naoh', 'iron3-salt-naoh'],
      },
    },
    { heading: 'Уравнения реакций', diagram: 'naoh-equations' },
  ],
  'fenolftalein-chto-eto': [
    { heading: 'Как цвет меняют другие индикаторы', diagram: 'indicators' },
    {
      heading: 'Что можно проверить фенолфталеином',
      scenes: {
        title: 'Фенолфталеин в щёлочи, в кислоте и при нейтрализации',
        ids: ['alkali-phenolphthalein', 'acid-phenolphthalein', 'crimson-neutralization'],
      },
    },
  ],
  'permanganat-kaliya-chto-eto': [
    { heading: 'Три среды', diagram: 'permanganate-media' },
    {
      heading: 'Что можно показать в школьных опытах',
      scenes: { title: 'Обесцвечивание перманганата', ids: ['permanganate-decolorize'] },
    },
  ],
  // Обучающие черновики со сценами реакций (план 2026-12-07-blog-reaction-scenes).
  'nitrat-serebra-chto-eto': [
    {
      heading: 'Какой осадок даёт нитрат серебра',
      scenes: { title: 'Осадки нитрата серебра', ids: ['agno3-nacl', 'agno3-k3po4'] },
    },
    {
      heading: 'Медь и нитрат серебра',
      scenes: { title: '«Серебряное дерево»', ids: ['cu-agno3'] },
    },
  ],
  'sulfat-medi-chto-eto': [
    {
      heading: 'С чем реагирует сульфат меди',
      scenes: { title: 'Сульфат меди со щёлочью и железом', ids: ['cuso4-naoh', 'fe-cuso4'] },
    },
  ],
  'kak-raspoznat-sernuyu-kislotu': [
    {
      heading: 'Как отличить серную кислоту от соляной',
      scenes: {
        title: 'Серная или соляная: две пробирки, два реактива',
        ids: ['h2so4-bacl2-test', 'hcl-bacl2', 'hcl-agno3'],
      },
    },
  ],
  'karbonat-ammoniya-chto-eto': [
    {
      heading: 'С чем реагирует карбонат аммония',
      scenes: {
        title: 'Карбонат аммония с кислотой и щёлочью',
        ids: ['nh4-carbonate-hcl', 'nh4-carbonate-naoh-heat'],
      },
    },
  ],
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
  | { kind: 'scenes'; title: string; ids: ReactionSceneId[] }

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
  // Схемы и сцены раздела, который сейчас открыт: выводятся, когда он закончится.
  let open: DiagramPlacement[] = []

  const flushChunk = () => {
    if (chunk.length) segments.push({ kind: 'blocks', blocks: chunk })
    chunk = []
  }
  const closeSection = () => {
    if (!open.length) return
    flushChunk()
    // Сначала схемы, потом опыты: схема объясняет, опыт показывает.
    const ordered = [...open.filter((p) => 'diagram' in p), ...open.filter((p) => 'scenes' in p)]
    for (const p of ordered) {
      segments.push(
        'diagram' in p
          ? { kind: 'diagram', name: p.diagram }
          : { kind: 'scenes', title: p.scenes.title, ids: p.scenes.ids },
      )
    }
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
          open.unshift(pending[i])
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
