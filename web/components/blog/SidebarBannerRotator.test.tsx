import { afterEach, describe, it, expect } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { SidebarBannerRotator, bannerIndex, readingProgress } from './SidebarBannerRotator'

afterEach(() => {
  cleanup()
  document.body.innerHTML = ''
})

describe('readingProgress / bannerIndex', () => {
  it('статья делится на равные части по числу баннеров', () => {
    // Экран 1000px: линия чтения на 400px. Колонка 3000px.
    expect(bannerIndex(readingProgress(400, 3000, 1000), 3)).toBe(0) // только началась
    expect(bannerIndex(readingProgress(400 - 1100, 3000, 1000), 3)).toBe(1) // ~37%
    expect(bannerIndex(readingProgress(400 - 2100, 3000, 1000), 3)).toBe(2) // ~70%
    expect(bannerIndex(readingProgress(-10000, 3000, 1000), 3)).toBe(2) // ниже статьи
    expect(bannerIndex(readingProgress(5000, 3000, 1000), 3)).toBe(0) // выше статьи
  })

  it('один баннер и пустая колонка — всегда первый', () => {
    expect(bannerIndex(0.9, 1)).toBe(0)
    expect(readingProgress(0, 0, 800)).toBe(0)
  })
})

describe('SidebarBannerRotator', () => {
  const renderRotator = () =>
    render(
      <SidebarBannerRotator labels={['Наборы', 'Платформа', 'Telegram']}>
        <p>A</p>
        <p>B</p>
        <p>C</p>
      </SidebarBannerRotator>,
    )
  const active = (container: HTMLElement) =>
    Array.from(container.querySelectorAll('[data-banner-slot]')).map((el) =>
      el.getAttribute('data-active'),
    )

  it('без колонки статьи показывает первый баннер, остальные в разметке', () => {
    const { container } = renderRotator()
    expect(active(container)).toEqual(['true', 'false', 'false'])
    expect(screen.getByText('C')).toBeInTheDocument()
  })

  it('точка переключает баннер вручную', () => {
    const { container } = renderRotator()
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: 'Показать: Telegram' }))
    })
    expect(active(container)).toEqual(['false', 'false', 'true'])
    expect(screen.getByRole('button', { name: 'Показать: Telegram' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
  })

  it('по прокрутке колонки статьи переходит к следующему баннеру', async () => {
    const column = document.createElement('div')
    column.setAttribute('data-blog-article-column', '')
    let top = 400
    column.getBoundingClientRect = () => ({ top, height: 3000 }) as DOMRect
    document.body.appendChild(column)
    const { container } = renderRotator()
    expect(active(container)).toEqual(['true', 'false', 'false'])
    top = -1700 // прочитано ~70%
    act(() => {
      window.dispatchEvent(new Event('resize'))
    })
    await waitFor(() => expect(active(container)).toEqual(['false', 'false', 'true']))
  })

  it('смена баннера анимируется только без prefers-reduced-motion', () => {
    const { container } = renderRotator()
    const slot = container.querySelector('[data-banner-slot]')!
    expect(slot.className).toContain('motion-reduce:transition-none')
  })
})
