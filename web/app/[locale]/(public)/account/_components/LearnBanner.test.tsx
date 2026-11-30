import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { LearnBanner } from './LearnBanner'
import { LEARN_URL } from '@/lib/promoSlides'

afterEach(cleanup)

describe('LearnBanner', () => {
  it('заголовок и ссылка на обучающую платформу в новой вкладке', () => {
    render(<LearnBanner />)
    expect(screen.getByRole('heading', { name: 'Обучающая платформа' })).toBeInTheDocument()
    const link = screen.getByRole('link', { name: /Перейти на платформу/ })
    expect(link).toHaveAttribute('href', LEARN_URL)
    expect(link).toHaveAttribute('target', '_blank')
    expect(link.getAttribute('rel')).toContain('noopener')
  })

  it('говорит, что вход тем же аккаунтом', () => {
    render(<LearnBanner />)
    expect(screen.getByText(/тем же аккаунтом/)).toBeInTheDocument()
  })
})
