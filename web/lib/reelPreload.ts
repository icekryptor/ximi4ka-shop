import { getImageProps } from 'next/image'
import type { RouletteReelCard } from '@ximi4ka-shop/shared/types/roulette'

/**
 * sizes картинок ленты и карточки выигрыша. Один размер на всё — браузер берёт тот же
 * вариант из srcset, что был загружен заранее, и не качает картинку второй раз.
 */
export const REEL_IMAGE_SIZES = '160px'

/** Дольше не ждём: лента поедет, недогруженные картинки догрузятся по дороге. */
export const PRELOAD_TIMEOUT_MS = 1500

/** Адреса картинок ленты без повторов: фото товара или до четырёх фото коллажа. */
export function reelImageSources(reel: RouletteReelCard[]): string[] {
  const sources = new Set<string>()
  for (const card of reel) {
    if (card.imageUrl) sources.add(card.imageUrl)
    else for (const src of (card.collage ?? []).slice(0, 4)) sources.add(src)
  }
  return [...sources]
}

/**
 * Грузит картинки ленты до прокрутки, чтобы на бегу не мелькали пустые карточки.
 * Адрес — тот же, что у next/image в карточке (оптимизатор, srcset, sizes): после
 * загрузки карточка берёт картинку из кеша. Ошибка загрузки не держит ленту.
 */
export function preloadReelImages(
  reel: RouletteReelCard[],
  timeoutMs: number = PRELOAD_TIMEOUT_MS,
): Promise<void> {
  const sources = reelImageSources(reel)
  if (sources.length === 0 || typeof window === 'undefined') return Promise.resolve()

  const loads = sources.map(
    (src) =>
      new Promise<void>((resolve) => {
        const { props } = getImageProps({ src, alt: '', fill: true, sizes: REEL_IMAGE_SIZES })
        const img = new window.Image()
        img.onload = () => resolve()
        img.onerror = () => resolve()
        if (props.sizes) img.sizes = props.sizes
        if (props.srcSet) img.srcset = props.srcSet
        img.src = props.src
      }),
  )
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, timeoutMs)
  })
  return Promise.race([Promise.all(loads).then(() => undefined), timeout]).finally(() =>
    clearTimeout(timer),
  )
}
