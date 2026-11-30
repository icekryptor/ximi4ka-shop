'use client'

import { Children, useEffect, useState, type ReactNode } from 'react'

/** Какая доля статьи прочитана: верх колонки — 0, низ — 1. */
export function readingProgress(colTop: number, colHeight: number, viewportHeight: number): number {
  if (colHeight <= 0) return 0
  // Линия чтения — 40% высоты экрана: раздел считается начатым, когда его
  // начало доходит примерно до глаз, а не до самого верха окна.
  const p = (viewportHeight * 0.4 - colTop) / colHeight
  return Math.min(1, Math.max(0, p))
}

/** Номер баннера: статья делится на `count` равных частей. */
export function bannerIndex(progress: number, count: number): number {
  if (count <= 1) return 0
  return Math.min(count - 1, Math.floor(progress * count))
}

const ARTICLE_COLUMN = '[data-blog-article-column]'

/**
 * Сайдбар статьи на lg+: один липкий слот, баннеры в нём сменяют друг друга по
 * мере прочтения статьи (статья делится на столько частей, сколько баннеров).
 * Смена — плавное появление без прыжков вёрстки: баннеры лежат друг на друге в
 * одной ячейке сетки, все одной высоты. С prefers-reduced-motion — без
 * анимации. Точки под слотом переключают баннер вручную (и дают доступ к
 * скрытым с клавиатуры). На телефоне баннеры просто идут списком под статьёй.
 */
export function SidebarBannerRotator({
  labels,
  children,
}: {
  /** Подписи баннеров для точек-переключателей, по порядку. */
  labels: string[]
  children: ReactNode
}) {
  const items = Children.toArray(children)
  const count = items.length
  const [auto, setAuto] = useState(0)
  // Ручной выбор держится, пока читатель не перейдёт в другую часть статьи.
  const [manual, setManual] = useState<{ index: number; at: number } | null>(null)

  useEffect(() => {
    const column = document.querySelector<HTMLElement>(ARTICLE_COLUMN)
    if (!column || count <= 1) return
    let frame = 0
    const update = () => {
      frame = 0
      const rect = column.getBoundingClientRect()
      setAuto(bannerIndex(readingProgress(rect.top, rect.height, window.innerHeight), count))
    }
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(update)
    }
    update()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => {
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
      if (frame) window.cancelAnimationFrame(frame)
    }
  }, [count])

  const active = manual && manual.at === auto ? manual.index : auto

  return (
    <div
      data-sidebar-rotator
      className="lg:[@media(min-height:700px)]:sticky lg:[@media(min-height:700px)]:top-24"
    >
      <div className="space-y-5 lg:grid lg:grid-cols-1 lg:space-y-0">
        {items.map((child, i) => (
          <div
            key={i}
            data-banner-slot
            data-active={i === active}
            // Скрытый баннер на lg+ — visibility:hidden: он выпадает и из
            // дерева доступности, и из порядка Tab. На телефоне видны все.
            className="min-w-0 transition-[opacity,transform,visibility] duration-500 ease-out motion-reduce:transition-none lg:[grid-area:1/1] lg:data-[active=false]:invisible lg:data-[active=false]:translate-y-3 lg:data-[active=false]:opacity-0"
          >
            {child}
          </div>
        ))}
      </div>
      {count > 1 && (
        <div className="mt-4 hidden items-center justify-center gap-2 lg:flex">
          {items.map((_, i) => (
            <button
              key={i}
              type="button"
              aria-label={`Показать: ${labels[i] ?? i + 1}`}
              aria-pressed={i === active}
              onClick={() => setManual({ index: i, at: auto })}
              className={`h-2 rounded-full transition-[width,background-color] duration-300 motion-reduce:transition-none ${
                i === active
                  ? 'w-6 bg-[var(--color-lj-brand)]'
                  : 'w-2 bg-[var(--color-lj-rule)] hover:bg-[var(--color-lj-brand)]/50'
              }`}
            />
          ))}
        </div>
      )}
    </div>
  )
}
