import { useId, type CSSProperties, type ReactNode } from 'react'
import type { RouletteTier } from '@ximi4ka-shop/shared/types/roulette'

/**
 * Изометрическая коробка-подарок для карточек рулетки. Чем выше редкость, тем богаче
 * подарок: серый — лента без банта; зелёный — бант; синий — бант и горошек; фиолетовый —
 * бант с хвостами, звёзды и искры; золотой — большой бант с камнем, лучи, блик и
 * подпрыгивающая крышка. tier = null — «загадочный» подарок под указателем: контур и «?».
 *
 * Движение — CSS-классы `x-gift-*` из globals.css; при prefers-reduced-motion подарок
 * стоит. `animated={false}` — статичная коробка (в ленте прокрутки: 50 анимаций на ходу
 * тормозили бы). Декоративный: aria-hidden, название приза — текстом рядом.
 */

interface Palette {
  top: [string, string]
  left: [string, string]
  right: [string, string]
  ribbon: [string, string, string]
  accent: string
}

const PALETTES: Record<RouletteTier, Palette> = {
  common: {
    top: ['oklch(0.9 0.015 290)', 'oklch(0.8 0.02 290)'],
    left: ['oklch(0.76 0.025 290)', 'oklch(0.66 0.025 290)'],
    right: ['oklch(0.6 0.03 290)', 'oklch(0.5 0.03 290)'],
    ribbon: ['oklch(0.97 0.01 290)', 'oklch(0.88 0.015 290)', 'oklch(0.76 0.02 290)'],
    accent: 'oklch(0.97 0.01 290)',
  },
  uncommon: {
    top: ['oklch(0.88 0.15 150)', 'oklch(0.78 0.18 150)'],
    left: ['oklch(0.72 0.18 150)', 'oklch(0.6 0.16 152)'],
    right: ['oklch(0.55 0.15 152)', 'oklch(0.45 0.12 155)'],
    ribbon: ['oklch(0.98 0.03 95)', 'oklch(0.92 0.05 95)', 'oklch(0.8 0.06 90)'],
    accent: 'oklch(0.98 0.03 95)',
  },
  rare: {
    top: ['oklch(0.82 0.12 240)', 'oklch(0.7 0.15 245)'],
    left: ['oklch(0.64 0.16 248)', 'oklch(0.52 0.16 252)'],
    right: ['oklch(0.47 0.15 255)', 'oklch(0.38 0.13 258)'],
    ribbon: ['oklch(0.99 0.01 240)', 'oklch(0.9 0.03 240)', 'oklch(0.78 0.05 240)'],
    accent: 'oklch(0.99 0.01 240)',
  },
  epic: {
    top: ['oklch(0.78 0.15 300)', 'oklch(0.66 0.19 300)'],
    left: ['oklch(0.6 0.2 300)', 'oklch(0.48 0.2 298)'],
    right: ['oklch(0.43 0.18 296)', 'oklch(0.34 0.15 294)'],
    ribbon: ['oklch(0.9 0.1 350)', 'oklch(0.78 0.16 350)', 'oklch(0.64 0.18 352)'],
    accent: 'oklch(0.92 0.14 88)',
  },
  legendary: {
    top: ['oklch(0.97 0.09 95)', 'oklch(0.86 0.16 85)'],
    left: ['oklch(0.84 0.16 82)', 'oklch(0.7 0.15 70)'],
    right: ['oklch(0.66 0.14 65)', 'oklch(0.52 0.12 55)'],
    ribbon: ['oklch(0.7 0.21 25)', 'oklch(0.58 0.21 25)', 'oklch(0.46 0.18 22)'],
    accent: 'oklch(0.98 0.06 95)',
  },
}

const TIER_RANK: Record<RouletteTier, number> = {
  common: 0,
  uncommon: 1,
  rare: 2,
  epic: 3,
  legendary: 4,
}

// Геометрия (viewBox 0 0 120 120): изометрия 2:1. Тело коробки — от y=56 до 109,
// крышка шире тела на 4 и толщиной 10, её верх — ромб с центром (60, 48).
const BODY_LEFT = '26,56 60,73 60,109 26,92'
const BODY_RIGHT = '60,73 94,56 94,92 60,109'
const LID_TOP = '60,29 98,48 60,67 22,48'
const LID_LEFT = '22,48 60,67 60,77 22,58'
const LID_RIGHT = '60,67 98,48 98,58 60,77'
const RIB_BODY_LEFT = '39,62.5 47,66.5 47,102.5 39,98.5'
const RIB_BODY_RIGHT = '73,66.5 81,62.5 81,98.5 73,102.5'
const RIB_LID_LEFT = '36.8,55.4 45.2,59.6 45.2,69.6 36.8,65.4'
const RIB_LID_RIGHT = '74.8,59.6 83.2,55.4 83.2,65.4 74.8,69.6'
const RIB_TOP_A = '36.8,40.6 45.2,36.4 83.2,55.4 74.8,59.6'
const RIB_TOP_B = '74.8,36.4 83.2,40.6 45.2,59.6 36.8,55.4'

/** Наклон граней изометрии: atan(1/2). */
const SKEW_DEG = 26.565

/** Искры вокруг коробки: x, y, размер, задержка мерцания (с). */
const SPARKS: [number, number, number, number][] = [
  [16, 30, 5, 0],
  [104, 24, 6, 0.7],
  [108, 78, 4, 1.4],
  [12, 82, 4, 2.1],
  [60, 10, 5, 1.05],
  [96, 102, 3.5, 1.75],
]

function Spark({
  x,
  y,
  r,
  delay,
  fill,
}: {
  x: number
  y: number
  r: number
  delay: number
  fill: string
}) {
  const k = r * 0.28
  return (
    <path
      className="x-gift-spark"
      style={{ animationDelay: `calc(var(--gift-delay, 0s) + ${delay}s)` } as CSSProperties}
      d={`M${x} ${y - r}Q${x + k} ${y - k} ${x + r} ${y}Q${x + k} ${y + k} ${x} ${y + r}Q${x - k} ${y + k} ${x - r} ${y}Q${x - k} ${y - k} ${x} ${y - r}Z`}
      fill={fill}
    />
  )
}

/** Звёздочка-узор на гранях эпического подарка. */
function star(cx: number, cy: number, r: number): string {
  const pts: string[] = []
  for (let i = 0; i < 10; i++) {
    const a = (Math.PI / 5) * i - Math.PI / 2
    const rr = i % 2 === 0 ? r : r * 0.45
    pts.push(`${(cx + rr * Math.cos(a)).toFixed(2)},${(cy + rr * Math.sin(a)).toFixed(2)}`)
  }
  return pts.join(' ')
}

function Bow({ id, p, rank }: { id: string; p: Palette; rank: number }) {
  if (rank === 0) {
    // Серый: плоский узел ленты без банта.
    return <ellipse cx="60" cy="48" rx="7" ry="3.6" fill={`url(#${id}-rib)`} />
  }
  const big = rank === 4
  const s = big ? 1.22 : 1
  return (
    <g transform={`translate(60 47) scale(${s}) translate(-60 -47)`}>
      {rank >= 3 && (
        // Хвосты ленты, спадающие на крышку к передней грани.
        <g fill={p.ribbon[1]} stroke={p.ribbon[2]} strokeWidth="0.8" strokeLinejoin="round">
          <path d="M58 48 L50 63 L53.8 61.6 L55.6 65 L61.5 49 Z" />
          <path d="M62 48 L70 63 L66.2 61.6 L64.4 65 L58.5 49 Z" />
        </g>
      )}
      <path
        d="M60 46 C52 30 34 31 38 41 C40 46 50 48 60 48 Z"
        fill={`url(#${id}-rib)`}
        stroke={p.ribbon[2]}
        strokeWidth="0.8"
      />
      <path
        d="M60 46 C68 30 86 31 82 41 C80 46 70 48 60 48 Z"
        fill={`url(#${id}-rib)`}
        stroke={p.ribbon[2]}
        strokeWidth="0.8"
      />
      {/* Складки внутри петель. */}
      <path
        d="M57 45 C50 37 42 36 41 40"
        fill="none"
        stroke={p.ribbon[2]}
        strokeWidth="1"
        opacity="0.6"
      />
      <path
        d="M63 45 C70 37 78 36 79 40"
        fill="none"
        stroke={p.ribbon[2]}
        strokeWidth="1"
        opacity="0.6"
      />
      <ellipse
        cx="60"
        cy="46.5"
        rx="4.6"
        ry="3.6"
        fill={p.ribbon[1]}
        stroke={p.ribbon[2]}
        strokeWidth="0.8"
      />
      {big ? (
        // Камень в узле легендарного банта.
        <g>
          <path d="M60 42.6 L63.2 46.4 L60 50 L56.8 46.4 Z" fill="oklch(0.72 0.17 220)" />
          <path d="M60 42.6 L63.2 46.4 L60 46.4 Z" fill="oklch(0.9 0.08 210)" />
          <circle className="x-gift-spark" cx="58.8" cy="44.6" r="0.9" fill="white" />
        </g>
      ) : (
        <ellipse cx="58.8" cy="45.4" rx="1.6" ry="1" fill="white" opacity="0.55" />
      )}
    </g>
  )
}

function GiftShape({ id, tier }: { id: string; tier: RouletteTier }) {
  const p = PALETTES[tier]
  const rank = TIER_RANK[tier]
  const pattern = rank === 2 ? 'dots' : rank === 3 ? 'stars' : rank === 4 ? 'diamonds' : null

  return (
    <>
      <defs>
        <linearGradient id={`${id}-top`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={p.top[0]} />
          <stop offset="1" stopColor={p.top[1]} />
        </linearGradient>
        <linearGradient id={`${id}-left`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={p.left[0]} />
          <stop offset="1" stopColor={p.left[1]} />
        </linearGradient>
        <linearGradient id={`${id}-right`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={p.right[0]} />
          <stop offset="1" stopColor={p.right[1]} />
        </linearGradient>
        <linearGradient id={`${id}-rib`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={p.ribbon[0]} />
          <stop offset="1" stopColor={p.ribbon[1]} />
        </linearGradient>
        {pattern === 'dots' && (
          <>
            <pattern
              id={`${id}-pl`}
              width="9"
              height="9"
              patternUnits="userSpaceOnUse"
              patternTransform={`skewY(${SKEW_DEG})`}
            >
              <circle cx="2.5" cy="2.5" r="1.5" fill={p.accent} opacity="0.55" />
              <circle cx="7" cy="7" r="1.5" fill={p.accent} opacity="0.55" />
            </pattern>
            <pattern
              id={`${id}-pr`}
              width="9"
              height="9"
              patternUnits="userSpaceOnUse"
              patternTransform={`skewY(${-SKEW_DEG})`}
            >
              <circle cx="2.5" cy="2.5" r="1.5" fill={p.accent} opacity="0.4" />
              <circle cx="7" cy="7" r="1.5" fill={p.accent} opacity="0.4" />
            </pattern>
          </>
        )}
        {pattern === 'stars' && (
          <>
            <pattern
              id={`${id}-pl`}
              width="12"
              height="12"
              patternUnits="userSpaceOnUse"
              patternTransform={`skewY(${SKEW_DEG})`}
            >
              <polygon points={star(3.5, 3.5, 2.6)} fill={p.accent} opacity="0.8" />
              <polygon points={star(9.5, 9.5, 1.6)} fill={p.accent} opacity="0.55" />
            </pattern>
            <pattern
              id={`${id}-pr`}
              width="12"
              height="12"
              patternUnits="userSpaceOnUse"
              patternTransform={`skewY(${-SKEW_DEG})`}
            >
              <polygon points={star(3.5, 3.5, 2.6)} fill={p.accent} opacity="0.6" />
              <polygon points={star(9.5, 9.5, 1.6)} fill={p.accent} opacity="0.4" />
            </pattern>
          </>
        )}
        {pattern === 'diamonds' && (
          <>
            <pattern
              id={`${id}-pl`}
              width="10"
              height="10"
              patternUnits="userSpaceOnUse"
              patternTransform={`skewY(${SKEW_DEG})`}
            >
              <path
                d="M5 0 L10 5 L5 10 L0 5 Z"
                fill="none"
                stroke={p.accent}
                strokeWidth="0.7"
                opacity="0.6"
              />
              <circle cx="5" cy="5" r="0.9" fill={p.accent} opacity="0.9" />
            </pattern>
            <pattern
              id={`${id}-pr`}
              width="10"
              height="10"
              patternUnits="userSpaceOnUse"
              patternTransform={`skewY(${-SKEW_DEG})`}
            >
              <path
                d="M5 0 L10 5 L5 10 L0 5 Z"
                fill="none"
                stroke={p.accent}
                strokeWidth="0.7"
                opacity="0.45"
              />
              <circle cx="5" cy="5" r="0.9" fill={p.accent} opacity="0.7" />
            </pattern>
          </>
        )}
        {rank === 4 && (
          <>
            <radialGradient id={`${id}-halo`}>
              <stop offset="0" stopColor="oklch(0.92 0.14 90)" stopOpacity="0.85" />
              <stop offset="0.55" stopColor="oklch(0.84 0.16 82)" stopOpacity="0.25" />
              <stop offset="1" stopColor="oklch(0.84 0.16 82)" stopOpacity="0" />
            </radialGradient>
            <radialGradient id={`${id}-ray`} gradientUnits="userSpaceOnUse" cx="60" cy="66" r="60">
              <stop offset="0.3" stopColor="oklch(0.95 0.12 92)" stopOpacity="0.95" />
              <stop offset="1" stopColor="oklch(0.9 0.15 85)" stopOpacity="0" />
            </radialGradient>
            <linearGradient id={`${id}-shine`} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stopColor="white" stopOpacity="0" />
              <stop offset="0.5" stopColor="white" stopOpacity="0.75" />
              <stop offset="1" stopColor="white" stopOpacity="0" />
            </linearGradient>
            <clipPath id={`${id}-clip`}>
              <polygon points="26,56 22,48 60,29 98,48 94,56 94,92 60,109 26,92" />
            </clipPath>
          </>
        )}
        {rank === 3 && (
          <radialGradient id={`${id}-halo`}>
            <stop offset="0" stopColor="oklch(0.7 0.17 300)" stopOpacity="0.55" />
            <stop offset="1" stopColor="oklch(0.7 0.17 300)" stopOpacity="0" />
          </radialGradient>
        )}
      </defs>

      {/* Ореол и лучи за коробкой. */}
      {rank >= 3 && (
        <circle
          className="x-gift-halo"
          cx="60"
          cy="66"
          r={rank === 4 ? 56 : 46}
          fill={`url(#${id}-halo)`}
        />
      )}
      {rank === 4 && (
        <g className="x-gift-rays" style={{ mixBlendMode: 'screen' }}>
          {Array.from({ length: 12 }, (_, i) => (
            <path
              key={i}
              d="M60 66 L56.5 6 L63.5 6 Z"
              fill={`url(#${id}-ray)`}
              opacity={i % 2 ? 0.5 : 1}
              transform={`rotate(${i * 30} 60 66)`}
            />
          ))}
        </g>
      )}

      {/* Тень на полу — сжимается, когда коробка подпрыгивает. */}
      <ellipse
        className="x-gift-shadow"
        cx="60"
        cy="110"
        rx="34"
        ry="6.5"
        fill="black"
        opacity="0.35"
      />

      <g className="x-gift-body">
        <polygon points={BODY_LEFT} fill={`url(#${id}-left)`} />
        <polygon points={BODY_RIGHT} fill={`url(#${id}-right)`} />
        {pattern && (
          <>
            <polygon points={BODY_LEFT} fill={`url(#${id}-pl)`} />
            <polygon points={BODY_RIGHT} fill={`url(#${id}-pr)`} />
          </>
        )}
        <polygon points={RIB_BODY_LEFT} fill={p.ribbon[1]} />
        <polygon points={RIB_BODY_RIGHT} fill={p.ribbon[2]} />
        {/* Переднее ребро — тонкий блик. */}
        <line
          x1="60"
          y1="77"
          x2="60"
          y2="109"
          stroke="white"
          strokeOpacity="0.35"
          strokeWidth="0.8"
        />

        <g className={rank === 4 ? 'x-gift-lid' : undefined}>
          <polygon points={LID_LEFT} fill={p.left[1]} />
          <polygon points={LID_RIGHT} fill={p.right[1]} />
          <polygon points={LID_TOP} fill={`url(#${id}-top)`} />
          <polygon points={RIB_LID_LEFT} fill={p.ribbon[1]} />
          <polygon points={RIB_LID_RIGHT} fill={p.ribbon[2]} />
          <polygon points={RIB_TOP_A} fill={`url(#${id}-rib)`} />
          <polygon points={RIB_TOP_B} fill={`url(#${id}-rib)`} />
          <polyline
            points="22,48 60,29 98,48"
            fill="none"
            stroke="white"
            strokeOpacity="0.45"
            strokeWidth="0.8"
          />
          <Bow id={id} p={p} rank={rank} />
        </g>

        {rank === 4 && (
          <g clipPath={`url(#${id}-clip)`}>
            <rect
              className="x-gift-shine"
              x="-10"
              y="20"
              width="26"
              height="100"
              fill={`url(#${id}-shine)`}
              transform="skewX(-20)"
            />
          </g>
        )}
      </g>

      {rank >= 3 &&
        SPARKS.slice(0, rank === 4 ? 6 : 3).map(([x, y, r, d], i) => (
          <Spark
            key={i}
            x={x}
            y={y}
            r={r}
            delay={d}
            fill={rank === 4 ? 'oklch(0.97 0.08 95)' : p.accent}
          />
        ))}
    </>
  )
}

/** «Загадочный» подарок под указателем: стеклянный контур и «?» — без цвета редкости. */
function MysteryShape() {
  const stroke = 'var(--x-on-night-2)'
  const face = 'color-mix(in oklch, var(--x-on-night) 8%, transparent)'
  const dash = { strokeDasharray: '3 3' }
  return (
    <>
      <ellipse
        className="x-gift-shadow"
        cx="60"
        cy="110"
        rx="34"
        ry="6.5"
        fill="black"
        opacity="0.3"
      />
      <g
        className="x-gift-body"
        fill={face}
        stroke={stroke}
        strokeWidth="1.2"
        strokeLinejoin="round"
      >
        <polygon points={BODY_LEFT} style={dash} />
        <polygon points={BODY_RIGHT} style={dash} />
        <polygon points={LID_LEFT} style={dash} />
        <polygon points={LID_RIGHT} style={dash} />
        <polygon points={LID_TOP} style={dash} />
        <text
          className="x-gift-halo"
          x="60"
          y="56"
          textAnchor="middle"
          fontSize="26"
          fontWeight="700"
          fill="var(--x-on-night)"
          stroke="none"
          style={{ fontFamily: 'var(--x-font-display, inherit)' }}
        >
          ?
        </text>
      </g>
    </>
  )
}

export function GiftBox({
  tier,
  animated = true,
  delay = 0,
  className,
}: {
  /** null — нейтральный «загадочный» подарок. */
  tier: RouletteTier | null
  animated?: boolean
  /** Сдвиг фазы анимации, с — чтобы соседние карточки не качались в унисон. */
  delay?: number
  className?: string
}): ReactNode {
  const id = `gift${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`
  return (
    <svg
      viewBox="0 0 120 120"
      aria-hidden="true"
      focusable="false"
      data-gift={tier ?? 'mystery'}
      className={`x-gift ${animated ? 'x-gift-animated' : ''} ${className ?? ''}`}
      style={{ '--gift-delay': `${-delay}s` } as CSSProperties}
    >
      {tier ? <GiftShape id={id} tier={tier} /> : <MysteryShape />}
    </svg>
  )
}
