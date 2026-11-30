import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import {
  ROULETTE_GREY_MAX_PRICE_RUB,
  ROULETTE_POOL_RULES,
  ROULETTE_TIER_LABELS,
  ROULETTE_TIER_WEIGHTS,
  ROULETTE_TIERS,
} from '@ximi4ka-shop/shared/types/roulette'
import { AGE_FORMULA } from '@ximi4ka-shop/shared/content/kidsPositioning'
import { GIFT_THRESHOLD_RUB } from '@/lib/gift'
import { formatOddsPercent, RULES_PATH } from '@/lib/roulette'

import * as pageModule from './page'
import RulesPage, { generateMetadata } from './page'

const ru = { params: Promise.resolve({ locale: 'ru' }) }

describe('RouletteRulesPage', () => {
  it('путь страницы совпадает со ссылкой из блока рулетки', () => {
    expect(RULES_PATH).toBe('/ruletka-pravila')
  })

  it('не зависит от выключателя: настройки не запрашиваются, 404 нет', async () => {
    render(await RulesPage(ru))
    expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument()
  })

  it('неизвестная локаль — 404', async () => {
    await expect(RulesPage({ params: Promise.resolve({ locale: 'xx' }) })).rejects.toThrow()
  })

  it('ISR на 60 секунд, без пререндера в сборке', () => {
    expect(pageModule.revalidate).toBe(60)
    expect('generateStaticParams' in pageModule).toBe(false)
  })

  it('metadata: noindex, nofollow', async () => {
    const meta = await generateMetadata(ru)
    expect(meta.robots).toEqual({ index: false, follow: false })
  })

  it('шансы и описания пулов — из общих констант', async () => {
    render(await RulesPage(ru))
    const text = document.body.textContent ?? ''
    for (const tier of ROULETTE_TIERS) {
      expect(text).toContain(formatOddsPercent(ROULETTE_TIER_WEIGHTS[tier]))
      expect(text).toContain(ROULETTE_TIER_LABELS[tier])
      expect(text).toContain(ROULETTE_POOL_RULES[tier])
    }
    expect(text).toContain(`${ROULETTE_GREY_MAX_PRICE_RUB} ₽`)
  })

  it('условия: порог, YCP, один спин, без денег, доставка, возраст', async () => {
    render(await RulesPage(ru))
    const text = document.body.textContent ?? ''
    expect(text).toContain(`${GIFT_THRESHOLD_RUB} ₽`)
    expect(text).toContain('Купить в 1 клик')
    expect(text).toMatch(/один спин/i)
    expect(text).toMatch(/денежной замены нет/i)
    expect(text).toMatch(/за счёт магазина/i)
    expect(text).toMatch(/в той же посылке/i)
    expect(text).toContain('31 января 2027 года')
    expect(text).toContain(AGE_FORMULA)
  })

  it('организатор назван, реквизиты — ссылкой на оферту, ИНН нет', async () => {
    render(await RulesPage(ru))
    expect(document.body.textContent).toContain(
      'Индивидуальный предприниматель Аистов Василий Андреевич',
    )
    expect(screen.getByRole('link', { name: /оферт/i })).toHaveAttribute('href', '/oferta')
    expect(document.body.textContent).not.toMatch(/ИНН|ОГРНИП/)
  })
})
