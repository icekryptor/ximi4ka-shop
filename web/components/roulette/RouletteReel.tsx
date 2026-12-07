'use client'

import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import Image from 'next/image'
import * as m from 'framer-motion/m'
import {
  ROULETTE_TIER_LABELS,
  type RouletteReelCard,
  type RouletteTier,
} from '@ximi4ka-shop/shared/types/roulette'
import { MotionRoot } from '@/components/motion/MotionRoot'
import { EASE_SMOOTH } from '@/lib/motion'
import { ROULETTE_SPIN_DURATION_S, ROULETTE_TIER_FRAME, reelTargetX } from '@/lib/roulette'
import { REEL_IMAGE_SIZES } from '@/lib/reelPreload'
import { GiftBox } from './GiftBox'

const GAP_PX = 8
/** Ширина ленты до первого замера (и в jsdom). */
const FALLBACK_VIEWPORT_PX = 324
/** Уже этой ширины в кадре 3 карточки, шире — 5. */
const WIDE_REEL_PX = 560
/** Запасной таймер остановки, если onAnimationComplete не придёт (фоновая вкладка). */
const SPIN_FALLBACK_MS = ROULETTE_SPIN_DURATION_S * 1000 + 300
/** Прокрутка начинается с этой карточки по центру. */
const START_INDEX = 2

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
// подарок цвета редкости. Подарок декоративный (aria-hidden), название — текстом рядом;
// в ленте он стоит (animated=false: 50 анимаций на ходу тормозили бы), в выигрыше — качается.
// Фото — во всю плашку, без светлых полей; пока грузится — ночной фон, не белый.
// Грузим сразу (eager): картинки ленты уже в кеше после preloadReelImages, а ленивая
// загрузка на бегу ленты опаздывает. sizes — общий с предзагрузкой.
function CardArt({ card, animated = false }: { card: RouletteReelCard; animated?: boolean }) {
  if (card.imageUrl) {
    return (
      <span className="relative block w-full h-full bg-[var(--x-night-2)]">
        <Image
          src={card.imageUrl}
          alt=""
          fill
          sizes={REEL_IMAGE_SIZES}
          loading="eager"
          className="object-cover"
        />
      </span>
    )
  }
  const collage = (card.collage ?? []).slice(0, 4)
  if (collage.length > 0) {
    return (
      <span
        className={`grid w-full h-full gap-0.5 bg-[var(--x-night-2)] ${
          collage.length === 1 ? 'grid-cols-1' : 'grid-cols-2 grid-rows-2'
        }`}
      >
        {collage.map((src, i) => (
          <span key={`${src}-${i}`} className="relative block">
            <Image
              src={src}
              alt=""
              fill
              sizes={REEL_IMAGE_SIZES}
              loading="eager"
              className="object-cover"
            />
          </span>
        ))}
      </span>
    )
  }
  return (
    <span className="flex items-center justify-center w-full h-full">
      <GiftBox tier={card.tier} animated={animated} className="w-[86%] h-[86%]" />
    </span>
  )
}

/**
 * Карточка ленты — роль card на непрозрачной ночи. Стекла нет: 50 карточек едут
 * под transform, backdrop-filter на каждой тормозил бы прокрутку. Цветом редкости
 * (`--tier` из ROULETTE_TIER_FRAME) — рамка с толстой нижней гранью, свечение вокруг
 * и отсвет снизу вверх.
 */
const REEL_CARD =
  'shrink-0 flex flex-col overflow-hidden rounded-[var(--x-radius-card)] border-2 border-b-[6px] bg-[var(--x-night-2)] bg-[linear-gradient(to_top,color-mix(in_oklch,var(--tier)_35%,transparent),transparent_60%)]'

/** Картинка с отступом от края карточки — роль на ступень ниже: field. */
const REEL_ART = 'aspect-square m-1.5 overflow-hidden rounded-[var(--x-radius-field)]'

const REEL_CAPTION =
  'm-0 px-2 pt-1 h-[3.4em] font-sans text-[length:var(--x-text-micro)] leading-[1.2] text-[var(--x-on-night)]'

function ReelCard({ card, width }: { card: RouletteReelCard; width: number }) {
  return (
    <div
      data-tier={card.tier}
      className={`${REEL_CARD} ${ROULETTE_TIER_FRAME[card.tier]}`}
      style={{ width }}
    >
      <div className={REEL_ART}>
        <CardArt card={card} />
      </div>
      <p className={`${REEL_CAPTION} line-clamp-2 overflow-hidden`}>{card.name}</p>
    </div>
  )
}

/** Заглушка под указателем — без редкости: пунктир светлым тоном ночи. */
const NEUTRAL_FRAME = 'border-dashed border-[var(--x-on-night-2)] [--tier:var(--x-on-night-2)]'

function PlaceholderCard({
  tier,
  width,
  centre,
  index,
}: {
  tier: RouletteTier | null
  width: number
  centre: boolean
  index: number
}) {
  return (
    <div
      data-placeholder={tier ?? 'neutral'}
      data-centre={centre ? 'true' : undefined}
      className={`${REEL_CARD} ${tier ? ROULETTE_TIER_FRAME[tier] : NEUTRAL_FRAME}`}
      style={{ width }}
    >
      <div className={`${REEL_ART} flex items-center justify-center`}>
        <GiftBox tier={tier} delay={index * 0.45} className="w-[86%] h-[86%]" />
      </div>
      <p className={`${REEL_CAPTION} uppercase tracking-[var(--x-tracking-caps)]`}>
        {tier ? ROULETTE_TIER_LABELS[tier] : '?'}
      </p>
    </div>
  )
}

/**
 * Карточка выигрыша — роль panel на ночном стекле. Цвет редкости — только рамка
 * миниатюры и точка у метки; текст светлый (--x-on-night).
 */
export function WinCard({ prize, children }: { prize: RouletteReelCard; children?: ReactNode }) {
  const tierVar = { '--tier': `var(--x-tier-${prize.tier})` } as CSSProperties
  return (
    <div
      data-testid="roulette-win"
      className="x-glass x-glass-night flex items-center gap-4 sm:gap-6 p-4 sm:p-5 rounded-[var(--x-radius-panel)]"
      style={tierVar}
    >
      <div
        className={`shrink-0 w-20 h-20 sm:w-24 sm:h-24 overflow-hidden rounded-[var(--x-radius-card)] border-2 border-b-[6px] bg-[var(--x-night-2)] ${ROULETTE_TIER_FRAME[prize.tier]}`}
      >
        <CardArt card={prize} animated />
      </div>
      <div className="flex flex-col gap-1.5 min-w-0">
        <p className="m-0 flex items-center gap-2 font-sans text-[length:var(--x-text-micro)] uppercase tracking-[var(--x-tracking-caps)] text-[var(--x-on-night)]">
          <span
            data-tier-dot
            aria-hidden="true"
            className="size-2 shrink-0 rounded-full bg-[var(--tier)] shadow-[0_0_8px_var(--tier)]"
          />
          Выпало · {ROULETTE_TIER_LABELS[prize.tier]}
        </p>
        <p className="m-0 font-display font-semibold text-[length:var(--x-text-h3)] leading-[var(--x-leading-heading)] tracking-[var(--x-tracking-display)] text-[var(--x-on-night)] break-words">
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
          <ReelCard key={i} card={c} width={card} />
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
          <PlaceholderCard
            key={i}
            index={i}
            tier={tier}
            width={card}
            centre={i === PLACEHOLDER_CENTER}
          />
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
        className="relative py-3 overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_8%,black_92%,transparent)]"
      >
        {track}
        {/* Указатель — лаймом по центру; края ленты гаснут маской контейнера. */}
        <span className="pointer-events-none absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-[var(--x-lime)]" />
        <span className="pointer-events-none absolute top-0 left-1/2 -translate-x-1/2 border-x-[9px] border-x-transparent border-t-[12px] border-t-[var(--x-lime)]" />
        <span className="pointer-events-none absolute bottom-0 left-1/2 -translate-x-1/2 border-x-[9px] border-x-transparent border-b-[12px] border-b-[var(--x-lime)]" />
      </div>
    </MotionRoot>
  )
}
