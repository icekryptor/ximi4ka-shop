import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, it, expect } from 'vitest'
import { REACTION_SCENES } from './reactionScene/catalog'
import {
  ARTICLE_DIAGRAMS,
  ARTICLE_DIAGRAM_NAMES,
  placeArticleDiagrams,
  type ArticleSegment,
} from './articleDiagrams'

const p = (html: string) => ({ type: 'paragraph', html })

function shape(segments: ArticleSegment[]): string[] {
  return segments.map((s) =>
    s.kind === 'diagram'
      ? `diagram:${s.name}`
      : s.kind === 'scenes'
        ? `scenes:${s.ids.join('+')}`
        : `blocks:${s.blocks.length}`,
  )
}

describe('placeArticleDiagrams', () => {
  const blocks = [
    p('<p>Вступление</p>'),
    p('<h2>Ряд активности: с какими металлами</h2>'),
    p('<p>Текст раздела</p>'),
    p('<p>Ещё текст</p>'),
    p('<h2 id="x">Уравнения реакций для тетради</h2>'),
    p('<p>Уравнения</p>'),
  ]

  it('без схем возвращает один кусок со всеми блоками', () => {
    expect(shape(placeArticleDiagrams(blocks, undefined))).toEqual(['blocks:6'])
    expect(placeArticleDiagrams([], undefined)).toEqual([])
  })

  it('ставит схему в конец раздела — перед следующим заголовком', () => {
    const segments = placeArticleDiagrams(blocks, [
      { heading: 'Ряд активности', diagram: 'activity-series' },
    ])
    expect(shape(segments)).toEqual(['blocks:4', 'diagram:activity-series', 'blocks:2'])
  })

  it('последний раздел закрывается концом статьи; регистр заголовка не важен', () => {
    const segments = placeArticleDiagrams(blocks, [
      { heading: 'уравнения РЕАКЦИЙ', diagram: 'sulfuric-equations' },
    ])
    expect(shape(segments)).toEqual(['blocks:6', 'diagram:sulfuric-equations'])
  })

  it('порядок схем следует за статьёй, а не за списком', () => {
    const segments = placeArticleDiagrams(blocks, [
      { heading: 'Уравнения', diagram: 'sulfuric-equations' },
      { heading: 'Ряд активности', diagram: 'activity-series' },
    ])
    expect(shape(segments)).toEqual([
      'blocks:4',
      'diagram:activity-series',
      'blocks:2',
      'diagram:sulfuric-equations',
    ])
  })

  it('схема ставится один раз, даже если заголовок повторяется', () => {
    const twice = [...blocks, p('<h2>Ряд активности ещё раз</h2>'), p('<p>…</p>')]
    const segments = placeArticleDiagrams(twice, [
      { heading: 'Ряд активности', diagram: 'activity-series' },
    ])
    expect(shape(segments).filter((s) => s.startsWith('diagram'))).toHaveLength(1)
  })

  it('неизвестный заголовок — статья без схемы и без потерь блоков', () => {
    const segments = placeArticleDiagrams(blocks, [
      { heading: 'Нет такого', diagram: 'indicators' },
    ])
    expect(shape(segments)).toEqual(['blocks:6'])
  })

  it('заголовок внутри layout-блока тоже открывает раздел', () => {
    const segments = placeArticleDiagrams(
      [{ type: 'layout', text: { html: '<h3>Ряд активности</h3>' } }, p('<p>т</p>')],
      [{ heading: 'Ряд активности', diagram: 'activity-series' }],
    )
    expect(shape(segments)).toEqual(['blocks:2', 'diagram:activity-series'])
  })
})

describe('placeArticleDiagrams: сцены реакций', () => {
  const blocks = [
    p('<h2>Ряд активности: с какими металлами</h2>'),
    p('<p>Текст</p>'),
    p('<h2>Безопасность</h2>'),
  ]
  const scenes = { title: 'Опыт', ids: ['h2so4-zn' as const] }

  it('сцены встают в конец раздела', () => {
    expect(shape(placeArticleDiagrams(blocks, [{ heading: 'Ряд активности', scenes }]))).toEqual([
      'blocks:2',
      'scenes:h2so4-zn',
      'blocks:1',
    ])
  })

  it('в одном разделе сначала схема, потом сцены — даже если в списке наоборот', () => {
    expect(
      shape(
        placeArticleDiagrams(blocks, [
          { heading: 'Ряд активности', scenes },
          { heading: 'Ряд активности', diagram: 'activity-series' },
        ]),
      ),
    ).toEqual(['blocks:2', 'diagram:activity-series', 'scenes:h2so4-zn', 'blocks:1'])
  })

  it('заголовок переименовали — сцены нет, блоки на месте', () => {
    expect(
      shape(placeArticleDiagrams(blocks, [{ heading: 'Как увидеть реакции', scenes }])),
    ).toEqual(['blocks:3'])
  })

  it('сцены одной привязки ставятся один раз', () => {
    const twice = [...blocks, p('<h2>Ряд активности ещё раз</h2>'), p('<p>…</p>')]
    const out = shape(placeArticleDiagrams(twice, [{ heading: 'Ряд активности', scenes }]))
    expect(out.filter((s) => s.startsWith('scenes:'))).toHaveLength(1)
  })
})

describe('ARTICLE_DIAGRAMS', () => {
  it('ссылается только на существующие схемы и сцены', () => {
    for (const placements of Object.values(ARTICLE_DIAGRAMS)) {
      for (const pl of placements) {
        if ('diagram' in pl) expect(ARTICLE_DIAGRAM_NAMES).toContain(pl.diagram)
        else for (const id of pl.scenes.ids) expect(Object.keys(REACTION_SCENES)).toContain(id)
      }
    }
  })

  it('сцены стоят в пяти опубликованных статьях', () => {
    const withScenes = Object.entries(ARTICLE_DIAGRAMS)
      .filter(([, pls]) => pls.some((pl) => 'scenes' in pl))
      .map(([slug]) => slug)
    expect(withScenes).toEqual(
      expect.arrayContaining([
        's-chem-reagiruet-azotnaya-kislota',
        's-chem-reagiruet-sernaya-kislota',
        'fenolftalein-chto-eto',
        'permanganat-kaliya-chto-eto',
        'gidroksid-natriya-chto-eto',
      ]),
    )
  })

  it('заголовок каждой привязки есть в тексте статьи из seo-blog-drafts.json', () => {
    const drafts = JSON.parse(
      readFileSync(resolve(__dirname, '../../api/data/seo-blog-drafts.json'), 'utf8'),
    ) as { slug: string; blocks: { type: string; html?: string }[] }[]
    const norm = (s: string) =>
      s
        .replace(/<[^>]*>/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase()
    for (const d of drafts) {
      const placements = ARTICLE_DIAGRAMS[d.slug]
      if (!placements) continue
      const headings = d.blocks
        .filter((b) => b.type === 'paragraph' && b.html)
        .flatMap((b) =>
          Array.from(b.html!.matchAll(/<h[23][^>]*>([\s\S]*?)<\/h[23]>/g), (m) => norm(m[1])),
        )
      for (const pl of placements) {
        expect(
          headings.some((h) => h.startsWith(norm(pl.heading))),
          `${d.slug}: «${pl.heading}»`,
        ).toBe(true)
      }
    }
  })
})
