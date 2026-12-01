'use client'

import type { PointerEvent, ReactNode } from 'react'

interface Props {
  children: ReactNode
  className?: string
  /** Классы внешней сцены с перспективой — например, h-full, чтобы наклоняемая карточка тянулась на высоту ячейки. */
  sceneClassName?: string
}

/**
 * 3D-наклон за указателем мыши (эффект x-tilt из design-tokens): пишет углы
 * в --x-rx / --x-ry. На тач-экранах не срабатывает; при «уменьшении движения»
 * наклон отключён в CSS.
 */
export function Tilt({ children, className = '', sceneClassName = '' }: Props) {
  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType !== 'mouse') return
    const el = event.currentTarget
    const rect = el.getBoundingClientRect()
    const x = (event.clientX - rect.left) / rect.width - 0.5
    const y = (event.clientY - rect.top) / rect.height - 0.5
    el.style.setProperty('--x-ry', `${(x * 12).toFixed(2)}deg`)
    el.style.setProperty('--x-rx', `${(-y * 10).toFixed(2)}deg`)
  }

  function onPointerLeave(event: PointerEvent<HTMLDivElement>) {
    event.currentTarget.style.setProperty('--x-ry', '0deg')
    event.currentTarget.style.setProperty('--x-rx', '0deg')
  }

  return (
    <div className={`x-tilt-scene ${sceneClassName}`.trim()}>
      <div
        className={`x-tilt ${className}`.trim()}
        onPointerMove={onPointerMove}
        onPointerLeave={onPointerLeave}
      >
        {children}
      </div>
    </div>
  )
}
