import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import {
  ROULETTE_GREY_MAX_PRICE_RUB,
  ROULETTE_IP_DAILY_LIMIT,
  ROULETTE_PRIZE_TTL_DAYS,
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

  it('нет автоспина и «оплаченного заказа»: участвует любой посетитель, спин без покупки', async () => {
    render(await RulesPage(ru))
    const text = document.body.textContent ?? ''
    expect(text).not.toMatch(
      /автоматическ|минут после оплаты|оплаченный на сайте заказ|заказы, оплаченные после/i,
    )
    expect(text).toMatch(/любой посетитель сайта/i)
    expect(text).toMatch(/без покупки/i)
  })

  it('приз: вход в кабинет, заказ от порога, 7 дней со спина; гость и «Купить в 1 клик» — без приза', async () => {
    render(await RulesPage(ru))
    const text = document.body.textContent ?? ''
    expect(text).toMatch(/войти или зарегистрироваться в личном кабинете/i)
    expect(text).toContain(`заказ на сумму от ${GIFT_THRESHOLD_RUB} ₽`)
    expect(text).toMatch(
      /без подарков и дополнительных товаров, после оптовых скидок и до промокода/,
    )
    expect(text).toContain(`в течение ${ROULETTE_PRIZE_TTL_DAYS} дней со дня спина`)
    expect(text).toMatch(/гостевой заказ/i)
    expect(text).toContain('«Купить в 1 клик»')
    expect(text).toMatch(/без приза/)
  })

  it('ограничения: один спин на браузер, три в сутки с IP, один приз на аккаунт, один на телефон', async () => {
    render(await RulesPage(ru))
    const text = document.body.textContent ?? ''
    expect(text).toMatch(/один спин на браузер/i)
    expect(ROULETTE_IP_DAILY_LIMIT).toBe(3)
    expect(text).toContain(`Не больше ${ROULETTE_IP_DAILY_LIMIT} спинов в сутки с одного IP-адреса`)
    expect(text).toMatch(/один приз на аккаунт/i)
    expect(text).toMatch(/один приз на номер телефона/i)
  })

  it('товар закончился — «напишите нам»; возврат приза только при неоплаченном заказе', async () => {
    render(await RulesPage(ru))
    const text = document.body.textContent ?? ''
    expect(text).toMatch(/закончился[^.]*напишите нам/i)
    expect(text).toContain(
      `Если неоплаченный заказ отменён или оплата не прошла, приз можно использовать снова в пределах ${ROULETTE_PRIZE_TTL_DAYS} дней`,
    )
    expect(text).toMatch(/отмена оплаченного заказа приз не возвращает/i)
  })

  it('вёрстка без lj-классов и font-[900]', async () => {
    const { container } = render(await RulesPage(ru))
    const html = container.innerHTML
    expect(html).not.toMatch(/lj-|font-\[900\]/)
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
    expect(text).toMatch(/ни в одной редкости, спин временно недоступен/)
  })

  it('сроки: дата уточняется; выключение — новых спинов нет, выпавшие призы живут свои 7 дней', async () => {
    render(await RulesPage(ru))
    const text = document.body.textContent ?? ''
    expect(text).toContain('(дата уточняется)')
    expect(text).toMatch(/досрочно/)
    expect(text).toMatch(/новые спины прекращаются/)
    expect(text).toContain(`в течение ${ROULETTE_PRIZE_TTL_DAYS} дней со дня спина`)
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

  it('условия: порог, без денег, доставка, чек, возраст, дата', async () => {
    render(await RulesPage(ru))
    const text = document.body.textContent ?? ''
    expect(text).toContain(`от ${GIFT_THRESHOLD_RUB} ₽`)
    expect(text).toMatch(/денежной замены нет/i)
    expect(text).toMatch(/за счёт магазина/i)
    expect(text).toMatch(/в той же посылке/i)
    // нефизический приз — не посылкой: доступ к платформе после оплаты
    expect(text).toMatch(/learn\.ximi4ka\.ru в посылку не кладётся/)
    expect(text).toMatch(/доступ открывает менеджер после оплаты заказа/)
    expect(text).not.toMatch(/только товаром/)
    expect(text).toMatch(/не входит[^.]*кассовый чек/i)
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
