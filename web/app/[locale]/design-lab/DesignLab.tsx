'use client'

import { useState, type PointerEvent, type ReactNode } from 'react'
import Link from 'next/link'
import {
  Atom,
  FlaskConical,
  GraduationCap,
  MonitorPlay,
  ShoppingBag,
  Sparkles,
  Zap,
  type LucideIcon,
} from 'lucide-react'

type Option<T extends string> = { id: T; label: string }

const DISPLAYS = [
  { id: 'geo', label: 'Геологика' },
  { id: 'poster', label: 'Плакат' },
  { id: 'heavy', label: 'Dela' },
  { id: 'druk', label: 'Druk Wide' },
] as const satisfies readonly Option<string>[]

// Жирность заголовков. «Шкала» — утверждённая: Mega 800, H1 700, H2 и мельче 600.
// У Dela Gothic One одно начертание — на неё не влияет.
const WEIGHTS = [
  { id: 'scale', label: 'Шкала' },
  { id: '500', label: '500' },
  { id: '600', label: '600' },
  { id: '700', label: '700' },
  { id: '800', label: '800' },
  { id: '900', label: '900' },
] as const satisfies readonly Option<string>[]

const TEXTS = [
  { id: 'golos', label: 'Golos' },
  { id: 'onest', label: 'Onest' },
  { id: 'manrope', label: 'Manrope' },
  { id: 'gilroy', label: 'Gilroy' },
  { id: 'montserrat', label: 'Montserrat' },
  { id: 'jost', label: 'Jost' },
  { id: 'ttnorms', label: 'TT Norms' },
  { id: 'suisse', label: 'Suisse' },
  { id: 'graphik', label: 'Graphik' },
] as const satisfies readonly Option<string>[]

const VARIANTS = [
  { id: '1', label: 'Схемы 1' },
  { id: '2', label: 'Схемы 2' },
] as const satisfies readonly Option<string>[]

type Product = {
  theme: string
  name: string
  tagline: string
  price: string
  formula: string
  Icon: LucideIcon
}

const PRODUCTS: Product[] = [
  {
    theme: 'himichka-30',
    name: 'Химичка 3.0',
    tagline: 'Большая домашняя лаборатория: 30+ реактивов и 100 опытов',
    price: '4 990',
    formula: 'CuSO₄ + 2NaOH',
    Icon: FlaskConical,
  },
  {
    theme: 'elektrohimichka',
    name: 'Электрохимичка',
    tagline: 'Электролиз, гальваника и батарейки своими руками',
    price: '3 490',
    formula: '2H₂O → 2H₂ + O₂',
    Icon: Zap,
  },
  {
    theme: 'mini-himichka',
    name: 'Мини-Химичка',
    tagline: 'Компактный набор, чтобы попробовать химию на вкус',
    price: '1 990',
    formula: 'Fe + S → FeS',
    Icon: Atom,
  },
  {
    theme: 'oge',
    name: 'Набор для ОГЭ',
    tagline: 'Все реакции практической части экзамена',
    price: '2 990',
    formula: 'BaCl₂ + H₂SO₄',
    Icon: GraduationCap,
  },
  {
    theme: 'learn',
    name: 'Платформа',
    tagline: 'Видеоуроки и виртуальная лаборатория к каждому опыту',
    price: '0',
    formula: 'learn.ximi4ka.ru',
    Icon: MonitorPlay,
  },
]

const SPECTRUM = ['violet', 'magenta', 'coral', 'amber', 'lime', 'cyan', 'blue'] as const

const TYPE_SCALE = [
  { cls: 'lab-display lab-mega', label: 'Mega', sample: 'Реакция' },
  { cls: 'lab-display lab-h1', label: 'H1', sample: 'Химия, которую видно' },
  { cls: 'lab-display lab-h2', label: 'H2', sample: 'Опыты, которые получаются' },
  { cls: 'lab-display lab-h3', label: 'H3', sample: 'Что лежит в коробке' },
]

/** Наклон карточки за указателем: пишет углы в --x-rx / --x-ry (см. .x-tilt). */
function tilt(event: PointerEvent<HTMLElement>) {
  if (event.pointerType !== 'mouse') return
  const el = event.currentTarget
  const rect = el.getBoundingClientRect()
  const x = (event.clientX - rect.left) / rect.width - 0.5
  const y = (event.clientY - rect.top) / rect.height - 0.5
  el.style.setProperty('--x-ry', `${(x * 14).toFixed(2)}deg`)
  el.style.setProperty('--x-rx', `${(-y * 12).toFixed(2)}deg`)
}

function resetTilt(event: PointerEvent<HTMLElement>) {
  event.currentTarget.style.setProperty('--x-ry', '0deg')
  event.currentTarget.style.setProperty('--x-rx', '0deg')
}

function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: readonly Option<T>[]
  value: T
  onChange: (value: T) => void
}) {
  return (
    <div className="flex items-center gap-2">
      <span className="lab-caps text-[var(--x-ink-3)]">{label}</span>
      <div className="lab-seg" role="group" aria-label={label}>
        {options.map((option) => (
          <button
            key={option.id}
            type="button"
            aria-pressed={option.id === value}
            onClick={() => onChange(option.id)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  )
}

function Prism() {
  return (
    <div className="x-prism-scene" aria-hidden="true">
      <div className="x-prism">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <i key={i} style={{ '--i': i } as React.CSSProperties} />
        ))}
        <b />
        <b />
      </div>
    </div>
  )
}

function SectionTitle({ eyebrow, children }: { eyebrow: string; children: ReactNode }) {
  return (
    <header className="mb-8 flex flex-col gap-2">
      <span className="lab-caps text-[var(--theme-accent)]">{eyebrow}</span>
      <h2 className="lab-display lab-h2">{children}</h2>
    </header>
  )
}

function ProductCard({ product }: { product: Product }) {
  const { Icon } = product
  return (
    <div className="x-tilt-scene" data-theme={product.theme}>
      <article
        className="x-tilt x-aurora flex h-full flex-col gap-4 rounded-[var(--x-radius-lg)] p-4"
        onPointerMove={tilt}
        onPointerLeave={resetTilt}
      >
        <div className="x-tilt-pop x-shape-shadow">
          <div className="x-cut x-gradient grid aspect-[4/3] place-items-center">
            <Icon className="size-16 text-[var(--theme-on-accent)]" strokeWidth={1.25} />
          </div>
        </div>
        <div className="x-glass x-glass-frost flex grow flex-col gap-3 rounded-[var(--x-radius-md)] p-4">
          <span className="lab-chip lab-chip-soft lab-mono self-start">{product.formula}</span>
          <h3 className="lab-display lab-h3">{product.name}</h3>
          <p className="grow text-[length:var(--x-text-small)] text-[var(--x-ink-2)]">
            {product.tagline}
          </p>
          <div className="flex items-center justify-between gap-2">
            <span className="lab-display lab-h3 lab-mono">{product.price} ₽</span>
            <button type="button" className="lab-btn lab-btn-accent" aria-label="В корзину">
              <ShoppingBag className="size-5" />
            </button>
          </div>
        </div>
      </article>
    </div>
  )
}

export function DesignLab() {
  const [display, setDisplay] = useState<(typeof DISPLAYS)[number]['id']>('geo')
  const [weight, setWeight] = useState<(typeof WEIGHTS)[number]['id']>('scale')
  const [text, setText] = useState<(typeof TEXTS)[number]['id']>('onest')
  const [variant, setVariant] = useState<(typeof VARIANTS)[number]['id']>('1')
  const [focus, setFocus] = useState(PRODUCTS[0].theme)
  const focused = PRODUCTS.find((product) => product.theme === focus) ?? PRODUCTS[0]

  return (
    <div
      className="lab min-h-screen pb-40"
      data-theme="brand"
      data-display={display}
      data-text={text}
      style={
        weight === 'scale' ? undefined : ({ '--lab-display-weight': weight } as React.CSSProperties)
      }
      data-variant={variant}
    >
      {/* ── Первый экран: шапка, герой, призма ─────────────────────────────── */}
      <section className="x-aurora px-4 pt-4 pb-16 md:px-8 md:pb-24">
        <div className="x-glass x-glass-thin sticky top-4 z-20 mx-auto flex max-w-6xl items-center justify-between gap-4 rounded-[var(--x-radius-full)] py-2 pr-2 pl-6">
          <span className="lab-display text-xl">ХИМИЧКА</span>
          <nav className="hidden gap-6 text-[length:var(--x-text-small)] font-medium md:flex">
            <span>Наборы</span>
            <span>Реактивы</span>
            <span>Блог</span>
            <span>Платформа</span>
          </nav>
          <button type="button" className="lab-btn lab-btn-accent">
            <ShoppingBag className="size-5" /> Корзина
          </button>
        </div>

        <div className="mx-auto mt-12 grid max-w-6xl items-center gap-12 md:mt-20 md:grid-cols-[1.4fr_1fr]">
          <div className="flex flex-col items-start gap-6">
            <span className="lab-chip lab-chip-counter">
              <Sparkles className="size-4" /> Дизайн-система 2026
            </span>
            <h1 className="lab-display lab-mega">
              Химия, которую <span className="x-gradient-text">видно</span>
            </h1>
            <p className="lab-lead max-w-xl">
              Настоящие реактивы, понятные инструкции и опыты, которые получаются с первого раза.
              Для тех, кому 14 и больше.
            </p>
            <div className="flex flex-wrap gap-3">
              <button type="button" className="lab-btn lab-btn-accent">
                Выбрать набор
              </button>
              <button type="button" className="lab-btn lab-btn-glass x-glass x-glass-thin">
                Как это работает
              </button>
            </div>
          </div>
          <div className="relative grid min-h-72 place-items-center">
            <Prism />
            <div className="x-glass x-glass-frost absolute top-0 right-0 rounded-[var(--x-radius-md)] px-4 py-3">
              <div className="lab-display lab-h3 lab-mono">100+</div>
              <div className="text-[length:var(--x-text-small)] text-[var(--x-ink-2)]">опытов</div>
            </div>
            <div className="x-glass x-glass-frost absolute bottom-0 left-0 rounded-[var(--x-radius-md)] px-4 py-3">
              <div className="lab-display lab-h3 lab-mono">pH 7,4</div>
              <div className="text-[length:var(--x-text-small)] text-[var(--x-ink-2)]">
                всё под контролем
              </div>
            </div>
          </div>
        </div>
      </section>

      <div className="mx-auto flex max-w-6xl flex-col gap-20 px-4 pt-20 md:px-8">
        {/* ── Типографика ──────────────────────────────────────────────────── */}
        <section>
          <SectionTitle eyebrow="01 · Шрифты">Типографика</SectionTitle>
          <div className="flex flex-col gap-6">
            {TYPE_SCALE.map((row) => (
              <div
                key={row.label}
                className="grid gap-2 border-t border-[var(--x-line)] pt-4 md:grid-cols-[6rem_1fr]"
              >
                <span className="lab-caps text-[var(--x-ink-3)]">{row.label}</span>
                <span className={row.cls}>{row.sample}</span>
              </div>
            ))}
            <div className="grid gap-2 border-t border-[var(--x-line)] pt-4 md:grid-cols-[6rem_1fr]">
              <span className="lab-caps text-[var(--x-ink-3)]">Текст</span>
              <div className="flex max-w-2xl flex-col gap-3">
                <p className="lab-lead">
                  Медный купорос растворяется в воде и окрашивает её в голубой цвет. Добавьте щёлочь
                  — выпадет синий осадок гидроксида меди.
                </p>
                <p>
                  Каждый опыт в наборе разобран по шагам: что взять, сколько отмерить, что должно
                  получиться и почему. В инструкции есть уравнения реакций, правила безопасности и
                  ссылки на видеоразборы. Цена набора — 4 990 ₽, доставка СДЭК от 2 дней.
                </p>
                <p className="lab-mono text-[length:var(--x-text-small)] text-[var(--x-ink-2)]">
                  CuSO₄ + 2NaOH → Cu(OH)₂↓ + Na₂SO₄ · 0123456789
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* ── Цвет ─────────────────────────────────────────────────────────── */}
        <section>
          <SectionTitle eyebrow="02 · Цвет">Спектр и градиенты</SectionTitle>
          <div className="grid grid-cols-4 gap-4 md:grid-cols-7">
            {SPECTRUM.map((name) => (
              <div key={name} className="flex flex-col items-center gap-2">
                <div className="x-shape-shadow w-full">
                  <div className="x-hex lab-swatch" style={{ background: `var(--x-${name})` }} />
                </div>
                <span className="lab-caps text-[var(--x-ink-3)]">{name}</span>
              </div>
            ))}
          </div>
          <div className="mt-8 grid gap-4 md:grid-cols-3">
            <div className="x-gradient h-28 rounded-[var(--x-radius-md)]" />
            <div className="x-iris h-28 rounded-[var(--x-radius-md)]" />
            <div
              className="h-28 rounded-[var(--x-radius-md)]"
              style={{
                background:
                  'linear-gradient(90deg in oklch, var(--x-violet), var(--x-magenta), var(--x-coral), var(--x-amber), var(--x-lime), var(--x-cyan))',
              }}
            />
          </div>
        </section>

        {/* ── Стекло ───────────────────────────────────────────────────────── */}
        <section>
          <SectionTitle eyebrow="03 · Стекло">Три толщины</SectionTitle>
          <div className="x-aurora grid gap-4 rounded-[var(--x-radius-xl)] p-6 md:grid-cols-3 md:p-10">
            {[
              ['x-glass-thin', 'Тонкое', 'Шапка, чипы, вторичные кнопки'],
              ['x-glass-frost', 'Морозное', 'Карточки и плашки, с текстурой инея'],
              ['x-glass-thick', 'Толстое', 'Корзина, модальные окна'],
            ].map(([cls, title, text]) => (
              <div key={cls} className={`x-glass ${cls} rounded-[var(--x-radius-lg)] p-6`}>
                <h3 className="lab-display lab-h3">{title}</h3>
                <p className="mt-2 text-[var(--x-ink-2)]">{text}</p>
              </div>
            ))}
          </div>
        </section>

        {/* ── Компоненты ───────────────────────────────────────────────────── */}
        <section>
          <SectionTitle eyebrow="04 · Компоненты">Кнопки, чипы, поля</SectionTitle>
          <div className="x-aurora flex flex-col gap-6 rounded-[var(--x-radius-xl)] p-6 md:p-10">
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" className="lab-btn lab-btn-accent">
                В корзину
              </button>
              <button type="button" className="lab-btn lab-btn-counter">
                Купить в 1 клик
              </button>
              <button type="button" className="lab-btn lab-btn-glass x-glass x-glass-thin">
                Подробнее
              </button>
              <button type="button" className="lab-btn lab-btn-iris">
                Собрать комбо
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="lab-chip lab-chip-soft">В наличии</span>
              <span className="lab-chip lab-chip-counter">−15% в комбо</span>
              <span className="lab-chip x-glass x-glass-thin">14+</span>
              <span className="lab-chip lab-chip-soft lab-mono">H₂SO₄ 10%</span>
            </div>
            <input
              className="lab-input x-glass x-glass-thin max-w-sm"
              placeholder="Промокод"
              aria-label="Промокод"
            />
          </div>
        </section>

        {/* ── Продукты ─────────────────────────────────────────────────────── */}
        <section>
          <SectionTitle eyebrow="05 · Продукты">У каждого своя тройная схема</SectionTitle>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {PRODUCTS.map((product) => (
              <ProductCard key={product.theme} product={product} />
            ))}
          </div>
        </section>
      </div>

      {/* ── Страница товара в выбранной схеме ──────────────────────────────── */}
      <section className="x-aurora mt-20 px-4 py-16 md:px-8 md:py-24" data-theme={focused.theme}>
        <div className="mx-auto grid max-w-6xl items-center gap-10 md:grid-cols-2">
          <div className="x-shape-shadow">
            <div className="x-cut x-gradient grid aspect-square place-items-center [--x-cut:48px]">
              <focused.Icon
                className="size-40 text-[var(--theme-on-accent)]"
                strokeWidth={1}
                aria-hidden="true"
              />
            </div>
          </div>
          <div className="x-glass x-glass-frost flex flex-col items-start gap-5 rounded-[var(--x-radius-xl)] p-6 md:p-10">
            <Segmented
              label="Продукт"
              options={PRODUCTS.map((product) => ({ id: product.theme, label: product.name }))}
              value={focus}
              onChange={setFocus}
            />
            <h2 className="lab-display lab-h1">{focused.name}</h2>
            <p className="lab-lead">{focused.tagline}</p>
            <div className="flex flex-wrap items-center gap-4">
              <span className="lab-display lab-h2 lab-mono">{focused.price} ₽</span>
              <span className="lab-chip lab-chip-counter">или 4 платежа</span>
            </div>
            <div className="flex flex-wrap gap-3">
              <button type="button" className="lab-btn lab-btn-accent">
                В корзину
              </button>
              <button type="button" className="lab-btn lab-btn-counter">
                Купить в 1 клик
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* ── Тёмная лабораторная секция ─────────────────────────────────────── */}
      <section className="x-aurora x-aurora-night px-4 py-16 md:px-8 md:py-24">
        <div className="mx-auto max-w-6xl">
          <span className="lab-caps text-[var(--theme-counter)]">06 · Лаборатория</span>
          <h2 className="lab-display lab-h1 mt-2 max-w-3xl">Тёмная секция для акцентов</h2>
          <div className="mt-10 grid gap-4 md:grid-cols-3">
            {[
              ['Безопасно', 'Концентрации подобраны для домашних опытов'],
              ['Понятно', 'Инструкция с уравнениями и видеоразборами'],
              ['Честно', 'Настоящие реактивы, а не подкрашенная вода'],
            ].map(([title, text]) => (
              <div key={title} className="x-glass x-glass-night rounded-[var(--x-radius-lg)] p-6">
                <h3 className="lab-display lab-h3">{title}</h3>
                <p className="mt-2 text-[var(--x-on-night-2)]">{text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── Пульт стенда ───────────────────────────────────────────────────── */}
      <div className="x-glass x-glass-thick fixed inset-x-2 bottom-2 z-30 mx-auto flex max-w-fit flex-wrap items-center justify-center gap-x-4 gap-y-2 rounded-[var(--x-radius-lg)] px-4 py-3">
        <Segmented label="Заголовки" options={DISPLAYS} value={display} onChange={setDisplay} />
        <Segmented label="Жирность" options={WEIGHTS} value={weight} onChange={setWeight} />
        <Segmented label="Текст" options={TEXTS} value={text} onChange={setText} />
        <Segmented label="Продукты" options={VARIANTS} value={variant} onChange={setVariant} />
        <Link
          href="/ru/design-lab/schemes"
          className="lab-btn lab-btn-accent min-h-9 px-4 text-[length:var(--x-text-small)]"
        >
          Стенд схем →
        </Link>
      </div>
    </div>
  )
}
