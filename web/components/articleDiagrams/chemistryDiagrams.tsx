import { COLORS, DiagramFrame, Formula, MonoLabel, Swatch } from './DiagramFrame'

/* Все факты ниже — из текста статей, к которым прикреплены схемы
   (lib/articleDiagrams.ts). Новое утверждение в схеме = новое утверждение
   в статье: сначала текст, потом рисунок. */

// ---------- Ряд активности (s-chem-reagiruet-sernaya-kislota) ----------

const BEFORE_H = ['K', 'Ca', 'Na', 'Mg', 'Al', 'Zn', 'Fe', 'Pb']
const AFTER_H = ['Cu', 'Ag', 'Au']

function MetalCell({ symbol, tone }: { symbol: string; tone: 'active' | 'h' | 'passive' }) {
  const cls =
    tone === 'active'
      ? 'bg-[var(--color-lj-brand)]/12 border-[var(--color-lj-brand)]/30'
      : tone === 'h'
        ? 'bg-white border-[var(--color-lj-brand)] border-2 text-[var(--color-lj-brand-deep)] font-bold'
        : 'bg-white border-[var(--color-lj-rule)] opacity-70'
  return (
    <li
      className={`flex h-11 w-11 items-center justify-center rounded-[8px] border font-lj-mono text-[1rem] ${cls}`}
    >
      {symbol}
      {symbol === 'Pb' && <sup className="text-[var(--color-lj-brand-deep)]">*</sup>}
    </li>
  )
}

export function ActivitySeries() {
  return (
    <DiagramFrame
      title="Ряд активности металлов и разбавленная серная кислота"
      caption="* Свинец стоит левее водорода, но реакция быстро затухает: нерастворимый сульфат свинца закрывает металл от кислоты."
    >
      <ol aria-label="Ряд активности металлов" className="flex flex-wrap items-center gap-1.5">
        {BEFORE_H.map((s) => (
          <MetalCell key={s} symbol={s} tone="active" />
        ))}
        <MetalCell symbol="H" tone="h" />
        {AFTER_H.map((s) => (
          <MetalCell key={s} symbol={s} tone="passive" />
        ))}
      </ol>
      <div aria-hidden="true" className="mt-3 flex items-center gap-2 opacity-60">
        <span className="h-px flex-1 bg-current" />
        <MonoLabel>способность отдавать электроны падает →</MonoLabel>
      </div>
      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        <div className="border border-[var(--color-lj-brand)]/30 bg-[var(--color-lj-brand)]/8 p-4">
          <MonoLabel className="text-[var(--color-lj-brand-deep)]">Левее водорода</MonoLabel>
          <p className="mt-1.5 text-[0.9375rem] leading-[1.45]">
            Вытесняют водород из разбавленной кислоты — идут пузырьки:
          </p>
          <Formula className="mt-2 block text-[0.9375rem]">Zn + H₂SO₄ = ZnSO₄ + H₂↑</Formula>
        </div>
        <div className="border border-[var(--color-lj-rule)] bg-white p-4">
          <MonoLabel className="opacity-70">Правее водорода</MonoLabel>
          <p className="mt-1.5 text-[0.9375rem] leading-[1.45]">
            Медь, серебро, золото с разбавленной серной кислотой не взаимодействуют: раствор
            прежний, пузырьков нет.
          </p>
        </div>
      </div>
    </DiagramFrame>
  )
}

// ---------- Сравнение двух столбцов ----------

export function CompareColumns({
  title,
  left,
  right,
  caption,
}: {
  title: string
  left: { label: string; badge?: string; points: string[] }
  right: { label: string; badge?: string; points: string[] }
  caption?: string
}) {
  const col = (c: typeof left, strong: boolean) => (
    <div
      className={`p-4 sm:p-5 ${
        strong
          ? 'bg-[var(--color-lj-ink)] text-[var(--color-lj-bone)]'
          : 'border border-[var(--color-lj-rule)] bg-white'
      }`}
    >
      <div className="flex items-baseline justify-between gap-3">
        <MonoLabel
          className={
            strong ? 'text-[var(--color-lj-bright-start)]' : 'text-[var(--color-lj-brand-deep)]'
          }
        >
          {c.label}
        </MonoLabel>
        {c.badge && <Formula className="text-[1.125rem] font-bold">{c.badge}</Formula>}
      </div>
      <ul className="mt-3 space-y-2 text-[0.9375rem] leading-[1.45]">
        {c.points.map((pt) => (
          <li key={pt} className="flex gap-2">
            <span
              aria-hidden="true"
              className={
                strong ? 'text-[var(--color-lj-bright-start)]' : 'text-[var(--color-lj-brand)]'
              }
            >
              —
            </span>
            <span>{pt}</span>
          </li>
        ))}
      </ul>
    </div>
  )
  return (
    <DiagramFrame title={title} caption={caption}>
      <div className="grid gap-3 sm:grid-cols-2">
        {col(left, false)}
        {col(right, true)}
      </div>
    </DiagramFrame>
  )
}

// ---------- Азотная кислота и металлы (s-chem-reagiruet-azotnaya-kislota) ----------

const NITRIC_ROWS = [
  {
    acid: 'Концентрированная',
    metals: 'малоактивные металлы, например медь',
    gas: 'NO₂',
    gasText: 'бурый ядовитый газ — диоксид азота',
    color: COLORS.rust as string | null,
  },
  {
    acid: 'Разбавленная',
    metals: 'те же малоактивные металлы',
    gas: 'NO',
    gasText: 'бесцветный газ, на воздухе быстро буреет — окисляется до NO₂',
    color: null,
  },
  {
    acid: 'Очень разбавленная',
    metals: 'активные металлы — цинк, магний',
    gas: 'N₂O · N₂ · NH₄NO₃',
    gasText: 'оксид азота (I), азот или соль аммония',
    color: null,
  },
]

export function NitricMetals() {
  return (
    <DiagramFrame
      title="Что выделяется при реакции азотной кислоты с металлами"
      caption="Эти реакции идут с выделением токсичных газов: в школе их показывает учитель под вытяжкой, дома их не повторяют."
    >
      <ul className="space-y-3">
        {NITRIC_ROWS.map((r) => (
          <li
            key={r.acid}
            className="grid items-center gap-3 border border-[var(--color-lj-rule)] bg-white p-4 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1.2fr)]"
          >
            <div>
              <MonoLabel className="text-[var(--color-lj-brand-deep)]">{r.acid} HNO₃</MonoLabel>
              <p className="mt-1 text-[0.9375rem] leading-[1.4]">+ {r.metals}</p>
            </div>
            <span
              aria-hidden="true"
              className="text-[1.25rem] text-[var(--color-lj-brand)] max-md:hidden"
            >
              →
            </span>
            <div className="flex items-center gap-3">
              <Swatch color={r.color} className="h-8 w-8" />
              <div>
                <Formula className="text-[1.0625rem] font-bold">{r.gas}</Formula>
                <p className="text-[0.875rem] leading-[1.35] opacity-75">{r.gasText}</p>
              </div>
            </div>
          </li>
        ))}
      </ul>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 text-[0.875rem] leading-[1.4]">
        <p className="border border-dashed border-[var(--color-lj-rule)] p-3">
          <Formula className="font-bold">Au, Pt</Formula> — в азотной кислоте не растворяются.
        </p>
        <p className="border border-dashed border-[var(--color-lj-rule)] p-3">
          <Formula className="font-bold">Fe, Al</Formula> — на холоде в концентрированной кислоте
          покрываются оксидной плёнкой и перестают реагировать (пассивация).
        </p>
      </div>
    </DiagramFrame>
  )
}

// ---------- Индикаторы (fenolftalein-chto-eto, gidroksid-natriya-chto-eto) ----------

type Cell = { color: string | null; text: string }
const INDICATORS: { name: string; acid: Cell; neutral: Cell; alkali: Cell }[] = [
  {
    name: 'Лакмус',
    acid: { color: COLORS.red, text: 'красный' },
    neutral: { color: COLORS.violet, text: 'фиолетовый' },
    alkali: { color: COLORS.blue, text: 'синий' },
  },
  {
    name: 'Метилоранж',
    acid: { color: COLORS.pink, text: 'красный или розовый' },
    neutral: { color: COLORS.yellowOrange, text: 'жёлто-оранжевый' },
    alkali: { color: COLORS.yellowOrange, text: 'жёлто-оранжевый' },
  },
  {
    name: 'Фенолфталеин',
    acid: { color: null, text: 'бесцветный' },
    neutral: { color: null, text: 'бесцветный' },
    alkali: { color: COLORS.crimson, text: 'малиновый*' },
  },
]

const MEDIA = [
  { key: 'acid', label: 'Кислая', range: 'pH < 7' },
  { key: 'neutral', label: 'Нейтральная', range: 'pH ≈ 7' },
  { key: 'alkali', label: 'Щелочная', range: 'pH > 7' },
] as const

export function Indicators() {
  return (
    <DiagramFrame
      title="Цвета трёх школьных индикаторов в разных средах"
      caption="* Фенолфталеин окрашивается примерно при pH от 8 до 10, а в очень сильнощелочных растворах (pH около 13 и выше) снова становится бесцветным."
    >
      <div
        aria-hidden="true"
        className="mb-4 h-2 w-full rounded-full"
        style={{
          background: `linear-gradient(90deg, ${COLORS.red}, ${COLORS.yellowOrange} 35%, ${COLORS.green} 50%, ${COLORS.blue} 75%, ${COLORS.purple})`,
        }}
      />
      <table className="w-full table-fixed border-collapse text-left text-[0.875rem] leading-[1.3]">
        <thead>
          <tr>
            <th className="w-[28%] pb-3 font-normal">
              <MonoLabel className="opacity-60">Индикатор</MonoLabel>
            </th>
            {MEDIA.map((m) => (
              <th key={m.key} className="pb-3 pr-2 font-normal">
                <MonoLabel className="block text-[var(--color-lj-brand-deep)]">{m.label}</MonoLabel>
                <Formula className="text-[0.75rem] opacity-60">{m.range}</Formula>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {INDICATORS.map((ind) => (
            <tr key={ind.name} className="border-t border-[var(--color-lj-rule-soft)]">
              <th scope="row" className="py-3 pr-2 font-semibold">
                {ind.name}
              </th>
              {MEDIA.map((m) => {
                const c = ind[m.key]
                return (
                  <td key={m.key} className="py-3 pr-2 align-top">
                    <span className="flex flex-col items-start gap-1.5 sm:flex-row sm:items-center">
                      <Swatch color={c.color} className="h-6 w-6" />
                      <span>{c.text}</span>
                    </span>
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </DiagramFrame>
  )
}

// ---------- Перманганат в трёх средах (permanganat-kaliya-chto-eto) ----------

const PERMANGANATE = [
  {
    medium: 'Кислая',
    result: 'раствор обесцвечивается',
    color: null as string | null,
    mn: 'MnSO₄',
    mnText: 'соль марганца (II)',
    equation: '2KMnO₄ + 5Na₂SO₃ + 3H₂SO₄ = 2MnSO₄ + 5Na₂SO₄ + K₂SO₄ + 3H₂O',
  },
  {
    medium: 'Нейтральная',
    result: 'выпадает бурый осадок',
    color: COLORS.brown,
    mn: 'MnO₂↓',
    mnText: 'осадок оксида марганца (IV)',
    equation: '2KMnO₄ + 3Na₂SO₃ + H₂O = 2MnO₂↓ + 3Na₂SO₄ + 2KOH',
  },
  {
    medium: 'Щелочная',
    result: 'раствор становится зелёным',
    color: COLORS.green,
    mn: 'K₂MnO₄',
    mnText: 'манганат',
    equation: '2KMnO₄ + Na₂SO₃ + 2KOH = 2K₂MnO₄ + Na₂SO₄ + H₂O',
  },
]

export function PermanganateMedia() {
  return (
    <DiagramFrame
      title="Перманганат и сульфит натрия: три среды — три пути марганца"
      caption="Результат определяется прежде всего средой."
    >
      <div className="mb-4 flex items-center gap-3">
        <Swatch color={COLORS.purple} className="h-8 w-8" />
        <span className="text-[0.9375rem]">
          Исходный раствор <Formula className="font-bold">KMnO₄</Formula> +{' '}
          <Formula>Na₂SO₃</Formula>
        </span>
      </div>
      <ol className="grid gap-3 md:grid-cols-3">
        {PERMANGANATE.map((p) => (
          <li
            key={p.medium}
            className="flex flex-col border border-[var(--color-lj-rule)] bg-white p-4"
          >
            <MonoLabel className="text-[var(--color-lj-brand-deep)]">{p.medium} среда</MonoLabel>
            <span className="mt-3 flex items-center gap-3">
              <Swatch color={p.color} className="h-10 w-10" />
              <span className="text-[0.9375rem] font-semibold leading-[1.3]">{p.result}</span>
            </span>
            <span className="mt-3 text-[0.875rem] leading-[1.35]">
              Марганец уходит в <Formula className="font-bold">{p.mn}</Formula> — {p.mnText}
            </span>
            <Formula className="mt-3 block border-t border-[var(--color-lj-rule-soft)] pt-3 text-[0.75rem] leading-[1.5] opacity-75 [overflow-wrap:anywhere]">
              {p.equation}
            </Formula>
          </li>
        ))}
      </ol>
    </DiagramFrame>
  )
}

// ---------- Сводка домашних опытов (eksperimenty-dlya-detej-doma) ----------

const EXPERIMENTS = [
  { name: 'Вулкан', see: 'пена и шипение', explains: 'выделение углекислого газа' },
  { name: 'Шарик на бутылке', see: 'шарик надувается', explains: 'газ занимает объём' },
  { name: 'Яйцо в уксусе', see: 'скорлупа растворяется', explains: 'кислота и карбонат кальция' },
  { name: 'Капустный индикатор', see: 'цвет меняется', explains: 'кислая и щелочная среда' },
  {
    name: 'Кристаллы соли',
    see: 'через несколько дней кубики',
    explains: 'испарение и кристаллизация',
  },
  { name: 'Башня плотностей', see: 'цветные слои', explains: 'плотность растворов' },
  { name: 'Фильтр для воды', see: 'вода светлеет', explains: 'фильтрование' },
  {
    name: 'Что растворяется',
    see: 'одни вещества исчезают, другие нет',
    explains: 'растворимость',
  },
]

export function HomeExperiments() {
  return (
    <DiagramFrame title="Восемь опытов: что видно и что это объясняет">
      <ol className="grid gap-2 sm:grid-cols-2">
        {EXPERIMENTS.map((e, i) => (
          <li
            key={e.name}
            className="flex gap-3 border border-[var(--color-lj-rule)] bg-white p-3.5"
          >
            <Formula className="text-[0.75rem] text-[var(--color-lj-brand-deep)]">
              {String(i + 1).padStart(2, '0')}
            </Formula>
            <div className="text-[0.875rem] leading-[1.35]">
              <p className="font-semibold">{e.name}</p>
              <p className="mt-1 opacity-80">
                {e.see} <span className="text-[var(--color-lj-brand)]">→</span> {e.explains}
              </p>
            </div>
          </li>
        ))}
      </ol>
    </DiagramFrame>
  )
}
