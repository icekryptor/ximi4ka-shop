'use client'

import { useCallback, useEffect, useId, useState } from 'react'
import Image from 'next/image'
import { Check, Gift } from 'lucide-react'
import { getPublishedProduct } from '@/lib/api'
import {
  GIFT_SLUGS,
  GIFT_THRESHOLD_RUB,
  giftRemainingRub,
  saveGiftChoice,
  useGiftChoice,
  type GiftChoice,
} from '@/lib/gift'
import { formatRub } from '@/lib/stockLabel'
import { sampleEdgeColors, tileColorFromEdges, type TileColor } from '@/lib/imageTileColor'

/** Подарок в плашке: выбор для хранилища плюс фото для мини-карточки. */
interface GiftOption extends GiftChoice {
  image: { url: string; alt: string } | null
}

/**
 * Имя для мини-карточки без фасовки: «Гидроксид натрия 10%, 65 мл» → «Гидроксид
 * натрия». Полное имя остаётся в подсказке и в заголовке плашки после выбора.
 */
export function giftShortName(name: string): string {
  return name.replace(/\s+\d.*$/, '').trim() || name
}

/** Выбор без фото — в хранилище и чекаут уходит только он. */
function toChoice({ productId, slug, name }: GiftOption): GiftChoice {
  return { productId, slug, name }
}

// Реактивы-подарки: тянем карточки по slug, оставляем те, что можно положить в
// заказ (сервер проверяет то же самое). Не загрузился один — остальные живут.
function useGiftOptions(enabled: boolean): GiftOption[] | null {
  const [options, setOptions] = useState<GiftOption[] | null>(null)

  useEffect(() => {
    if (!enabled || options !== null) return
    let cancelled = false
    Promise.all(GIFT_SLUGS.map((slug) => getPublishedProduct(slug).catch(() => null))).then(
      (products) => {
        if (cancelled) return
        setOptions(
          products.flatMap((p) =>
            p && p.isPublished && p.stockStatus === 'in_stock'
              ? [
                  {
                    productId: p.id,
                    slug: p.slug,
                    name: p.name,
                    image: p.images?.[0] ? { url: p.images[0].url, alt: p.images[0].alt } : null,
                  },
                ]
              : [],
          ),
        )
      },
    )
    return () => {
      cancelled = true
    }
  }, [enabled, options])

  return options
}

/**
 * Плашка подарка в корзине. `totalRub` — к оплате за товары (после скидок), как
 * порог бесплатной доставки. Ниже порога — подсказка, от порога — выбор реактива.
 */
export function GiftBanner({ totalRub }: { totalRub: number }) {
  const unlocked = totalRub > 0 && giftRemainingRub(totalRub) === 0
  const options = useGiftOptions(unlocked)
  const [choice, setChoice] = useGiftChoice()
  // Страница и drawer показывают по плашке: общее name склеило бы их радиогруппы.
  const groupName = useId()
  // Подпись плитки продолжает фон своей картинки. next/image зовёт onLoad и для
  // ленивой картинки, которая ещё не загрузилась (drawer открыт за краем экрана),
  // и второй раз не зовёт — тогда ждём её собственный load.
  const [tileColors, setTileColors] = useState<Record<string, TileColor>>({})
  const paintTile = useCallback((productId: string, img: HTMLImageElement) => {
    const apply = () => {
      const edges = sampleEdgeColors(img)
      if (!edges) return
      const color = tileColorFromEdges(edges.left, edges.right)
      setTileColors((prev) => ({ ...prev, [productId]: color }))
    }
    if (img.complete && img.naturalWidth > 0) apply()
    else img.addEventListener('load', apply, { once: true })
  }, [])

  // Выбор живёт, пока подарок открыт и реактив есть в наличии; иначе чекаут
  // не должен отправлять устаревший id.
  useEffect(() => {
    if (!choice) return
    const stale =
      !unlocked || (options !== null && !options.some((o) => o.productId === choice.productId))
    if (stale) saveGiftChoice(null)
  }, [choice, unlocked, options])

  if (totalRub <= 0) return null
  // Все реактивы разобрали — предлагать нечего.
  if (unlocked && options !== null && options.length === 0) return null

  if (!unlocked) {
    return (
      <div
        data-testid="gift-banner"
        title={`Подарок — реактив на выбор при заказе от ${formatRub(GIFT_THRESHOLD_RUB)}`}
        className="flex items-center gap-2.5 rounded-[var(--x-radius-field)] bg-[var(--x-white)] px-3 py-2 font-sans text-[length:var(--x-text-small)] leading-snug text-[var(--x-ink-2)]"
      >
        <Gift aria-hidden="true" className="size-4 shrink-0 text-[var(--theme-accent)]" />
        <span>
          Реактив в подарок: ещё{' '}
          <span className="font-bold whitespace-nowrap text-[var(--x-ink)]">
            {formatRub(giftRemainingRub(totalRub))}
          </span>
        </span>
      </div>
    )
  }

  return (
    <fieldset
      data-testid="gift-banner"
      className="m-0 w-full min-w-0 max-w-[34rem] rounded-[var(--x-radius-card)] border-0 bg-[var(--x-white)] p-3 font-sans text-[var(--x-ink)]"
    >
      {/* float выносит legend с рамки внутрь плашки, скругление не рвётся. */}
      <legend className="float-left mb-2 flex w-full min-w-0 items-baseline gap-2 p-0">
        <Gift
          aria-hidden="true"
          className="size-4 shrink-0 self-center text-[var(--theme-accent)]"
        />
        <span className="shrink-0 font-display text-[length:var(--x-text-small)] font-semibold tracking-[var(--x-tracking-display)]">
          Вам подарок!
        </span>
        <span
          data-testid="gift-hint"
          className="min-w-0 truncate text-[length:var(--x-text-micro)] text-[var(--x-ink-3)]"
        >
          {choice ? `${choice.name} — бесплатно в заказе` : 'Выберите реактив'}
        </span>
      </legend>
      <div
        role="radiogroup"
        aria-label="Подарок на выбор"
        className="clear-both grid grid-cols-4 gap-2"
      >
        {(options ?? []).map((option) => {
          const checked = choice?.productId === option.productId
          const color = tileColors[option.productId]
          return (
            <label
              key={option.productId}
              title={option.name}
              data-checked={checked || undefined}
              style={color ? { background: color.background } : undefined}
              className={`group relative flex min-w-0 cursor-pointer flex-col overflow-hidden rounded-[var(--x-radius-field)] text-center transition-[transform,background-color] duration-[var(--x-dur-fast)] hover:-translate-y-0.5 has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-[var(--theme-accent)] ${
                color?.dark ? 'text-[var(--x-white)]' : 'bg-[var(--x-paper-2)] text-[var(--x-ink)]'
              }`}
            >
              <input
                type="radio"
                name={groupName}
                checked={checked}
                onChange={() => setChoice(toChoice(option))}
                className="sr-only"
              />
              {/* Фото вплотную к краям: верхние углы берёт скругление плитки. */}
              <span className="relative block aspect-square w-full overflow-hidden">
                {option.image && (
                  <Image
                    src={option.image.url}
                    alt={option.image.alt}
                    fill
                    sizes="(max-width: 768px) 22vw, 128px"
                    className="object-cover transition-transform duration-[var(--x-dur)] group-hover:scale-[1.04]"
                    onLoad={(event) => paintTile(option.productId, event.currentTarget)}
                  />
                )}
              </span>
              <span className="grid flex-1 place-items-center px-1 py-1.5">
                <span className="line-clamp-2 text-[length:var(--x-text-micro)] leading-tight">
                  {giftShortName(option.name)}
                </span>
              </span>
              {checked && (
                <span
                  aria-hidden="true"
                  className="absolute top-1 right-1 grid size-5 place-items-center rounded-[var(--x-radius-pill)] bg-[var(--theme-accent)] text-[var(--theme-on-accent)] ring-2 ring-[var(--x-white)]"
                >
                  <Check className="size-3.5" strokeWidth={3} />
                </span>
              )}
            </label>
          )
        })}
      </div>
    </fieldset>
  )
}
