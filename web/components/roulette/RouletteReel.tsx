'use client'

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import Image from 'next/image'
import * as m from 'framer-motion/m'
import { FlaskConical } from 'lucide-react'
import {
  ROULETTE_TIER_LABELS,
  type RouletteReelCard,
  type RouletteTier,
} from '@ximi4ka-shop/shared/types/roulette'
import { MotionRoot } from '@/components/motion/MotionRoot'
import { EASE_SMOOTH } from '@/lib/motion'
import { ROULETTE_SPIN_DURATION_S, ROULETTE_TIER_FRAME, reelTargetX } from '@/lib/roulette'

const GAP_PX = 8
/** Ширина ленты до первого замера (и в jsdom). */
const FALLBACK_VIEWPORT_PX = 324
/** Уже этой ширины в кадре 3 карточки, шире — 5. */
const WIDE_REEL_PX = 560
/** Запасной таймер остановки, если onAnimationComplete не придёт (фоновая вкладка). */
const SPIN_FALLBACK_MS = ROULETTE_SPIN_DURATION_S * 1000 + 300
/** Прокрутка начинается с этой карточки по центру. */
const START_INDEX = 2
/** Карточки рядом с выигрышной грузим сразу: на них лента замедляется. */
const EAGER_AROUND_WIN = 4

/**
 * До нажатия — заглушки рамок редкостей; под указателем — нейтральная, без редкости
 * (null): золотая по центру читалась как обещание легендарного приза.
 */
const PLACEHOLDER_TIERS: (RouletteTier | null)[] = [
  'common',
  'uncommon',
  'rare',
  null,
  'epic',
  'legendary',
  'common',
]
const PLACEHOLDER_CENTER = 3

function geometry(viewportPx: number) {
  const vp = viewportPx > 0 ? viewportPx : FALLBACK_VIEWPORT_PX
  const perView = vp < WIDE_REEL_PX ? 3 : 5
  const card = (vp - GAP_PX * (perView - 1)) / perView
  return { vp, card }
}

// Картинка карточки: фото товара, коллаж состава комплекта (2×2, 1–4 фото) или
// колба. Колба — декоративная (aria-hidden ставит lucide), название — текстом рядом.
function CardArt({
  card,
  sizes,
  eager = false,
}: {
  card: RouletteReelCard
  sizes: string
  eager?: boolean
}) {
  const loading = eager ? 'eager' : 'lazy'
  if (card.imageUrl) {
    return (
      <span className="relative block w-full h-full bg-[var(--color-lj-cream)]">
        <Image
          src={card.imageUrl}
          alt=""
          fill
          sizes={sizes}
          loading={loading}
          className="object-contain p-1"
        />
      </span>
    )
  }
  const collage = (card.collage ?? []).slice(0, 4)
  if (collage.length > 0) {
    return (
      <span
        className={`grid w-full h-full gap-px bg-[var(--color-lj-cream)] ${
          collage.length === 1 ? 'grid-cols-1' : 'grid-cols-2 grid-rows-2'
        }`}
      >
        {collage.map((src, i) => (
          <span key={`${src}-${i}`} className="relative block">
            <Image
              src={src}
              alt=""
              fill
              sizes={sizes}
              loading={loading}
              className="object-contain p-0.5"
            />
          </span>
        ))}
      </span>
    )
  }
  return (
    <span className="flex items-center justify-center w-full h-full text-[var(--tier)]">
      <FlaskConical className="w-1/2 h-1/2" strokeWidth={1.5} />
    </span>
  )
}

function ReelCard({
  card,
  width,
  eager,
}: {
  card: RouletteReelCard
  width: number
  eager: boolean
}) {
  return (
    <div
      className={`shrink-0 flex flex-col overflow-hidden rounded-[6px] border-2 bg-[var(--color-lj-ink-elevated)] ${ROULETTE_TIER_FRAME[card.tier]}`}
      style={{ width }}
    >
      <div className="aspect-square">
        <CardArt card={card} sizes="160px" eager={eager} />
      </div>
      <p className="m-0 px-2 pt-2 h-[3.4em] text-[0.6875rem] leading-[1.2] text-[var(--color-lj-bone)] line-clamp-2 overflow-hidden">
        {card.name}
      </p>
      <span className="block h-1 bg-[var(--tier)]" />
    </div>
  )
}

const NEUTRAL_FRAME = 'border-[var(--color-lj-bone-mute)] [--tier:var(--color-lj-bone-mute)]'

function PlaceholderCard({
  tier,
  width,
  centre,
}: {
  tier: RouletteTier | null
  width: number
  centre: boolean
}) {
  return (
    <div
      data-placeholder={tier ?? 'neutral'}
      data-centre={centre ? 'true' : undefined}
      className={`shrink-0 flex flex-col overflow-hidden rounded-[6px] border-2 bg-[var(--color-lj-ink-elevated)] ${tier ? ROULETTE_TIER_FRAME[tier] : NEUTRAL_FRAME}`}
      style={{ width }}
    >
      <div className="aspect-square flex items-center justify-center text-[var(--tier)]">
        <FlaskConical className="w-1/2 h-1/2" strokeWidth={1.5} />
      </div>
      <p className="m-0 px-2 pt-2 h-[3.4em] font-lj-mono text-[0.625rem] uppercase tracking-[0.08em] text-[var(--tier)]">
        {tier ? ROULETTE_TIER_LABELS[tier] : '?'}
      </p>
      <span className="block h-1 bg-[var(--tier)]" />
    </div>
  )
}

export function WinCard({ prize, children }: { prize: RouletteReelCard; children?: ReactNode }) {
  return (
    <div
      data-testid="roulette-win"
      className={`flex items-center gap-4 sm:gap-6 p-4 sm:p-5 rounded-[8px] border-2 bg-[var(--color-lj-ink-elevated)] ${ROULETTE_TIER_FRAME[prize.tier]}`}
    >
      <div className="shrink-0 w-20 h-20 sm:w-24 sm:h-24 overflow-hidden rounded-[4px] bg-[var(--color-lj-ink)]">
        <CardArt card={prize} sizes="96px" eager />
      </div>
      <div className="flex flex-col gap-1.5 min-w-0">
        <p className="m-0 font-lj-mono text-[length:var(--text-lj-mono-xs)] uppercase tracking-[0.08em] text-[var(--tier)]">
          Выпало · {ROULETTE_TIER_LABELS[prize.tier]}
        </p>
        <p className="m-0 font-lj-display font-[800] text-[clamp(1.25rem,3vw,1.75rem)] leading-[1.05] tracking-[-0.03em] text-[var(--color-lj-bone)] break-words">
          {prize.name}
        </p>
        {children}
      </div>
    </div>
  )
}

export interface RouletteReelProps {
  /** null — лента ещё не пришла: заглушки рамок редкостей. */
  won: { reel: RouletteReelCard[]; winIndex: number } | null
  /** true — прокрутка от карточки 2 до winIndex; false — сразу на winIndex. */
  animating: boolean
  /** Прокрутка закончилась (onAnimationComplete или запасной таймер). */
  onDone: () => void
}

export function RouletteReel({ won, animating, onDone }: RouletteReelProps) {
  const [viewportPx, setViewportPx] = useState(0)
  const onDoneRef = useRef(onDone)
  const done = useRef(false)

  useEffect(() => {
    onDoneRef.current = onDone
  })

  // Ширина ленты → ширина карточки: треть ленты на мобильном, пятая часть на широком.
  const measureReel = useCallback((el: HTMLDivElement | null) => {
    if (!el) return
    const update = () => setViewportPx(el.clientWidth)
    update()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const finish = useCallback(() => {
    if (done.current) return
    done.current = true
    onDoneRef.current()
  }, [])

  // Запасной таймер остановки: onDone по onAnimationComplete или по таймеру — что раньше.
  const running = animating && won !== null
  useEffect(() => {
    if (!running) return
    done.current = false
    const id = setTimeout(finish, SPIN_FALLBACK_MS)
    return () => clearTimeout(id)
  }, [running, finish])

  const { vp, card } = geometry(viewportPx)

  let track: ReactNode
  if (won) {
    const targetX = reelTargetX(won.winIndex, card, GAP_PX, vp)
    track = (
      <m.div
        key="reel"
        className="flex w-max"
        style={{ gap: GAP_PX }}
        initial={animating ? { x: reelTargetX(START_INDEX, card, GAP_PX, vp) } : false}
        animate={{ x: targetX }}
        transition={
          animating ? { duration: ROULETTE_SPIN_DURATION_S, ease: EASE_SMOOTH } : { duration: 0 }
        }
        onAnimationComplete={animating ? finish : undefined}
      >
        {won.reel.map((c, i) => (
          <ReelCard
            key={i}
            card={c}
            width={card}
            eager={Math.abs(i - won.winIndex) <= EAGER_AROUND_WIN}
          />
        ))}
      </m.div>
    )
  } else {
    track = (
      <div
        key="placeholder"
        className="flex w-max"
        style={{
          gap: GAP_PX,
          transform: `translateX(${reelTargetX(PLACEHOLDER_CENTER, card, GAP_PX, vp)}px)`,
        }}
      >
        {PLACEHOLDER_TIERS.map((tier, i) => (
          <PlaceholderCard key={i} tier={tier} width={card} centre={i === PLACEHOLDER_CENTER} />
        ))}
      </div>
    )
  }

  return (
    <MotionRoot>
      <div
        ref={measureReel}
        data-testid="roulette-reel"
        aria-hidden="true"
        className="relative py-3 overflow-hidden"
      >
        {track}
        {/* Края ленты уходят в тень, указатель — по центру. */}
        <span className="pointer-events-none absolute inset-y-0 left-0 w-8 sm:w-16 bg-gradient-to-r from-[var(--color-lj-ink)] to-transparent" />
        <span className="pointer-events-none absolute inset-y-0 right-0 w-8 sm:w-16 bg-gradient-to-l from-[var(--color-lj-ink)] to-transparent" />
        <span className="pointer-events-none absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-[var(--color-lj-bone)] opacity-80" />
        <span className="pointer-events-none absolute top-0 left-1/2 -translate-x-1/2 border-x-[9px] border-x-transparent border-t-[12px] border-t-[var(--color-lj-bone)]" />
        <span className="pointer-events-none absolute bottom-0 left-1/2 -translate-x-1/2 border-x-[9px] border-x-transparent border-b-[12px] border-b-[var(--color-lj-bone)]" />
      </div>
    </MotionRoot>
  )
}
