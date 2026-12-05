import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RouletteReelCard } from '@ximi4ka-shop/shared/types/roulette'
import { PRELOAD_TIMEOUT_MS, preloadReelImages, reelImageSources } from './reelPreload'

function card(over: Partial<RouletteReelCard>): RouletteReelCard {
  return { slug: 's', name: 'Реактив', imageUrl: null, tier: 'common', ...over }
}

/** Подменный window.Image: запоминает картинки, загрузку завершает тест. */
class FakeImage {
  static all: FakeImage[] = []
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  src = ''
  srcset = ''
  sizes = ''
  constructor() {
    FakeImage.all.push(this)
  }
}

describe('reelImageSources', () => {
  it('фото и до четырёх картинок коллажа, без повторов', () => {
    const reel = [
      card({ imageUrl: '/a.webp' }),
      card({ imageUrl: '/a.webp' }),
      card({ collage: ['/b.webp', '/c.webp', '/d.webp', '/e.webp', '/f.webp'] }),
      card({}),
    ]
    expect(reelImageSources(reel)).toEqual(['/a.webp', '/b.webp', '/c.webp', '/d.webp', '/e.webp'])
  })
})

describe('preloadReelImages', () => {
  const original = window.Image

  beforeEach(() => {
    FakeImage.all = []
    window.Image = FakeImage as unknown as typeof window.Image
  })
  afterEach(() => {
    window.Image = original
    vi.useRealTimers()
  })

  it('лента без картинок — сразу готово', async () => {
    await expect(preloadReelImages([card({})])).resolves.toBeUndefined()
    expect(FakeImage.all).toHaveLength(0)
  })

  it('грузит тот же адрес оптимизатора, что и карточка ленты, и ждёт все картинки', async () => {
    let done = false
    const p = preloadReelImages([card({ imageUrl: '/a.webp' }), card({ imageUrl: '/b.webp' })])
    void p.then(() => (done = true))

    expect(FakeImage.all).toHaveLength(2)
    const [a, b] = FakeImage.all
    // next/image ведёт через оптимизатор: исходный адрес — в параметре url
    expect(a.src).toContain(encodeURIComponent('/a.webp'))
    expect(a.srcset).toContain('/_next/image')
    expect(a.sizes).toBe('160px')

    a.onload?.()
    await Promise.resolve()
    expect(done).toBe(false)

    b.onerror?.()
    await p
    expect(done).toBe(true)
  })

  it('медленная сеть — не ждёт дольше таймаута', async () => {
    vi.useFakeTimers()
    let done = false
    void preloadReelImages([card({ imageUrl: '/a.webp' })]).then(() => (done = true))

    await vi.advanceTimersByTimeAsync(PRELOAD_TIMEOUT_MS - 1)
    expect(done).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(done).toBe(true)
  })
})
