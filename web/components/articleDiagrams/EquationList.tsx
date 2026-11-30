import type { ReactNode } from 'react'
import { DiagramFrame, Formula, MonoLabel, Swatch } from './DiagramFrame'

export interface EquationItem {
  /** Что за реакция — как в тексте статьи («цинк», «нейтрализация»). */
  label: string
  /** Уравнение в школьной записи: «Zn + H₂SO₄ = ZnSO₄ + H₂↑». */
  equation: string
  /** Что видно в пробирке, если это сказано в статье. */
  observe?: { text: string; color: string | null }
}

type Mark = 'gas' | 'precipitate' | 'water' | null

const MARK_LABEL: Record<Exclude<Mark, null>, string> = {
  gas: 'газ',
  precipitate: 'осадок',
  water: 'вода',
}

export interface Substance {
  coefficient: string
  formula: string
  mark: Mark
}

/** Разбирает сторону уравнения на вещества: коэффициент, формула, признак (↑ газ, ↓ осадок, вода). */
export function parseSide(side: string): Substance[] {
  return side
    .split(' + ')
    .map((raw) => raw.trim())
    .filter(Boolean)
    .map((raw) => {
      const m = raw.match(/^(\d*)(.*)$/)!
      const coefficient = m[1]
      const formula = m[2]
      const mark: Mark = formula.endsWith('↑')
        ? 'gas'
        : formula.endsWith('↓')
          ? 'precipitate'
          : formula === 'H₂O'
            ? 'water'
            : null
      return { coefficient, formula, mark }
    })
}

function SubstanceChip({ s }: { s: Substance }) {
  const tone =
    s.mark === 'gas'
      ? 'border-dashed border-[var(--color-lj-brand)] bg-white'
      : s.mark === 'precipitate'
        ? 'border-[var(--color-lj-ink)] bg-[var(--color-lj-ink)] text-white'
        : s.mark === 'water'
          ? 'border-[var(--color-lj-brand)]/40 bg-[var(--color-lj-brand)]/10'
          : 'border-[var(--color-lj-rule)] bg-white'
  return (
    <span className="inline-flex flex-col items-center gap-1">
      <span
        data-substance-mark={s.mark ?? undefined}
        className={`inline-flex items-baseline rounded-[6px] border px-2 py-1 text-[0.9375rem] leading-none ${tone}`}
      >
        {s.coefficient && (
          <Formula className="mr-0.5 font-bold text-[var(--color-lj-brand-deep)]">
            {s.coefficient}
          </Formula>
        )}
        <Formula>{s.formula}</Formula>
      </span>
      {s.mark && <MonoLabel className="opacity-60">{MARK_LABEL[s.mark]}</MonoLabel>}
    </span>
  )
}

function Side({ substances }: { substances: Substance[] }) {
  const out: ReactNode[] = []
  substances.forEach((s, i) => {
    if (i > 0)
      out.push(
        <span key={`p${i}`} aria-hidden="true" className="self-start pt-1 opacity-50">
          +
        </span>,
      )
    out.push(<SubstanceChip key={i} s={s} />)
  })
  return <span className="inline-flex flex-wrap items-start gap-1.5">{out}</span>
}

export function EquationRow({ item }: { item: EquationItem }) {
  const [left, right = ''] = item.equation.split(' = ')
  return (
    <li className="grid gap-2 border-t border-[var(--color-lj-rule-soft)] pt-4 first:border-t-0 first:pt-0 md:grid-cols-[10rem_minmax(0,1fr)] md:gap-5">
      <MonoLabel className="pt-1.5 text-[var(--color-lj-brand-deep)]">{item.label}</MonoLabel>
      <div>
        {/* Полное уравнение текстом — для скринридеров и копирования. */}
        <span className="sr-only">{item.equation}</span>
        <span aria-hidden="true" className="flex flex-wrap items-start gap-x-2 gap-y-2">
          <Side substances={parseSide(left)} />
          <span className="self-start pt-0.5 text-[1.125rem] text-[var(--color-lj-brand)]">→</span>
          <Side substances={parseSide(right)} />
        </span>
        {item.observe && (
          <span className="mt-2 flex items-center gap-2 text-[0.875rem] opacity-80">
            <Swatch color={item.observe.color} />
            {item.observe.text}
          </span>
        )}
      </div>
    </li>
  )
}

export function EquationList({
  title,
  items,
  caption,
}: {
  title: string
  items: EquationItem[]
  caption?: ReactNode
}) {
  return (
    <DiagramFrame
      title={title}
      caption={
        <>
          {caption && <span className="mb-1 block">{caption}</span>}
          <span className="not-italic">
            <span className="font-lj-mono">↑</span> — выделяется газ,{' '}
            <span className="font-lj-mono">↓</span> — выпадает осадок.
          </span>
        </>
      }
    >
      <ol className="space-y-4">
        {items.map((item) => (
          <EquationRow key={item.label} item={item} />
        ))}
      </ol>
    </DiagramFrame>
  )
}
