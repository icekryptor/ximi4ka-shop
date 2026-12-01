import type { ReactNode } from 'react'

interface Props {
  children: ReactNode
  className?: string
}

export function GlassCard({ children, className = '' }: Props) {
  return (
    <div className={`x-glass x-glass-frost rounded-[var(--x-radius-lg)] p-6 ${className}`}>
      {children}
    </div>
  )
}
