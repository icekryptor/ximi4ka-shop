'use client'

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { useReducedMotion } from 'framer-motion'
import * as m from 'framer-motion/m'
import { FlaskConical } from 'lucide-react'
import {
  ROULETTE_TIER_LABELS,
  ROULETTE_WIN_INDEX,
  type PublicOrderSpin,
  type RouletteReelCard,
  type RouletteTier,
} from '@ximi4ka-shop/shared/types/roulette'
import { MotionRoot } from '@/components/motion/MotionRoot'
import { spinOrder } from '@/lib/api'
import { EASE_SMOOTH } from '@/lib/motion'
import {
  ROULETTE_SPIN_DURATION_S,
  ROULETTE_TIER_FRAME,
  RULES_PATH,
  reelTargetX,
} from '@/lib/roulette'

interface Props {
  orderNumber: string
  token: string
  spin: PublicOrderSpin
  /** Спин завершён здесь, на странице (показан приз или «отдыхает»): перечитать статус. */
  onSpun: () => void
}

interface Won {
  /** null — лента не пришла: показываем только карточку выигрыша. */
  reel: RouletteReelCard[] | null
  winIndex: number
  prize: RouletteReelCard
}

// Что покупатель сделал на этой странице. null — ещё ничего: вид берём из пропса
// spin (pending → кнопка, spun → сразу выигрыш, skipped → «отдыхает»). Как только
// покупатель нажал «Крутить», вид ведёт локальное состояние, и новые пропсы
// (поллинг статуса во время прокрутки) его не сбрасывают.
type Local =
  | { phase: 'loading' }
  | { phase: 'error' }
  | { phase: 'spinning'; won: Won }
  | { phase: 'won'; won: Won }
  | { phase: 'skipped' }

type View =
  | { kind: 'idle'; loading: boolean; error: boolean }
  | { kind: 'spinning'; won: Won }
  | { kind: 'won'; won: Won }
  | { kind: 'skipped' }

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

function wonFrom(spin: PublicOrderSpin): Won | null {
  if (spin.status !== 'spun') return null
  const winIndex = spin.winIndex ?? ROULETTE_WIN_INDEX
  const reel = spin.reel && spin.reel[winIndex] ? spin.reel : null
  const prize = reel?.[winIndex] ?? spin.prize
  return prize ? { reel, winIndex, prize } : null
}

function resolveView(local: Local | null, spin: PublicOrderSpin): View {
  if (local?.phase === 'spinning') return { kind: 'spinning', won: local.won }
  if (local?.phase === 'won') return { kind: 'won', won: local.won }
  if (local?.phase === 'skipped') return { kind: 'skipped' }
  if (local?.phase === 'loading') return { kind: 'idle', loading: true, error: false }
  const won = wonFrom(spin)
  if (won) return { kind: 'won', won }
  if (spin.status === 'skipped') return { kind: 'skipped' }
  return { kind: 'idle', loading: false, error: local?.phase === 'error' }
}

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

function WinCard({ prize }: { prize: RouletteReelCard }) {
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
        <p className="m-0 text-sm text-[var(--color-lj-bone)] opacity-80">
          Положим в посылку вместе с заказом
        </p>
      </div>
    </div>
  )
}

export function RouletteBlock({ orderNumber, token, spin, onSpun }: Props) {
  const reduce = useReducedMotion()
  const titleId = useId()
  const [local, setLocal] = useState<Local | null>(null)
  const [viewportPx, setViewportPx] = useState(0)
  const busy = useRef(false)
  const mounted = useRef(true)
  const notified = useRef(false)
  const onSpunRef = useRef(onSpun)

  useEffect(() => {
    onSpunRef.current = onSpun
  })
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  const view = resolveView(local, spin)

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

  const finishSpin = useCallback(() => {
    setLocal((cur) => (cur?.phase === 'spinning' ? { phase: 'won', won: cur.won } : cur))
  }, [])

  // Запасной таймер остановки: приз показываем по onAnimationComplete или по
  // таймеру — что раньше.
  const spinning = local?.phase === 'spinning'
  useEffect(() => {
    if (!spinning) return
    const id = setTimeout(finishSpin, SPIN_FALLBACK_MS)
    return () => clearTimeout(id)
  }, [spinning, finishSpin])

  // Спин завершён на этой странице — родитель перечитывает статус (СДЭК, трек).
  const finished = local?.phase === 'won' || local?.phase === 'skipped'
  useEffect(() => {
    if (!finished || notified.current) return
    notified.current = true
    onSpunRef.current()
  }, [finished])

  async function handleSpin() {
    if (busy.current) return
    busy.current = true
    setLocal({ phase: 'loading' })
    try {
      const result = await spinOrder(orderNumber, token)
      if (!mounted.current) return
      const won = wonFrom(result)
      if (won) {
        setLocal(reduce || !won.reel ? { phase: 'won', won } : { phase: 'spinning', won })
      } else if (result.status === 'skipped') {
        setLocal({ phase: 'skipped' })
      } else {
        throw new Error('spin_not_finished')
      }
    } catch {
      busy.current = false
      if (mounted.current) setLocal({ phase: 'error' })
    }
  }

  const { vp, card } = geometry(viewportPx)
  const showReel = view.kind !== 'skipped' && !(view.kind === 'won' && !view.won.reel)

  let reel: ReactNode = null
  if (view.kind === 'spinning' || view.kind === 'won') {
    const { reel: cards, winIndex } = view.won
    const animating = view.kind === 'spinning'
    const targetX = reelTargetX(winIndex, card, GAP_PX, vp)
    reel = (
      <m.div
        key="reel"
        className="flex w-max"
        style={{ gap: GAP_PX }}
        initial={animating ? { x: reelTargetX(START_INDEX, card, GAP_PX, vp) } : false}
        animate={{ x: targetX }}
        transition={
          animating ? { duration: ROULETTE_SPIN_DURATION_S, ease: EASE_SMOOTH } : { duration: 0 }
        }
        onAnimationComplete={animating ? finishSpin : undefined}
      >
        {(cards ?? []).map((c, i) => (
          <ReelCard
            key={i}
            card={c}
            width={card}
            eager={Math.abs(i - winIndex) <= EAGER_AROUND_WIN}
          />
        ))}
      </m.div>
    )
  } else if (view.kind === 'idle') {
    reel = (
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

  const prize = view.kind === 'won' ? view.won.prize : null

  return (
    <MotionRoot>
      <section
        aria-labelledby={titleId}
        className="bg-[var(--color-lj-ink)] text-[var(--color-lj-bone)] px-5 py-6 sm:p-8 max-w-3xl mb-8 overflow-hidden"
      >
        <div className="flex items-center justify-between gap-4 font-lj-mono text-[length:var(--text-lj-mono-xs)] uppercase tracking-[0.08em] text-[var(--color-lj-bone-mute)] mb-5 pb-4 border-b border-[var(--color-lj-rule-on-ink)]">
          <span>Акция</span>
          <span>Новый год</span>
        </div>

        <h2
          id={titleId}
          className="font-lj-display font-[900] text-[clamp(1.5rem,3.5vw,2.25rem)] leading-[1] tracking-[-0.035em] m-0 mb-3"
        >
          Новогодняя рулетка: ещё один подарок к заказу
        </h2>
        {view.kind === 'idle' && (
          <p className="m-0 mb-6 text-base text-[var(--color-lj-bone)] opacity-80 max-w-[52ch]">
            Крутите ленту — что выпадет, то и положим в посылку бесплатно. Не успеете — рулетка
            прокрутится сама, приз не пропадёт.
          </p>
        )}

        {showReel && (
          <div
            ref={measureReel}
            data-testid="roulette-reel"
            aria-hidden="true"
            className="relative -mx-5 sm:-mx-8 mb-6 py-3 overflow-hidden"
          >
            {reel}
            {/* Края ленты уходят в тень, указатель — по центру. */}
            <span className="pointer-events-none absolute inset-y-0 left-0 w-8 sm:w-16 bg-gradient-to-r from-[var(--color-lj-ink)] to-transparent" />
            <span className="pointer-events-none absolute inset-y-0 right-0 w-8 sm:w-16 bg-gradient-to-l from-[var(--color-lj-ink)] to-transparent" />
            <span className="pointer-events-none absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-[var(--color-lj-bone)] opacity-80" />
            <span className="pointer-events-none absolute top-0 left-1/2 -translate-x-1/2 border-x-[9px] border-x-transparent border-t-[12px] border-t-[var(--color-lj-bone)]" />
            <span className="pointer-events-none absolute bottom-0 left-1/2 -translate-x-1/2 border-x-[9px] border-x-transparent border-b-[12px] border-b-[var(--color-lj-bone)]" />
          </div>
        )}

        <div data-testid="roulette-live" aria-live="polite" className="flex flex-col gap-3">
          {prize && <WinCard prize={prize} />}
          {view.kind === 'skipped' && (
            <div className="flex flex-col gap-1">
              <p className="m-0 font-lj-display font-[800] text-xl tracking-[-0.02em]">
                Рулетка сегодня отдыхает
              </p>
              <p className="m-0 text-base opacity-80 max-w-[52ch]">
                Заказ соберём и отправим как обычно.
              </p>
            </div>
          )}
          {view.kind === 'idle' && view.error && (
            <p className="m-0 text-base text-[var(--color-stock-danger)]">
              Не получилось — попробуйте ещё раз
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-x-6 gap-y-4 mt-6">
          {(view.kind === 'idle' || view.kind === 'spinning') && (
            <button
              type="button"
              data-testid="roulette-spin"
              onClick={handleSpin}
              disabled={view.kind === 'spinning' || view.loading}
              className="inline-flex items-center gap-3 px-7 py-4 font-lj-mono text-[0.8125rem] font-medium uppercase tracking-[0.08em] rounded-full lj-cta-bright disabled:opacity-60 disabled:cursor-not-allowed disabled:transform-none"
            >
              {view.kind === 'spinning' ? 'Крутим…' : view.loading ? 'Запускаем…' : 'Крутить'}
            </button>
          )}
          <Link
            href={RULES_PATH}
            prefetch={false}
            className="font-lj-mono text-[length:var(--text-lj-mono-sm)] uppercase tracking-[0.08em] text-[var(--color-lj-bone-mute)] underline underline-offset-4 hover:text-[var(--color-lj-bone)]"
          >
            Правила акции
          </Link>
        </div>
      </section>
    </MotionRoot>
  )
}
