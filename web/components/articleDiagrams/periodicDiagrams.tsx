import { DiagramFrame, Formula, MonoLabel } from './DiagramFrame'

/* Факты — из статей «Таблица Менделеева: что это, как читать и учить» и
   «Как определить валентность по таблице Менделеева». */

// ---------- Валентность по номеру группы ----------

const BY_GROUP = [
  {
    el: 'S',
    name: 'Сера',
    group: 'VI',
    high: 'VI',
    highEx: 'SO₃',
    calc: '8 − 6 = 2',
    low: 'II',
    lowEx: 'H₂S',
  },
  {
    el: 'Cl',
    name: 'Хлор',
    group: 'VII',
    high: 'VII',
    highEx: 'Cl₂O₇',
    calc: '8 − 7 = 1',
    low: 'I',
    lowEx: 'HCl',
  },
  {
    el: 'P',
    name: 'Фосфор',
    group: 'V',
    high: 'V',
    highEx: 'P₂O₅',
    calc: '8 − 5 = 3',
    low: 'III',
    lowEx: 'PH₃',
  },
]

export function ValenceByGroup() {
  return (
    <DiagramFrame
      title="Высшая и низшая валентность по номеру группы"
      caption="Правило работает для главных подгрупп. Исключения: фтор всегда одновалентен, кислород, как правило, двухвалентен, азот в V группе имеет высшую валентность IV."
    >
      <div className="mb-4 grid gap-2 sm:grid-cols-2">
        <p className="border border-[var(--color-lj-brand)]/30 bg-[var(--color-lj-brand)]/8 p-3 text-[0.9375rem]">
          <MonoLabel className="block text-[var(--color-lj-brand-deep)]">Высшая</MonoLabel>= номер
          группы
        </p>
        <p className="border border-[var(--color-lj-rule)] bg-white p-3 text-[0.9375rem]">
          <MonoLabel className="block opacity-70">Низшая (у неметаллов)</MonoLabel>= 8 − номер
          группы
        </p>
      </div>
      <ul className="grid gap-3 sm:grid-cols-3">
        {BY_GROUP.map((r) => (
          <li key={r.el} className="border border-[var(--color-lj-rule)] bg-white p-4">
            <div className="flex items-baseline gap-2">
              <Formula className="text-[1.75rem] font-bold leading-none">{r.el}</Formula>
              <span className="text-[0.875rem] opacity-70">
                {r.name}, {r.group} группа
              </span>
            </div>
            <dl className="mt-3 space-y-2 text-[0.875rem]">
              <div className="flex justify-between gap-2">
                <dt className="opacity-70">высшая</dt>
                <dd>
                  <b className="text-[var(--color-lj-brand-deep)]">{r.high}</b> ·{' '}
                  <Formula>{r.highEx}</Formula>
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="opacity-70">
                  низшая <Formula className="text-[0.75rem]">{r.calc}</Formula>
                </dt>
                <dd>
                  <b>{r.low}</b> · <Formula>{r.lowEx}</Formula>
                </dd>
              </div>
            </dl>
          </li>
        ))}
      </ul>
    </DiagramFrame>
  )
}

// ---------- Валентность по формуле ----------

export function ValenceByFormula() {
  const steps = [
    {
      n: 1,
      title: 'Известная валентность',
      body: (
        <>
          Кислород — <b>II</b>
        </>
      ),
    },
    { n: 2, title: 'Умножаем на число атомов', body: <Formula>II × 3 = 6</Formula> },
    { n: 3, title: 'Делим на атомы второго элемента', body: <Formula>6 : 2 = 3</Formula> },
  ]
  return (
    <DiagramFrame
      title="Валентность по формуле — на примере Al₂O₃"
      caption={
        <>
          Так же: <Formula className="not-italic">Fe₂O₃</Formula> — 3 × 2 = 6, 6 : 2 = 3, железо
          (III); <Formula className="not-italic">CO₂</Formula> — 2 × 2 = 4, углерод (IV).
        </>
      }
    >
      <div className="mb-5 flex items-end justify-center gap-1 font-lj-mono" aria-label="Al₂O₃">
        <span className="flex flex-col items-center">
          <MonoLabel className="mb-1 text-[var(--color-lj-brand-deep)]">III ?</MonoLabel>
          <span className="rounded-[8px] border-2 border-[var(--color-lj-brand)] px-3 py-1 text-[2rem] leading-none">
            Al<sub className="text-[1.125rem]">2</sub>
          </span>
        </span>
        <span className="flex flex-col items-center">
          <MonoLabel className="mb-1 opacity-70">II</MonoLabel>
          <span className="rounded-[8px] border border-[var(--color-lj-rule)] bg-white px-3 py-1 text-[2rem] leading-none">
            O<sub className="text-[1.125rem]">3</sub>
          </span>
        </span>
      </div>
      <ol className="grid gap-3 sm:grid-cols-3">
        {steps.map((s) => (
          <li key={s.n} className="border border-[var(--color-lj-rule)] bg-white p-4">
            <Formula className="text-[0.75rem] text-[var(--color-lj-brand-deep)]">
              шаг {s.n}
            </Formula>
            <p className="mt-1 text-[0.875rem] opacity-75">{s.title}</p>
            <p className="mt-2 text-[1.125rem]">{s.body}</p>
          </li>
        ))}
      </ol>
      <p className="mt-3 bg-[var(--color-lj-ink)] p-3 text-center text-[var(--color-lj-bone)]">
        Алюминий в <Formula>Al₂O₃</Formula> трёхвалентен: <b>III</b>
      </p>
    </DiagramFrame>
  )
}

// ---------- Клетка элемента ----------

const CELL_PARTS = [
  { n: 1, title: 'Порядковый номер', text: 'он же заряд ядра и число протонов' },
  { n: 2, title: 'Символ', text: 'одна или две латинские буквы' },
  { n: 3, title: 'Название', text: 'русское название элемента' },
  { n: 4, title: 'Относительная атомная масса', text: 'дробное число, обычно округляют до целого' },
]

function Pin({ n }: { n: number }) {
  return (
    <span
      aria-hidden="true"
      className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--color-lj-brand)] font-lj-mono text-[0.6875rem] text-white"
    >
      {n}
    </span>
  )
}

export function ElementCell() {
  return (
    <DiagramFrame title="Как читать клетку элемента — на примере магния">
      <div className="grid items-center gap-6 sm:grid-cols-[auto_minmax(0,1fr)]">
        <div className="relative mx-auto h-44 w-40 border-2 border-[var(--color-lj-ink)] bg-white p-3">
          <span className="flex items-center gap-1.5 font-lj-mono text-[1.25rem]">
            <Pin n={1} />
            12
          </span>
          <span className="mt-1 flex items-center justify-center gap-1.5 font-lj-display text-[3rem] leading-none font-semibold">
            Mg
            <Pin n={2} />
          </span>
          <span className="mt-2 flex items-center justify-center gap-1.5 text-[0.9375rem]">
            Магний <Pin n={3} />
          </span>
          <span className="mt-1 flex items-center justify-center gap-1.5 font-lj-mono text-[0.9375rem]">
            24,3 <Pin n={4} />
          </span>
        </div>
        <ol className="space-y-3">
          {CELL_PARTS.map((p) => (
            <li key={p.n} className="flex gap-3 text-[0.9375rem] leading-[1.35]">
              <Pin n={p.n} />
              <span>
                <b>{p.title}</b> — {p.text}
              </span>
            </li>
          ))}
        </ol>
      </div>
    </DiagramFrame>
  )
}

// ---------- Протоны, электроны, нейтроны ----------

export function AtomParticles() {
  // Магний: 3 слоя (3-й период), 2 электрона снаружи (II группа), всего 12.
  const shells = [2, 8, 2]
  const size = 200
  const c = size / 2
  return (
    <DiagramFrame
      title="Протоны, электроны и нейтроны — атом магния"
      caption="Число электронных слоёв равно номеру периода, а электронов на внешнем слое у главных подгрупп столько, каков номер группы."
    >
      <div className="grid items-center gap-6 sm:grid-cols-[auto_minmax(0,1fr)]">
        <svg
          viewBox={`0 0 ${size} ${size}`}
          className="mx-auto h-48 w-48 text-[var(--color-lj-ink)]"
          role="img"
          aria-label="Атом магния: ядро и три электронных слоя — 2, 8 и 2 электрона"
        >
          <circle cx={c} cy={c} r="16" fill="var(--color-lj-brand)" />
          <text
            x={c}
            y={c + 4}
            textAnchor="middle"
            fontSize="11"
            fill="#fff"
            fontFamily="monospace"
          >
            +12
          </text>
          {shells.map((count, i) => {
            const r = 36 + i * 28
            return (
              <g key={i}>
                <circle
                  cx={c}
                  cy={c}
                  r={r}
                  fill="none"
                  stroke="currentColor"
                  strokeOpacity="0.22"
                />
                {Array.from({ length: count }, (_, k) => {
                  const a = (2 * Math.PI * k) / count - Math.PI / 2 + i * 0.4
                  const outer = i === shells.length - 1
                  return (
                    <circle
                      key={k}
                      cx={c + r * Math.cos(a)}
                      cy={c + r * Math.sin(a)}
                      r={outer ? 6 : 4.5}
                      fill={outer ? 'var(--color-lj-brand-deep)' : 'currentColor'}
                    />
                  )
                })}
              </g>
            )
          })}
        </svg>
        <ul className="space-y-3">
          {[
            { sym: 'p⁺', name: 'Протоны', calc: '= порядковый номер', val: '12' },
            { sym: 'e⁻', name: 'Электроны', calc: '= протоны (в нейтральном атоме)', val: '12' },
            { sym: 'n⁰', name: 'Нейтроны', calc: '= масса − номер: 24 − 12', val: '12' },
          ].map((r) => (
            <li
              key={r.sym}
              className="flex items-center gap-3 border border-[var(--color-lj-rule)] bg-white p-3"
            >
              <Formula className="w-8 text-[1.125rem] font-bold text-[var(--color-lj-brand-deep)]">
                {r.sym}
              </Formula>
              <span className="flex-1 text-[0.875rem] leading-[1.3]">
                <b>{r.name}</b> <span className="opacity-70">{r.calc}</span>
              </span>
              <Formula className="text-[1.25rem] font-bold">{r.val}</Formula>
            </li>
          ))}
          <li className="text-[0.875rem] leading-[1.4] opacity-80">
            3-й период — <b>3 слоя</b>; II группа — <b>2 электрона</b> снаружи: их магний и отдаёт в
            реакциях.
          </li>
        </ul>
      </div>
    </DiagramFrame>
  )
}

// ---------- Закономерности по таблице ----------

export function PeriodicTrends() {
  const cols = 6
  const rows = 4
  return (
    <DiagramFrame
      title="Как меняются свойства по таблице"
      caption="Из двух металлов одной главной подгруппы активнее тот, что стоит ниже."
    >
      <div className="grid gap-5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="relative pl-7 pt-7">
          <div
            aria-hidden="true"
            className="grid gap-1"
            style={{ gridTemplateColumns: `repeat(${cols}, 1fr)` }}
          >
            {Array.from({ length: cols * rows }, (_, i) => {
              const col = i % cols
              const row = Math.floor(i / cols)
              // Чем левее и ниже — тем «металличнее»: насыщенность акцента.
              const metal = (cols - 1 - col) / (cols - 1) / 2 + row / (rows - 1) / 2
              return (
                <span
                  key={i}
                  className="aspect-square rounded-[4px] border border-[var(--color-lj-rule-soft)]"
                  style={{
                    background: `color-mix(in srgb, var(--color-lj-brand) ${Math.round(metal * 70)}%, white)`,
                  }}
                />
              )
            })}
          </div>
          <span
            aria-hidden="true"
            className="absolute left-7 right-0 top-1 flex items-center gap-1 text-[var(--color-lj-brand-deep)]"
          >
            <MonoLabel>период</MonoLabel>
            <span className="h-px flex-1 bg-current" />→
          </span>
          <span
            aria-hidden="true"
            className="absolute bottom-0 left-1 top-7 flex flex-col items-center gap-1 text-[var(--color-lj-brand-deep)]"
          >
            <span className="w-px flex-1 bg-current" />↓
          </span>
        </div>
        <div className="space-y-3 text-[0.9375rem] leading-[1.4]">
          <p className="border border-[var(--color-lj-rule)] bg-white p-3">
            <MonoLabel className="block text-[var(--color-lj-brand-deep)]">По периоду →</MonoLabel>
            металлические свойства ослабевают, неметаллические усиливаются: от активного металла к
            инертному газу
          </p>
          <p className="border border-[var(--color-lj-rule)] bg-white p-3">
            <MonoLabel className="block text-[var(--color-lj-brand-deep)]">
              По главной подгруппе ↓
            </MonoLabel>
            металлические свойства растут, радиус атома увеличивается — добавляются электронные слои
          </p>
        </div>
      </div>
    </DiagramFrame>
  )
}
