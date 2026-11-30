import { afterEach, describe, it, expect } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { ARTICLE_DIAGRAM_NAMES } from '@/lib/articleDiagrams'
import { ArticleDiagram } from './ArticleDiagram'
import { parseSide } from './EquationList'

afterEach(() => {
  cleanup()
})

describe('ArticleDiagram', () => {
  it.each(ARTICLE_DIAGRAM_NAMES)('схема %s рисуется в рамке с заголовком', (name) => {
    const { container } = render(<ArticleDiagram name={name} />)
    const figure = container.querySelector('figure[data-article-diagram]')
    expect(figure).not.toBeNull()
    expect(figure!.textContent).toContain('Схема')
    // Заголовок схемы — не h2/h3: не попадает в оглавление и структуру статьи.
    expect(figure!.querySelector('h2, h3')).toBeNull()
  })

  it('уравнение доступно скринридеру целиком', () => {
    render(<ArticleDiagram name="sulfuric-equations" />)
    expect(screen.getByText('Zn + H₂SO₄ = ZnSO₄ + H₂↑')).toHaveClass('sr-only')
  })

  it('отмечает газ, осадок и воду', () => {
    const { container } = render(<ArticleDiagram name="sulfuric-equations" />)
    const marks = Array.from(container.querySelectorAll('[data-substance-mark]')).map((el) =>
      el.getAttribute('data-substance-mark'),
    )
    expect(marks).toContain('gas')
    expect(marks).toContain('precipitate')
    expect(marks).toContain('water')
  })
})

describe('parseSide', () => {
  it('разбирает коэффициенты и признаки веществ', () => {
    expect(parseSide('Cu(NO₃)₂ + 2NO₂↑ + 2H₂O')).toEqual([
      { coefficient: '', formula: 'Cu(NO₃)₂', mark: null },
      { coefficient: '2', formula: 'NO₂↑', mark: 'gas' },
      { coefficient: '2', formula: 'H₂O', mark: 'water' },
    ])
    expect(parseSide('BaSO₄↓ + 2HCl')).toEqual([
      { coefficient: '', formula: 'BaSO₄↓', mark: 'precipitate' },
      { coefficient: '2', formula: 'HCl', mark: null },
    ])
  })
})
