import type { ReactNode } from 'react'

/**
 * Рамка схемы к статье. Стиль — как у схем в уроках learn.ximi4ka.ru: тонкая
 * линия, светлая подложка, фирменный фиолетовый только на ключевом элементе,
 * формулы моноширинным шрифтом. Схемы свёрстаны HTML/CSS, а не SVG с
 * viewBox: на телефоне текст не мельчает и остаётся текстом для поиска.
 */
export function DiagramFrame({
  title,
  caption,
  children,
}: {
  title: string
  caption?: ReactNode
  children: ReactNode
}) {
  return (
    <figure
      data-article-diagram
      className="border border-[var(--color-lj-rule)] bg-[var(--color-lj-cream-shade)] p-5 sm:p-7"
    >
      <p className="mb-2 inline-flex items-center gap-2 font-lj-mono text-[length:var(--text-lj-mono-xs)] uppercase tracking-[0.08em] text-[var(--color-lj-brand-deep)] before:h-1.5 before:w-1.5 before:rounded-full before:bg-[var(--color-lj-brand)] before:content-['']">
        Схема
      </p>
      <p className="mb-5 font-lj-display text-[1.25rem] font-[800] leading-[1.15] tracking-[-0.02em]">
        {title}
      </p>
      {children}
      {caption && (
        <figcaption className="mt-5 text-[0.875rem] italic leading-[1.45] opacity-70">
          {caption}
        </figcaption>
      )}
    </figure>
  )
}

/** Цветной образец (окраска раствора, осадка, газа). */
export function Swatch({
  color,
  label,
  className = 'h-4 w-4',
}: {
  /** CSS-цвет; `null` — бесцветно (пунктирная пустая клетка). */
  color: string | null
  label?: string
  className?: string
}) {
  return (
    <span
      aria-hidden={label ? undefined : true}
      role={label ? 'img' : undefined}
      aria-label={label}
      className={`inline-block shrink-0 rounded-full border ${
        color ? 'border-black/10' : 'border-[1.5px] border-dashed border-black/40 bg-white'
      } ${className}`}
      style={color ? { background: color } : undefined}
    />
  )
}

/** Формула или уравнение: моноширинный шрифт, без переносов внутри формулы. */
export function Formula({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <span className={`font-lj-mono tracking-[-0.01em] ${className}`}>{children}</span>
}

/** Подпись-ярлык в духе журнала: моно, капс, мелко. */
export function MonoLabel({
  children,
  className = '',
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <span
      className={`font-lj-mono text-[length:var(--text-lj-mono-xs)] uppercase tracking-[0.08em] ${className}`}
    >
      {children}
    </span>
  )
}

/** Цвета наблюдений. Подобраны «как видит глаз», без претензии на колориметрию. */
export const COLORS = {
  red: '#e5484d',
  pink: '#ef6f8c',
  violet: '#8e4ec6',
  blue: '#3e63dd',
  lightBlue: '#5eb1ef',
  yellowOrange: '#f5a524',
  crimson: '#c2185b',
  purple: '#7b1fa2',
  brown: '#8d5524',
  rust: '#b4532a',
  green: '#30a46c',
} as const
