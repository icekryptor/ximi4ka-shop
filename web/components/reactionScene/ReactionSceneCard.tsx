'use client'

import { useEffect, useRef, useState } from 'react'
import type { ReactionScene } from '@/lib/reactionScene/scene'
import { TestTube, useReducedMotion } from './TestTube'
import s from './reactionScene.module.css'

export interface ReactionSceneItem {
  scene: ReactionScene
  /** Ручная подпись итога по тексту статьи: видна под пробиркой и в aria-label. */
  caption: string
}

const GRID: Record<number, string> = {
  1: 'grid-cols-1 max-w-[240px]',
  2: 'grid-cols-2',
  3: 'grid-cols-2 sm:grid-cols-3',
}

/**
 * Карточка опыта к разделу статьи: 1–3 анимированные пробирки. Рамка — как у схем
 * статьи (DiagramFrame). Пробирки проигрываются один раз, когда карточка попала на
 * экран; «Повторить» проигрывает заново (при reduced motion кнопки нет — итог виден
 * сразу). Ушла с экрана — бесконечные анимации газа на паузе. На сервере и без JS видны
 * исходные пробирки и текстовые подписи итога; подпись итога озвучивает aria-label
 * пробирки, видимый текст от скринридера скрыт, чтобы не читать дважды.
 */
export function ReactionSceneCard({ title, items }: { title: string; items: ReactionSceneItem[] }) {
  const ref = useRef<HTMLElement>(null)
  const [run, setRun] = useState(false)
  const [replay, setReplay] = useState(0)
  const [offscreen, setOffscreen] = useState(false)
  const reduced = useReducedMotion()

  useEffect(() => {
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') {
      setRun(true)
      return
    }
    const io = new IntersectionObserver(
      (entries) => {
        const visible = entries.some((e) => e.isIntersecting)
        if (visible) setRun(true)
        setOffscreen(!visible)
      },
      { threshold: 0.4 },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [])

  return (
    <figure
      ref={ref}
      data-reaction-scene
      data-paused={offscreen ? 'true' : undefined}
      className={`${offscreen ? s.paused : ''} border border-[var(--color-lj-rule)] bg-[var(--color-lj-cream-shade)] p-5 sm:p-7`}
    >
      <figcaption className="mb-5 flex items-start justify-between gap-4">
        <div>
          <p className="mb-2 inline-flex items-center gap-2 font-lj-mono text-[length:var(--text-lj-mono-xs)] uppercase tracking-[0.08em] text-[var(--color-lj-brand-deep)] before:h-1.5 before:w-1.5 before:rounded-full before:bg-[var(--color-lj-brand)] before:content-['']">
            Опыт
          </p>
          <p className="font-lj-display text-[1.25rem] leading-[1.15] tracking-[-0.02em] font-semibold">
            {title}
          </p>
        </div>
        {reduced ? null : (
          <button
            type="button"
            onClick={() => {
              setRun(true)
              setReplay((k) => k + 1)
            }}
            className="shrink-0 border border-[var(--color-lj-rule)] bg-white px-3 py-2 font-lj-mono text-[length:var(--text-lj-mono-xs)] uppercase tracking-[0.08em] transition-colors hover:border-[var(--color-lj-brand)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-lj-brand)]"
          >
            Повторить
          </button>
        )}
      </figcaption>
      <div className={`grid gap-x-4 gap-y-6 ${GRID[items.length] ?? GRID[3]}`}>
        {items.map((item, i) => (
          <div key={i} className="flex flex-col items-center text-center">
            <TestTube
              scene={item.scene}
              run={run}
              replayKey={replay}
              caption={item.caption}
              className="h-44 w-auto max-w-full"
            />
            <p className="mt-2 font-lj-mono text-[0.8125rem]">
              {item.scene.start.label} + {item.scene.add.label}
            </p>
            <p aria-hidden="true" className="mt-1 text-[0.875rem] leading-[1.4] opacity-75">
              {item.caption}
            </p>
          </div>
        ))}
      </div>
    </figure>
  )
}
