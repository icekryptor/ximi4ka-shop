import type { ReactNode, HTMLAttributes, CSSProperties } from 'react'

interface Props extends HTMLAttributes<HTMLElement> {
  variant: 'cream' | 'ink'
  children: ReactNode
}

// Светлая секция (cream) своего фона не имеет: сквозь неё виден флюидный фон
// страницы (PageAurora). Тёмная (ink) остаётся сплошной.
export function LabSection({ variant, className = '', children, style, ...rest }: Props) {
  const palette =
    variant === 'cream'
      ? 'text-[var(--color-lj-ink)]'
      : 'bg-[var(--color-lj-ink)] text-[var(--color-lj-bone)]'

  const proseColor = variant === 'cream' ? 'var(--color-lj-ink)' : 'var(--color-lj-bone)'

  const mergedStyle = {
    ...(style ?? {}),
    '--lj-prose-color': proseColor,
  } as CSSProperties

  return (
    <section
      className={`relative overflow-clip ${palette} ${className}`.trim()}
      style={mergedStyle}
      {...rest}
    >
      {children}
    </section>
  )
}
