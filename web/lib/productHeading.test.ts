import { describe, it, expect } from 'vitest'
import { productHeading } from './productHeading'

const base = { name: 'Химичка 3.0', h1: null, translations: {} }

describe('productHeading — полный заголовок товара', () => {
  it('берёт h1, если он задан', () => {
    expect(productHeading({ ...base, h1: 'Набор химика для опытов Химичка 3.0' })).toBe(
      'Набор химика для опытов Химичка 3.0',
    )
  })

  it('пустой или пробельный h1 — короткое название', () => {
    expect(productHeading(base)).toBe('Химичка 3.0')
    expect(productHeading({ ...base, h1: '   ' })).toBe('Химичка 3.0')
    expect(productHeading({ name: 'Химичка 3.0', translations: {} })).toBe('Химичка 3.0')
  })

  it('обрезает пробелы по краям', () => {
    expect(productHeading({ ...base, h1: '  Набор химика  ' })).toBe('Набор химика')
  })

  it('en: свой h1 из переводов, без него — переведённое имя, а не русский h1', () => {
    const product = {
      name: 'Химичка 3.0',
      h1: 'Набор химика для опытов Химичка 3.0',
      translations: { en: { name: 'Khimichka 3.0' } },
    }
    expect(productHeading(product, 'en')).toBe('Khimichka 3.0')
    expect(
      productHeading(
        { ...product, translations: { en: { name: 'Khimichka 3.0', h1: 'Chemistry kit' } } },
        'en',
      ),
    ).toBe('Chemistry kit')
  })
})
