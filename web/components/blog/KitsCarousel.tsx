'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useRef, useState } from 'react'

export interface KitSlide {
  slug: string
  name: string
  priceRub: number
  imageUrl: string | null
  imageAlt: string
}

/**
 * Карусель наборов в сайдбаре статьи. Прокрутка нативная (scroll-snap):
 * свайп на телефоне, стрелки на десктопе. Автопрокрутки нет — она мешает
 * читать и, по опыту главной, портит замеры скорости.
 */
export function KitsCarousel({ kits }: { kits: KitSlide[] }) {
  const track = useRef<HTMLUListElement>(null)
  const [index, setIndex] = useState(0)

  if (kits.length === 0) return null

  const go = (delta: number) => {
    const el = track.current
    if (!el) return
    const next = (index + delta + kits.length) % kits.length
    el.scrollTo({ left: next * el.clientWidth, behavior: 'smooth' })
    setIndex(next)
  }

  const onScroll = () => {
    const el = track.current
    if (!el || el.clientWidth === 0) return
    setIndex(Math.round(el.scrollLeft / el.clientWidth))
  }

  return (
    <div data-kits-carousel>
      <ul
        ref={track}
        onScroll={onScroll}
        aria-label="Наборы Химички"
        className="flex snap-x snap-mandatory overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {kits.map((kit, i) => (
          <li
            key={kit.slug}
            className="w-full shrink-0 snap-start"
            aria-roledescription="слайд"
            aria-label={`${i + 1} из ${kits.length}`}
          >
            <Link href={`/product/${kit.slug}`} className="group block">
              <div className="relative aspect-[4/3] overflow-hidden bg-[var(--color-lj-cream-shade)]">
                {kit.imageUrl && (
                  <Image
                    src={kit.imageUrl}
                    alt={kit.imageAlt}
                    fill
                    sizes="(min-width: 1024px) 360px, calc(100vw - 48px)"
                    quality={65}
                    loading="lazy"
                    className="object-contain transition-transform duration-300 group-hover:scale-[1.03]"
                  />
                )}
              </div>
              <p className="mt-3 text-[1rem] font-semibold leading-[1.25] group-hover:text-[var(--color-lj-brand-deep)]">
                {kit.name}
              </p>
              <p className="mt-1 font-lj-mono text-[0.9375rem]">
                {kit.priceRub.toLocaleString('ru-RU').replace(/,/g, ' ')} ₽
              </p>
            </Link>
          </li>
        ))}
      </ul>
      {kits.length > 1 && (
        <div className="mt-3 flex items-center justify-between">
          <span
            className="font-lj-mono text-[length:var(--text-lj-mono-xs)] opacity-60"
            aria-live="polite"
          >
            {index + 1} / {kits.length}
          </span>
          <span className="flex gap-2">
            <button
              type="button"
              onClick={() => go(-1)}
              aria-label="Предыдущий набор"
              className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--color-lj-rule)] hover:border-[var(--color-lj-brand)] hover:text-[var(--color-lj-brand-deep)]"
            >
              ←
            </button>
            <button
              type="button"
              onClick={() => go(1)}
              aria-label="Следующий набор"
              className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--color-lj-rule)] hover:border-[var(--color-lj-brand)] hover:text-[var(--color-lj-brand-deep)]"
            >
              →
            </button>
          </span>
        </div>
      )}
    </div>
  )
}
