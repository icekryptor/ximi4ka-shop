import { describe, it, expect } from 'vitest'
import {
  ARTICLE_DIAGRAMS,
  ARTICLE_DIAGRAM_NAMES,
  placeArticleDiagrams,
  type ArticleSegment,
} from './articleDiagrams'

const p = (html: string) => ({ type: 'paragraph', html })

function shape(segments: ArticleSegment[]): string[] {
  return segments.map((s) =>
    s.kind === 'diagram' ? `diagram:${s.name}` : `blocks:${s.blocks.length}`,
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

describe('ARTICLE_DIAGRAMS', () => {
  it('ссылается только на существующие схемы', () => {
    for (const placements of Object.values(ARTICLE_DIAGRAMS)) {
      for (const pl of placements) expect(ARTICLE_DIAGRAM_NAMES).toContain(pl.diagram)
    }
  })
})
