import type { CSSProperties } from 'react'
import { Snowflake } from 'lucide-react'

/**
 * Лёгкий новогодний декор окна рулетки: гирлянда по верхнему краю и две бледные
 * снежинки по углам. Всё декоративное: aria-hidden, без кликов. Цвета — спектр
 * дизайн-системы (сырьё для свечения), фиолетовый не берём — он сливается с плазмой.
 */

/** Провод: шесть провисов по 100 единиц, крепления у верхнего края (y = 4). */
const SWAGS = 6
const WIRE_PATH = Array.from(
  { length: SWAGS },
  (_, i) => `${i === 0 ? 'M0,4 ' : ''}Q${i * 100 + 50},30 ${(i + 1) * 100},4`,
).join(' ')

/** Точки на провисе при t = 0,3 и 0,7: x = 30 и 70 от начала провиса, y ≈ 15. */
const BULB_Y_PX = 15
const BULB_COLORS = ['--x-amber', '--x-magenta', '--x-lime', '--x-cyan', '--x-coral'] as const

export const GARLAND_BULBS = Array.from({ length: SWAGS * 2 }, (_, i) => {
  const swag = Math.floor(i / 2)
  const x = swag * 100 + (i % 2 === 0 ? 30 : 70)
  return {
    leftPct: (x / (SWAGS * 100)) * 100,
    color: `var(${BULB_COLORS[i % BULB_COLORS.length]})`,
    // Мерцают вразнобой: задержка по кругу, не все разом.
    delayS: ((i * 7) % 12) * 0.2,
  }
})

/** Гирлянда — поверх содержимого (лампочки свисают на шапку), между краями скругления. */
export function RouletteGarland() {
  return (
    <div
      aria-hidden="true"
      data-testid="roulette-garland"
      className="pointer-events-none absolute inset-x-8 top-0 h-10 sm:inset-x-12"
    >
      <svg
        className="absolute inset-0 h-full w-full overflow-visible"
        viewBox={`0 0 ${SWAGS * 100} 40`}
        preserveAspectRatio="none"
      >
        <path
          d={WIRE_PATH}
          fill="none"
          stroke="color-mix(in oklch, var(--x-on-night) 40%, transparent)"
          strokeWidth={1.5}
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      {GARLAND_BULBS.map((b, i) => (
        <span
          key={i}
          className="roulette-bulb absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[var(--bulb)] shadow-[0_0_8px_2px_var(--bulb)]"
          style={
            {
              left: `${b.leftPct}%`,
              top: BULB_Y_PX,
              '--bulb': b.color,
              animationDelay: `${b.delayS}s`,
            } as CSSProperties
          }
        />
      ))}
    </div>
  )
}

/** Снежинки — под содержимым, обрезаны скруглением окна. */
export function RouletteSnow() {
  return (
    <div
      aria-hidden="true"
      data-testid="roulette-snow"
      className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit] text-[var(--x-on-night)]"
    >
      <Snowflake
        className="absolute -bottom-8 -left-8 size-32 rotate-12 opacity-[0.12]"
        strokeWidth={1}
      />
      <Snowflake
        className="absolute -right-4 bottom-16 size-16 -rotate-12 opacity-[0.16]"
        strokeWidth={1.25}
      />
      <Snowflake className="absolute left-[14%] bottom-6 size-5 opacity-25" strokeWidth={1.5} />
    </div>
  )
}
