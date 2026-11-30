'use client'

import { useEffect, useState, type CSSProperties } from 'react'
import Link from 'next/link'
import {
  Atom,
  Check,
  Copy,
  FlaskConical,
  GraduationCap,
  MonitorPlay,
  ShoppingBag,
  Zap,
  type LucideIcon,
} from 'lucide-react'
import {
  contrast,
  hexToLch,
  INK,
  lchToCss,
  lchToHex,
  textOn,
  toGamut,
  WHITE,
  type Lch,
} from './schemeColor'

type Scheme = { bg: Lch; accent: Lch; counter: Lch }
type Role = keyof Scheme

type Product = {
  id: string
  name: string
  tagline: string
  price: string
  formula: string
  Icon: LucideIcon
  presets: { label: string; scheme: Scheme }[]
}

const PRODUCTS: Product[] = [
  {
    id: 'himichka-30',
    name: 'Химичка 3.0',
    tagline: 'Большая домашняя лаборатория: 30+ реактивов и 100 опытов',
    price: '4 990',
    formula: 'CuSO₄ + 2NaOH',
    Icon: FlaskConical,
    presets: [
      {
        label: 'Фиолет + лайм',
        scheme: { bg: [0.95, 0.045, 305], accent: [0.53, 0.26, 295], counter: [0.91, 0.21, 122] },
      },
      {
        label: 'Пурпур + циан',
        scheme: { bg: [0.955, 0.04, 330], accent: [0.52, 0.25, 320], counter: [0.86, 0.15, 195] },
      },
      {
        label: 'Лайм-фон + фуксия',
        scheme: { bg: [0.96, 0.05, 120], accent: [0.5, 0.24, 285], counter: [0.72, 0.25, 350] },
      },
    ],
  },
  {
    id: 'elektrohimichka',
    name: 'Электрохимичка',
    tagline: 'Электролиз, гальваника и батарейки своими руками',
    price: '3 490',
    formula: '2H₂O → 2H₂ + O₂',
    Icon: Zap,
    presets: [
      {
        label: 'Синий + жёлтый',
        scheme: { bg: [0.95, 0.04, 230], accent: [0.52, 0.23, 262], counter: [0.89, 0.18, 97] },
      },
      {
        label: 'Бирюза + оранж',
        scheme: { bg: [0.955, 0.045, 200], accent: [0.5, 0.11, 215], counter: [0.78, 0.18, 55] },
      },
      {
        label: 'Жёлтый фон + циан',
        scheme: { bg: [0.96, 0.05, 100], accent: [0.45, 0.2, 265], counter: [0.8, 0.15, 200] },
      },
    ],
  },
  {
    id: 'mini-himichka',
    name: 'Мини-Химичка',
    tagline: 'Компактный набор, чтобы попробовать химию на вкус',
    price: '1 990',
    formula: 'Fe + S → FeS',
    Icon: Atom,
    presets: [
      {
        label: 'Малина + бирюза',
        scheme: { bg: [0.955, 0.04, 45], accent: [0.54, 0.23, 12], counter: [0.85, 0.13, 190] },
      },
      {
        label: 'Оранж + сирень',
        scheme: { bg: [0.96, 0.05, 95], accent: [0.54, 0.19, 40], counter: [0.78, 0.14, 292] },
      },
      {
        label: 'Морской + персик',
        scheme: { bg: [0.955, 0.04, 190], accent: [0.5, 0.1, 195], counter: [0.8, 0.17, 60] },
      },
    ],
  },
  {
    id: 'oge',
    name: 'Набор для ОГЭ',
    tagline: 'Все реакции практической части экзамена',
    price: '2 990',
    formula: 'BaCl₂ + H₂SO₄',
    Icon: GraduationCap,
    presets: [
      {
        label: 'Зелёный + коралл',
        scheme: { bg: [0.955, 0.04, 160], accent: [0.48, 0.12, 165], counter: [0.74, 0.19, 38] },
      },
      {
        label: 'Индиго + лайм',
        scheme: { bg: [0.955, 0.03, 255], accent: [0.45, 0.2, 268], counter: [0.9, 0.2, 122] },
      },
      {
        label: 'Тёмно-синий + янтарь',
        scheme: { bg: [0.96, 0.03, 80], accent: [0.42, 0.1, 250], counter: [0.8, 0.17, 75] },
      },
    ],
  },
  {
    id: 'learn',
    name: 'Платформа',
    tagline: 'Видеоуроки и виртуальная лаборатория к каждому опыту',
    price: '0',
    formula: 'learn.ximi4ka.ru',
    Icon: MonitorPlay,
    presets: [
      {
        label: 'Индиго + фуксия',
        scheme: { bg: [0.955, 0.035, 265], accent: [0.5, 0.24, 275], counter: [0.72, 0.24, 350] },
      },
      {
        label: 'Фуксия + циан',
        scheme: { bg: [0.955, 0.04, 345], accent: [0.54, 0.25, 350], counter: [0.84, 0.14, 200] },
      },
      {
        label: 'Синий + лайм',
        scheme: { bg: [0.95, 0.04, 200], accent: [0.5, 0.2, 255], counter: [0.9, 0.2, 122] },
      },
    ],
  },
]

const ROLES: { role: Role; label: string; hint: string }[] = [
  { role: 'bg', label: 'Фон', hint: 'Светлая подложка секций и карточек' },
  { role: 'accent', label: 'Акцент', hint: 'Главная кнопка, ссылки, заголовочные акценты' },
  { role: 'counter', label: 'Контракцент', hint: 'Вторая кнопка, скидки, искра в градиенте' },
]

const CHANNELS = [
  { name: 'L', label: 'Светлота', min: 0, max: 1, step: 0.005 },
  { name: 'C', label: 'Насыщенность', min: 0, max: 0.37, step: 0.005 },
  { name: 'H', label: 'Тон', min: 0, max: 360, step: 1 },
] as const

const STORAGE_KEY = 'ximi4ka-scheme-lab-v1'

type Schemes = Record<string, Scheme>

const DEFAULTS: Schemes = Object.fromEntries(
  PRODUCTS.map((product) => [product.id, product.presets[0].scheme]),
)

function themeStyle(scheme: Scheme): CSSProperties {
  return {
    '--theme-bg': lchToCss(scheme.bg),
    '--theme-accent': lchToCss(scheme.accent),
    '--theme-counter': lchToCss(scheme.counter),
    '--theme-on-accent': lchToCss(textOn(scheme.accent)),
    '--theme-on-counter': lchToCss(textOn(scheme.counter)),
  } as CSSProperties
}

function sameScheme(first: Scheme, second: Scheme) {
  return JSON.stringify(first) === JSON.stringify(second)
}

function exportCss(schemes: Schemes) {
  return PRODUCTS.map((product) => {
    const scheme = schemes[product.id]
    const on = (fill: Lch) => (textOn(fill) === WHITE ? 'var(--x-white)' : 'var(--x-ink)')
    return [
      `[data-theme='${product.id}'] {`,
      `  --theme-bg: ${lchToCss(scheme.bg)};`,
      `  --theme-accent: ${lchToCss(scheme.accent)};`,
      `  --theme-counter: ${lchToCss(scheme.counter)};`,
      `  --theme-on-accent: ${on(scheme.accent)};`,
      `  --theme-on-counter: ${on(scheme.counter)};`,
      '}',
    ].join('\n')
  }).join('\n\n')
}

function ContrastRow({ label, ratio, min }: { label: string; ratio: number; min: number }) {
  const ok = ratio >= min
  return (
    <li className="flex items-center justify-between gap-3">
      <span className="text-[var(--x-ink-2)]">{label}</span>
      <span
        className="lab-chip lab-mono"
        style={{
          background: ok ? 'oklch(0.93 0.07 150)' : 'oklch(0.92 0.07 20)',
          color: ok ? 'oklch(0.35 0.1 150)' : 'oklch(0.42 0.16 20)',
        }}
      >
        {ratio.toFixed(1)} {ok ? '✓' : `< ${min}`}
      </span>
    </li>
  )
}

function ColorEditor({
  label,
  hint,
  value,
  onChange,
}: {
  label: string
  hint: string
  value: Lch
  onChange: (value: Lch) => void
}) {
  return (
    <fieldset className="flex flex-col gap-2 border-t border-[var(--x-line)] pt-4">
      <legend className="sr-only">{label}</legend>
      <div className="flex items-center gap-3">
        <input
          type="color"
          aria-label={`${label}: выбрать цвет`}
          className="size-10 shrink-0 cursor-pointer rounded-[var(--x-radius-sm)] border border-[var(--x-line-strong)] bg-transparent"
          value={lchToHex(value)}
          onChange={(event) => onChange(hexToLch(event.target.value))}
        />
        <div className="min-w-0">
          <div className="font-semibold">{label}</div>
          <div className="lab-mono truncate text-[length:var(--x-text-micro)] text-[var(--x-ink-3)]">
            {lchToCss(value)} · {lchToHex(value)}
          </div>
        </div>
      </div>
      <p className="text-[length:var(--x-text-micro)] text-[var(--x-ink-3)]">{hint}</p>
      {CHANNELS.map((channel, index) => (
        <label
          key={channel.name}
          className="grid grid-cols-[7rem_1fr] items-center gap-2 text-[length:var(--x-text-small)]"
        >
          <span className="text-[var(--x-ink-2)]">{channel.label}</span>
          <input
            type="range"
            min={channel.min}
            max={channel.max}
            step={channel.step}
            value={value[index]}
            onChange={(event) => {
              const next = [...value] as [number, number, number]
              next[index] = Number(event.target.value)
              onChange(next)
            }}
            style={{ accentColor: lchToCss(value) }}
          />
        </label>
      ))}
    </fieldset>
  )
}

function Preview({ product }: { product: Product }) {
  const { Icon } = product
  return (
    <div className="flex flex-col gap-4">
      {/* Страница товара */}
      <div className="x-aurora rounded-[var(--x-radius-xl)] p-4 md:p-8">
        <div className="grid items-center gap-6 md:grid-cols-[1fr_1.2fr]">
          <div className="x-shape-shadow">
            <div className="x-cut x-gradient grid aspect-square place-items-center [--x-cut:36px]">
              <Icon
                className="size-28 text-[var(--theme-on-accent)]"
                strokeWidth={1}
                aria-hidden="true"
              />
            </div>
          </div>
          <div className="x-glass x-glass-frost flex flex-col items-start gap-4 rounded-[var(--x-radius-lg)] p-6">
            <span className="lab-chip lab-chip-soft lab-mono">{product.formula}</span>
            <h2 className="lab-display lab-h1">{product.name}</h2>
            <p className="lab-lead">{product.tagline}</p>
            <div className="flex flex-wrap items-center gap-3">
              <span className="lab-display lab-h2 lab-mono">{product.price} ₽</span>
              <span className="lab-chip lab-chip-counter">−15% в комбо</span>
            </div>
            <div className="flex flex-wrap gap-3">
              <button type="button" className="lab-btn lab-btn-accent">
                <ShoppingBag className="size-5" /> В корзину
              </button>
              <button type="button" className="lab-btn lab-btn-counter">
                Купить в 1 клик
              </button>
            </div>
            <p className="text-[length:var(--x-text-small)]">
              Подробнее о составе —{' '}
              <span className="font-semibold text-[var(--theme-accent)] underline">
                что лежит в коробке
              </span>
            </p>
          </div>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {/* Плашка на чистом фоне темы, без стекла */}
        <div className="flex flex-col gap-3 rounded-[var(--x-radius-lg)] bg-[var(--theme-bg)] p-6">
          <span className="lab-caps text-[var(--theme-accent)]">На фоне схемы</span>
          <h3 className="lab-display lab-h3">Опыты, которые получаются</h3>
          <p className="text-[var(--x-ink-2)]">
            Обычный текст на фоновом цвете: так выглядят описания и списки внутри страницы товара.
          </p>
          <div className="x-gradient h-3 rounded-full" />
        </div>
        {/* Тёмная секция */}
        <div className="x-aurora x-aurora-night flex flex-col gap-3 rounded-[var(--x-radius-lg)] p-6">
          <span className="lab-caps text-[var(--theme-counter)]">На тёмной секции</span>
          <h3 className="lab-display lab-h3">Лаборатория ночью</h3>
          <div className="x-glass x-glass-night rounded-[var(--x-radius-md)] p-4">
            <p className="text-[var(--x-on-night-2)]">Стекло и свечение берут цвет акцента.</p>
          </div>
          <button type="button" className="lab-btn lab-btn-counter self-start">
            Смотреть опыт
          </button>
        </div>
      </div>
    </div>
  )
}

export function SchemeLab() {
  const [schemes, setSchemes] = useState<Schemes>(DEFAULTS)
  const [activeId, setActiveId] = useState(PRODUCTS[0].id)
  const [copied, setCopied] = useState(false)
  const [restored, setRestored] = useState(false)

  // Правки переживают перезагрузку: читаем после гидрации, пишем при изменении.
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY)
      if (saved) {
        const parsed = { ...DEFAULTS, ...(JSON.parse(saved) as Schemes) }
        for (const id of Object.keys(parsed)) {
          const { bg, accent, counter } = parsed[id]
          parsed[id] = { bg: toGamut(bg), accent: toGamut(accent), counter: toGamut(counter) }
        }
        // eslint-disable-next-line react-hooks/set-state-in-effect -- разовое чтение localStorage после гидрации
        setSchemes(parsed)
      }
    } catch {
      // Хранилище недоступно или испорчено — работаем с вариантами по умолчанию.
    }
    setRestored(true)
  }, [])

  useEffect(() => {
    if (!restored) return
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(schemes))
    } catch {
      // Нет хранилища — правки живут до перезагрузки.
    }
  }, [schemes, restored])

  const active = PRODUCTS.find((product) => product.id === activeId) ?? PRODUCTS[0]
  const scheme = schemes[active.id]
  // Цвет вне охвата экрана сразу заменяется тем, что реально видно: стенд
  // показывает и выгружает одни и те же значения.
  const setScheme = (next: Scheme) =>
    setSchemes((all) => ({
      ...all,
      [active.id]: {
        bg: toGamut(next.bg),
        accent: toGamut(next.accent),
        counter: toGamut(next.counter),
      },
    }))
  const css = exportCss(schemes)

  async function copyCss() {
    try {
      await navigator.clipboard.writeText(css)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
    }
  }

  return (
    <div className="lab min-h-screen px-4 py-8 md:px-8" data-display="geo" data-text="onest">
      <div className="mx-auto flex max-w-7xl flex-col gap-8">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <span className="lab-caps text-[var(--theme-accent)]">Дизайн-система 2026</span>
            <h1 className="lab-display lab-h1">Цветовые схемы продуктов</h1>
            <p className="lab-lead mt-2 max-w-2xl">
              У каждого продукта три цвета: фон, акцент и контракцент. Выберите готовый вариант или
              подвиньте цвета — правки сохраняются в этом браузере.
            </p>
          </div>
          <Link href="/ru/design-lab" className="lab-btn lab-btn-glass x-glass x-glass-thin">
            ← Общий стенд
          </Link>
        </header>

        <div className="lab-seg self-start" role="group" aria-label="Продукт">
          {PRODUCTS.map((product) => (
            <button
              key={product.id}
              type="button"
              aria-pressed={product.id === active.id}
              onClick={() => setActiveId(product.id)}
            >
              {product.name}
            </button>
          ))}
        </div>

        <div className="grid items-start gap-6 lg:grid-cols-[22rem_1fr]">
          {/* ── Редактор ─────────────────────────────────────────────────────── */}
          <aside className="flex flex-col gap-4 rounded-[var(--x-radius-lg)] border border-[var(--x-line)] bg-[var(--x-white)] p-5 lg:sticky lg:top-4">
            <div>
              <div className="lab-caps mb-2 text-[var(--x-ink-3)]">Готовые варианты</div>
              <div className="flex flex-col gap-2">
                {active.presets.map((preset) => {
                  const selected = sameScheme(preset.scheme, scheme)
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setScheme(preset.scheme)}
                      className={`flex cursor-pointer items-center gap-3 rounded-[var(--x-radius-sm)] border p-2 text-left ${
                        selected
                          ? 'border-[var(--x-ink)] bg-[var(--x-paper-2)]'
                          : 'border-[var(--x-line)]'
                      }`}
                    >
                      <span className="flex shrink-0 overflow-hidden rounded-md border border-[var(--x-line)]">
                        {(['bg', 'accent', 'counter'] as const).map((role) => (
                          <span
                            key={role}
                            className="block h-8 w-6"
                            style={{ background: lchToCss(preset.scheme[role]) }}
                          />
                        ))}
                      </span>
                      <span className="text-[length:var(--x-text-small)] font-medium">
                        {preset.label}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>

            {ROLES.map(({ role, label, hint }) => (
              <ColorEditor
                key={`${active.id}-${role}`}
                label={label}
                hint={hint}
                value={scheme[role]}
                onChange={(value) => setScheme({ ...scheme, [role]: value })}
              />
            ))}

            <div className="border-t border-[var(--x-line)] pt-4">
              <div className="lab-caps mb-2 text-[var(--x-ink-3)]">Контраст (AA)</div>
              <ul className="flex flex-col gap-2 text-[length:var(--x-text-small)]">
                <ContrastRow label="Текст на фоне" ratio={contrast(INK, scheme.bg)} min={4.5} />
                <ContrastRow
                  label="Акцент как текст на фоне"
                  ratio={contrast(scheme.accent, scheme.bg)}
                  min={4.5}
                />
                <ContrastRow
                  label="Текст на акценте"
                  ratio={contrast(textOn(scheme.accent), scheme.accent)}
                  min={4.5}
                />
                <ContrastRow
                  label="Текст на контракценте"
                  ratio={contrast(textOn(scheme.counter), scheme.counter)}
                  min={4.5}
                />
                <ContrastRow
                  label="Акцент против контракцента"
                  ratio={contrast(scheme.accent, scheme.counter)}
                  min={3}
                />
              </ul>
            </div>
          </aside>

          {/* ── Превью выбранного продукта ───────────────────────────────────── */}
          <div data-theme="custom" style={themeStyle(scheme)}>
            <Preview product={active} />
          </div>
        </div>

        {/* ── Все продукты рядом ─────────────────────────────────────────────── */}
        <section>
          <h2 className="lab-display lab-h2 mb-4">Все вместе, как в каталоге</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {PRODUCTS.map((product) => (
              <button
                key={product.id}
                type="button"
                onClick={() => setActiveId(product.id)}
                data-theme="custom"
                style={themeStyle(schemes[product.id])}
                aria-label={`Редактировать схему: ${product.name}`}
                className={`x-aurora flex cursor-pointer flex-col gap-3 rounded-[var(--x-radius-lg)] p-3 text-left ${
                  product.id === active.id ? 'outline-3 outline-[var(--x-ink)]' : ''
                }`}
              >
                <span className="x-cut x-gradient grid aspect-[4/3] place-items-center">
                  <product.Icon
                    className="size-12 text-[var(--theme-on-accent)]"
                    strokeWidth={1.25}
                    aria-hidden="true"
                  />
                </span>
                <span className="x-glass x-glass-frost flex flex-col gap-2 rounded-[var(--x-radius-md)] p-3">
                  <span className="lab-display text-lg leading-tight">{product.name}</span>
                  <span className="flex items-center justify-between gap-2">
                    <span className="lab-mono font-semibold">{product.price} ₽</span>
                    <span className="lab-chip lab-chip-counter">−15%</span>
                  </span>
                  <span className="lab-btn lab-btn-accent min-h-10 text-[length:var(--x-text-small)]">
                    В корзину
                  </span>
                </span>
              </button>
            ))}
          </div>
        </section>

        {/* ── Выгрузка ───────────────────────────────────────────────────────── */}
        <section className="rounded-[var(--x-radius-lg)] border border-[var(--x-line)] bg-[var(--x-white)] p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <h2 className="lab-display lab-h3">CSS для design-tokens</h2>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="lab-btn lab-btn-glass border border-[var(--x-line-strong)]"
                onClick={() => setSchemes(DEFAULTS)}
              >
                Сбросить всё
              </button>
              <button type="button" className="lab-btn lab-btn-accent" onClick={copyCss}>
                {copied ? <Check className="size-5" /> : <Copy className="size-5" />}
                {copied ? 'Скопировано' : 'Скопировать'}
              </button>
            </div>
          </div>
          <pre className="lab-mono max-h-80 overflow-auto rounded-[var(--x-radius-sm)] bg-[var(--x-paper-2)] p-4 text-[length:var(--x-text-small)]">
            {css}
          </pre>
        </section>
      </div>
    </div>
  )
}
