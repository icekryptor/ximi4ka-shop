'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useRef, useState } from 'react'
import type { Product } from '@ximi4ka-shop/shared'
import { AddToCartButton } from '@/components/AddToCartButton'

/** Товар для карусели: ровно то, что нужно карточке и корзине. */
export type KitSlide = Pick<
  Product,
  'id' | 'slug' | 'name' | 'priceRub' | 'compareAtPriceRub' | 'stockStatus' | 'images'
>

function formatRub(n: number): string {
  return n.toLocaleString('ru-RU').replace(/,/g, ' ')
}

/**
 * Карусель наборов и комбо в сайдбаре статьи. Прокрутка нативная
 * (scroll-snap): свайп на телефоне, стрелки на десктопе. Автопрокрутки нет.
 * На карточке — «Подробнее» (страница товара) и «В корзину» (та же логика
 * корзины, что на витрине). Карточка заполняет высоту баннера.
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
    <div data-kits-carousel className="flex min-h-0 min-w-0 flex-1 flex-col">
      <ul
        ref={track}
        onScroll={onScroll}
        aria-label="Наборы и комбо Химички"
        className="flex min-h-0 flex-1 snap-x snap-mandatory overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {kits.map((kit, i) => {
          const img = kit.images[0]
          return (
            <li
              key={kit.slug}
              className="flex w-full shrink-0 snap-start flex-col"
              aria-roledescription="слайд"
              aria-label={`${i + 1} из ${kits.length}: ${kit.name}`}
            >
              <Link
                href={`/product/${kit.slug}`}
                tabIndex={-1}
                aria-hidden="true"
                className="group relative block min-h-0 flex-1 overflow-hidden bg-[var(--color-lj-cream-shade)]"
              >
                {/* Рендер меньше ячейки и чуть приглушён: рядом со статьёй он не
                    должен перетягивать взгляд с текста. */}
                <span className="absolute inset-8 block">
                  {img && (
                    <Image
                      src={img.url}
                      alt=""
                      fill
                      sizes="(min-width: 1024px) 360px, calc(100vw - 48px)"
                      quality={65}
                      loading="lazy"
                      className="object-contain opacity-90 saturate-[0.8] transition-[filter,opacity] duration-300 group-hover:opacity-100 group-hover:saturate-100 motion-reduce:transition-none"
                    />
                  )}
                </span>
              </Link>
              <p className="mt-3 line-clamp-2 min-h-[2.5em] text-[0.9375rem] font-semibold leading-[1.3]">
                {kit.name}
              </p>
              <p className="mt-1 flex items-baseline gap-2 font-lj-mono text-[0.9375rem]">
                {formatRub(kit.priceRub)} ₽
                {kit.compareAtPriceRub != null && kit.compareAtPriceRub > kit.priceRub && (
                  <s className="text-[0.8125rem] text-[var(--x-ink-2)]">
                    {formatRub(kit.compareAtPriceRub)} ₽
                  </s>
                )}
              </p>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <Link
                  href={`/product/${kit.slug}`}
                  aria-label={`Подробнее: ${kit.name}`}
                  className="inline-flex items-center justify-center rounded-full border border-[var(--color-lj-rule)] px-3 py-3 font-lj-mono text-[0.8125rem] font-medium uppercase tracking-[0.08em] transition-colors hover:border-[var(--color-lj-ink)] motion-reduce:transition-none"
                >
                  Подробнее
                </Link>
                <AddToCartButton product={kit} inlineFeedback />
              </div>
            </li>
          )
        })}
      </ul>
      {kits.length > 1 && (
        <div className="mt-3 flex items-center justify-between">
          <span
            className="font-lj-mono text-[length:var(--text-lj-mono-xs)] text-[var(--x-ink-2)]"
            aria-live="polite"
          >
            {index + 1} / {kits.length}
          </span>
          <span className="flex gap-2">
            <button
              type="button"
              onClick={() => go(-1)}
              aria-label="Предыдущий товар"
              className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--color-lj-rule)] hover:border-[var(--color-lj-brand)] hover:text-[var(--color-lj-brand-deep)]"
            >
              ←
            </button>
            <button
              type="button"
              onClick={() => go(1)}
              aria-label="Следующий товар"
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
