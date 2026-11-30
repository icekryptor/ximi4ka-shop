import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import {
  ROULETTE_AUTOSPIN_AFTER_MS,
  ROULETTE_GREY_MAX_PRICE_RUB,
  ROULETTE_POOL_RULES,
  ROULETTE_STUCK_FALLBACK_MS,
  ROULETTE_TIER_LABELS,
  ROULETTE_TIER_WEIGHTS,
  ROULETTE_TIERS,
  ROULETTE_WEIGHT_TOTAL,
} from '@ximi4ka-shop/shared/types/roulette'
import { AGE_FORMULA } from '@ximi4ka-shop/shared/content/kidsPositioning'
import { LabSection } from '@/components/ui/LabSection'
import { GIFT_THRESHOLD_RUB } from '@/lib/giftThreshold'
import { isLocale } from '@/lib/i18n'
import { buildMetadata } from '@/lib/metadata'
import { formatOddsPercent } from '@/lib/roulette'

// Страница не читает настройки и не зависит от выключателя рулетки: владелец вычитывает
// текст до включения, а уже выданные спины ссылаются сюда и после выключения.
// Без generateStaticParams: образ собирается без доступа к api (как на /himikoiny).
export const revalidate = 60

/** ЧЕРНОВИК: дата окончания акции — уточнить у владельца. */
const ROULETTE_END_DATE_LABEL = '31 января 2027 года'

interface Props {
  params: Promise<{ locale: string }>
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale: rawLocale } = await params
  if (!isLocale(rawLocale)) notFound()
  // noindex: buildMetadata оставляет только robots (без canonical и hreflang).
  return buildMetadata({
    title: 'Правила акции «Новогодняя рулетка» — Химичка',
    metaDescription:
      'Условия акции: кто участвует, как проходит спин, шансы по редкости и как выдаётся приз.',
    pathname: '/ruletka-pravila',
    type: 'website',
    locale: rawLocale,
    noindex: true,
  })
}

export default async function RouletteRulesPage({ params }: Props) {
  const { locale: rawLocale } = await params
  if (!isLocale(rawLocale)) notFound()

  const autospinMinutes = Math.round(ROULETTE_AUTOSPIN_AFTER_MS / 60_000)
  const stuckMinutes = Math.round(ROULETTE_STUCK_FALLBACK_MS / 60_000)
  const sections: { title: string; paragraphs: string[] }[] = [
    {
      title: 'Организатор',
      paragraphs: [
        'Индивидуальный предприниматель Аистов Василий Андреевич, интернет-магазин «Химичка».',
      ],
    },
    {
      title: 'Сроки',
      paragraphs: [
        `Акция действует с момента запуска рулетки на сайте до ${ROULETTE_END_DATE_LABEL} (дата уточняется). Организатор может завершить акцию раньше, выключив её: спины по уже оплаченным заказам сохраняются.`,
        'В акции участвуют заказы, оплаченные после её запуска.',
      ],
    },
    {
      title: 'Кто участвует',
      paragraphs: [
        `В акции участвует каждый оплаченный на сайте заказ на сумму от ${GIFT_THRESHOLD_RUB} ₽ (без подарков и дополнительных товаров, после скидок и до промокода).`,
        'Заказы, оформленные через «Купить в 1 клик», в акции не участвуют.',
      ],
    },
    {
      title: 'Как проходит спин',
      paragraphs: [
        `На один заказ полагается один спин. Покупатель нажимает «Крутить» на странице заказа. Если не нажать в течение ${autospinMinutes} минут после оплаты, спин выполнится автоматически, результат от этого не зависит.`,
        `Если спин не удаётся провести в течение ${stuckMinutes} минут после оплаты по техническим причинам или призов нет в наличии ни в одной редкости, заказ отправляется без приза.`,
        'Приз определяется случайно на сервере по шансам ниже; прокрутка ленты на странице только показывает уже выпавший результат.',
      ],
    },
  ]

  return (
    <LabSection variant="cream" className="px-6 pt-12 pb-24">
      <div className="mx-auto flex max-w-[var(--max-lj-content)] flex-col gap-10">
        <header className="flex max-w-[48rem] flex-col gap-4">
          <h1 className="font-lj-display text-[clamp(2.25rem,5vw,4rem)] font-[900] leading-[0.95] tracking-[-0.045em]">
            Правила акции «Новогодняя рулетка»
          </h1>
          <p className="font-lj-body text-lg opacity-80">
            Ещё один подарок к заказу от {GIFT_THRESHOLD_RUB} ₽.
          </p>
        </header>

        {sections.map((s, i) => (
          <section key={s.title} aria-labelledby={`rule-${i}`} className="flex flex-col gap-3">
            <h2 id={`rule-${i}`} className="font-lj-display text-2xl font-[700] tracking-[-0.03em]">
              {s.title}
            </h2>
            {s.paragraphs.map((p) => (
              <p key={p} className="m-0 max-w-[48rem] font-lj-body text-base leading-[1.6]">
                {p}
              </p>
            ))}
          </section>
        ))}

        <section aria-labelledby="rule-odds" className="flex flex-col gap-3">
          <h2 id="rule-odds" className="font-lj-display text-2xl font-[700] tracking-[-0.03em]">
            Шансы и призы
          </h2>
          <p className="m-0 max-w-[48rem] font-lj-body text-base leading-[1.6]">
            Шанс зависит от редкости приза. Реактивы до {ROULETTE_GREY_MAX_PRICE_RUB} ₽ относятся к
            обычным, дороже — к необычным. Если подходящих товаров выпавшей редкости сейчас нет в
            наличии, приз выбирается из ближайшей более низкой редкости, а если и там пусто, из
            ближайшей более высокой. Если товаров нет ни в одной редкости, спин не проводится и
            заказ уходит без приза.
          </p>
          <div className="max-w-[48rem] overflow-x-auto">
            <table className="w-full border-collapse text-left font-lj-body text-base">
              <thead>
                <tr className="border-b border-[var(--color-lj-ink)]/30">
                  <th className="py-2 pr-4 font-[600]">Редкость</th>
                  <th className="py-2 pr-4 font-[600]">Шанс</th>
                  <th className="py-2 font-[600]">Что может выпасть</th>
                </tr>
              </thead>
              <tbody>
                {ROULETTE_TIERS.map((tier) => (
                  <tr key={tier} className="border-b border-[var(--color-lj-ink)]/15 align-top">
                    <td className="py-2 pr-4">{ROULETTE_TIER_LABELS[tier]}</td>
                    <td className="py-2 pr-4 whitespace-nowrap">
                      {formatOddsPercent(ROULETTE_TIER_WEIGHTS[tier])}
                    </td>
                    <td className="py-2">{ROULETTE_POOL_RULES[tier]}</td>
                  </tr>
                ))}
                <tr>
                  <td className="py-2 pr-4 font-[600]">Итого</td>
                  <td className="py-2 pr-4 whitespace-nowrap font-[600]">
                    {formatOddsPercent(ROULETTE_WEIGHT_TOTAL)}
                  </td>
                  <td />
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <section aria-labelledby="rule-prize" className="flex flex-col gap-3">
          <h2 id="rule-prize" className="font-lj-display text-2xl font-[700] tracking-[-0.03em]">
            Выдача приза
          </h2>
          <p className="m-0 max-w-[48rem] font-lj-body text-base leading-[1.6]">
            Приз выдаётся только товаром и кладётся в той же посылке вместе с заказом. Доставка
            приза за счёт магазина. Денежной замены нет: приз нельзя обменять на деньги или скидку.
            Приз не входит в сумму заказа и в кассовый чек.
          </p>
        </section>

        <section aria-labelledby="rule-age" className="flex flex-col gap-3">
          <h2 id="rule-age" className="font-lj-display text-2xl font-[700] tracking-[-0.03em]">
            Возраст
          </h2>
          <p className="m-0 max-w-[48rem] font-lj-body text-base leading-[1.6]">{AGE_FORMULA}</p>
        </section>

        <p className="m-0 max-w-[48rem] font-lj-body text-base leading-[1.6]">
          Реквизиты организатора и общие условия покупки — в{' '}
          <Link href="/oferta" className="underline underline-offset-4">
            публичной оферте
          </Link>
          .
        </p>
      </div>
    </LabSection>
  )
}
