import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import {
  ROULETTE_AUTOSPIN_AFTER_MS,
  ROULETTE_GREY_MAX_PRICE_RUB,
  ROULETTE_STUCK_FALLBACK_MS,
  ROULETTE_POOL_RULES,
  ROULETTE_TIER_LABELS,
  ROULETTE_TIER_WEIGHTS,
  ROULETTE_TIERS,
  ROULETTE_WEIGHT_TOTAL,
} from '@ximi4ka-shop/shared/types/roulette'
import { AGE_FORMULA } from '@ximi4ka-shop/shared/content/kidsPositioning'
import { GIFT_THRESHOLD_RUB } from '@/lib/giftThreshold'
import { formatOddsPercent, RULES_PATH } from '@/lib/roulette'

const getPublicSettings = vi.hoisted(() => vi.fn())
vi.mock('@/lib/api', async (importActual) => ({
  ...(await importActual<typeof import('@/lib/api')>()),
  getPublicSettings,
}))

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
    expect(getPublicSettings).not.toHaveBeenCalled()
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
    expect(meta.alternates).toBeUndefined()
  })

  it('автоспин: минуты из константы', async () => {
    render(await RulesPage(ru))
    const minutes = Math.round(ROULETTE_AUTOSPIN_AFTER_MS / 60_000)
    expect(document.body.textContent).toContain(`в течение ${minutes} минут после оплаты`)
  })

  it('веса в сумме дают общий вес, на странице «Итого 100 %»', async () => {
    const sum = ROULETTE_TIERS.reduce((a, t) => a + ROULETTE_TIER_WEIGHTS[t], 0)
    expect(sum).toBe(ROULETTE_WEIGHT_TOTAL)
    render(await RulesPage(ru))
    const row = screen.getByText('Итого').closest('tr')
    expect(row).toHaveTextContent(formatOddsPercent(ROULETTE_WEIGHT_TOTAL))
    expect(row).toHaveTextContent('100 %')
  })

  it('запасные правила: ниже, затем выше, затем заказ без приза', async () => {
    render(await RulesPage(ru))
    const text = document.body.textContent ?? ''
    expect(text).toMatch(/более низкой редкости, а если и там пусто, из ближайшей более высокой/)
    expect(text).toMatch(/ни в одной редкости, спин не проводится и заказ уходит без приза/)
  })

  it('сроки, отмена и запуск', async () => {
    render(await RulesPage(ru))
    const text = document.body.textContent ?? ''
    expect(text).toContain('(дата уточняется)')
    expect(text).toContain('выключив её: спины по уже оплаченным заказам сохраняются')
    expect(text).toContain('оплаченные после её запуска')
    expect(text).not.toContain('отменён до спина')
  })

  it('без приза: спин не прошёл за час по техническим причинам или призов нет ни в одной редкости', async () => {
    render(await RulesPage(ru))
    const minutes = Math.round(ROULETTE_STUCK_FALLBACK_MS / 60_000)
    expect(minutes).toBe(60)
    expect(document.body.textContent).toContain(
      `Если спин не удаётся провести в течение ${minutes} минут после оплаты по техническим причинам или призов нет в наличии ни в одной редкости, заказ отправляется без приза.`,
    )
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
    expect(text).toContain('от 2900 ₽')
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
