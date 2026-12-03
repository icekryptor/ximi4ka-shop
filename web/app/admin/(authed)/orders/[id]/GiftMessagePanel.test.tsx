import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { GiftMessagePanel } from './GiftMessagePanel'

describe('<GiftMessagePanel>', () => {
  it('показывает заголовок и текст с сохранёнными переносами', () => {
    render(<GiftMessagePanel message={'Строка 1\nСтрока 2'} />)
    expect(screen.getByRole('heading', { name: 'Текст открытки' })).toBeInTheDocument()
    const text = screen.getByTestId('gift-message-text')
    expect(text.textContent).toBe('Строка 1\nСтрока 2')
    expect(text.className).toContain('whitespace-pre-line')
    expect(text.className).toContain('break-words')
  })

  it('без текста не рисует ничего', () => {
    const a = render(<GiftMessagePanel message={null} />)
    expect(a.container).toBeEmptyDOMElement()
    const b = render(<GiftMessagePanel message={undefined} />)
    expect(b.container).toBeEmptyDOMElement()
    const c = render(<GiftMessagePanel message="" />)
    expect(c.container).toBeEmptyDOMElement()
  })

  it('разметку выводит текстом, не тегами', () => {
    const { container } = render(<GiftMessagePanel message="<b>x</b>" />)
    expect(screen.getByTestId('gift-message-text').textContent).toBe('<b>x</b>')
    expect(container.querySelector('b')).toBeNull()
  })
})
