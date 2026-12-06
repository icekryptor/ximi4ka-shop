// ЧЕРНОВИК: юридический текст, вычитка владельцем до включения рулетки.
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import {
  ROULETTE_GREY_MAX_PRICE_RUB,
  ROULETTE_IP_DAILY_LIMIT,
  ROULETTE_POOL_RULES,
  ROULETTE_PRIZE_TTL_DAYS,
  ROULETTE_TIER_LABELS,
  ROULETTE_TIER_WEIGHTS,
  ROULETTE_TIERS,
  ROULETTE_WEIGHT_TOTAL,
} from '@ximi4ka-shop/shared/types/roulette'
import { AGE_FORMULA } from '@ximi4ka-shop/shared/content/kidsPositioning'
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
      'Условия акции: кто участвует, как получить приз, ограничения, шансы по редкости и выдача приза.',
    pathname: '/ruletka-pravila',
    type: 'website',
    locale: rawLocale,
    noindex: true,
  })
}

export default async function RouletteRulesPage({ params }: Props) {
  const { locale: rawLocale } = await params
  if (!isLocale(rawLocale)) notFound()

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
        `Акция действует с момента запуска рулетки на сайте до ${ROULETTE_END_DATE_LABEL} (дата уточняется). Организатор может завершить акцию досрочно, выключив её: новые спины прекращаются, а уже выпавшие призы можно получить в течение ${ROULETTE_PRIZE_TTL_DAYS} дней со дня спина.`,
      ],
    },
    {
      title: 'Кто участвует',
      paragraphs: [
        'В акции может участвовать любой посетитель сайта. Спин бесплатный и проходит без покупки.',
        'Приз выпадает случайно на сервере по шансам ниже; прокрутка ленты на странице только показывает уже выпавший результат.',
      ],
    },
    {
      title: 'Как получить приз',
      paragraphs: [
        `Приз закрепляется за покупателем, который вошёл или зарегистрировался в личном кабинете, и добавляется в заказ, оформленный на сайте под этим аккаунтом, если заказ на сумму от ${GIFT_THRESHOLD_RUB} ₽ оформлен в течение ${ROULETTE_PRIZE_TTL_DAYS} дней со дня спина. Для суммы считаются только товары, без подарков и дополнительных товаров, после оптовых скидок и до промокода.`,
        'Чтобы получить приз, нужно войти или зарегистрироваться в личном кабинете до оформления заказа: приз добавится к заказу сам. Гостевой заказ и заказ через «Купить в 1 клик» в акции не участвуют: такие заказы остаются без приза.',
        'Если приз не использован за срок, он сгорает.',
      ],
    },
    {
      title: 'Ограничения',
      paragraphs: [
        `Один спин на браузер. Не больше ${ROULETTE_IP_DAILY_LIMIT} спинов в сутки с одного IP-адреса.`,
        'Один приз на аккаунт и один приз на номер телефона за всю акцию.',
      ],
    },
  ]

  const h2 =
    'm-0 font-[family-name:var(--x-font-display)] text-2xl font-[600] tracking-[-0.02em] text-[var(--x-ink)]'
  const p =
    'm-0 max-w-[48rem] font-[family-name:var(--x-font-text)] text-base leading-[1.6] text-[var(--x-ink)]'

  return (
    <section className="relative px-6 pt-12 pb-24 text-[var(--x-ink)]">
      <div className="mx-auto flex max-w-[72rem] flex-col gap-10">
        <header className="flex max-w-[48rem] flex-col gap-4">
          <h1 className="m-0 font-[family-name:var(--x-font-display)] text-[clamp(2.25rem,5vw,4rem)] font-[700] leading-[1.05] tracking-[-0.03em] text-[var(--x-ink)]">
            Правила акции «Новогодняя рулетка»
          </h1>
          <p className="m-0 font-[family-name:var(--x-font-text)] text-lg text-[var(--x-ink-2)]">
            Ещё один подарок к заказу от {GIFT_THRESHOLD_RUB} ₽.
          </p>
        </header>

        {sections.map((s, i) => (
          <section key={s.title} aria-labelledby={`rule-${i}`} className="flex flex-col gap-3">
            <h2 id={`rule-${i}`} className={h2}>
              {s.title}
            </h2>
            {s.paragraphs.map((text) => (
              <p key={text} className={p}>
                {text}
              </p>
            ))}
          </section>
        ))}

        <section aria-labelledby="rule-odds" className="flex flex-col gap-3">
          <h2 id="rule-odds" className={h2}>
            Шансы и призы
          </h2>
          <p className={p}>
            Шанс зависит от редкости приза. Реактивы до {ROULETTE_GREY_MAX_PRICE_RUB} ₽ относятся к
            обычным, дороже — к необычным. Если подходящих товаров выпавшей редкости сейчас нет в
            наличии, приз выбирается из ближайшей более низкой редкости, а если и там пусто, из
            ближайшей более высокой. Если товаров нет ни в одной редкости, спин временно недоступен.
          </p>
          <div className="x-glass x-glass-frost max-w-[48rem] overflow-hidden rounded-[var(--x-radius-card)]">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left font-[family-name:var(--x-font-text)] text-base text-[var(--x-ink)]">
                <thead>
                  <tr className="border-b border-[var(--x-line)]">
                    <th className="px-4 py-3 font-[600]">Редкость</th>
                    <th className="px-4 py-3 font-[600]">Шанс</th>
                    <th className="px-4 py-3 font-[600]">Что может выпасть</th>
                  </tr>
                </thead>
                <tbody>
                  {ROULETTE_TIERS.map((tier) => (
                    <tr key={tier} className="border-b border-[var(--x-line)] align-top">
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className="inline-flex items-center gap-2">
                          <span
                            aria-hidden="true"
                            className="inline-block size-3 shrink-0 rounded-full"
                            style={{ backgroundColor: `var(--x-tier-${tier})` }}
                          />
                          {ROULETTE_TIER_LABELS[tier]}
                        </span>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {formatOddsPercent(ROULETTE_TIER_WEIGHTS[tier])}
                      </td>
                      <td className="px-4 py-3">{ROULETTE_POOL_RULES[tier]}</td>
                    </tr>
                  ))}
                  <tr>
                    <td className="px-4 py-3 font-[600]">Итого</td>
                    <td className="px-4 py-3 whitespace-nowrap font-[600]">
                      {formatOddsPercent(ROULETTE_WEIGHT_TOTAL)}
                    </td>
                    <td />
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </section>

        <section aria-labelledby="rule-prize" className="flex flex-col gap-3">
          <h2 id="rule-prize" className={h2}>
            Выдача приза
          </h2>
          <p className={p}>
            Приз-товар кладётся в той же посылке вместе с заказом, доставка приза за счёт магазина.
            Месяц полного доступа к обучающей платформе learn.ximi4ka.ru в посылку не кладётся:
            доступ открывает менеджер после оплаты заказа. Денежной замены нет: приз нельзя обменять
            на деньги или скидку. Приз не входит в сумму заказа и в кассовый чек.
          </p>
          <p className={p}>
            Если выпавший товар закончился, приз к заказу не применяется — напишите нам, и мы найдём
            решение. Если неоплаченный заказ отменён или оплата не прошла, приз можно использовать
            снова в пределах {ROULETTE_PRIZE_TTL_DAYS} дней со дня спина. Отмена оплаченного заказа
            приз не возвращает.
          </p>
        </section>

        <section aria-labelledby="rule-age" className="flex flex-col gap-3">
          <h2 id="rule-age" className={h2}>
            Возраст
          </h2>
          <p className={p}>{AGE_FORMULA}</p>
        </section>

        <p className={p}>
          Реквизиты организатора и общие условия покупки — в{' '}
          <Link href="/oferta" className="underline underline-offset-4">
            публичной оферте
          </Link>
          .
        </p>
      </div>
    </section>
  )
}
