'use client'

/**
 * Анимированная пробирка: что рисовать, решает чистая функция tubeView по сцене и
 * кадру. Здесь — только SVG и таймеры; при prefers-reduced-motion сразу итог.
 *
 * Источник: ximi-learn, `src/components/content/exercises/TestTube.tsx`, PR #41
 * (SHA 2b9f76d). Отличия от источника:
 * - нет режима `masked`;
 * - `aria-label` — ручная подпись сцены (`caption`), а не автоописание;
 * - `data-phase`/`data-step` на SVG — для тестов и проверки в браузере;
 * - пламя спиртовки под пробиркой на шаге «при нагревании», viewBox выше на 26;
 * - классы анимаций — из CSS-модуля.
 */

import { useEffect, useId, useState, useSyncExternalStore } from 'react'
import { finalState, type ReactionScene } from '@/lib/reactionScene/scene'
import { PALE_LIQUID, lastFrame, tubeView, type TubeFrame } from '@/lib/reactionScene/tubeView'
import { TubeProbe } from './TubeProbe'
import s from './reactionScene.module.css'

interface Props {
  scene: ReactionScene
  run: boolean
  /** Смена ключа проигрывает сцену заново. */
  replayKey?: string | number
  /** Ручная подпись итога — для скринридера. */
  caption: string
  className?: string
}

/** Детерминированный «шум» для частиц: одинаков на сервере и в браузере. */
const noise = (i: number, k: number) => {
  const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453
  return x - Math.floor(x)
}

const PARTICLES = Array.from({ length: 34 }, (_, i) => ({
  x: 42 + noise(i, 1) * 36,
  y: 100 + noise(i, 2) * 60,
  endY: 174 + noise(i, 8) * 24,
  r: 1.8 + noise(i, 3) * 2,
  delay: noise(i, 4) * 0.9,
}))
const BUBBLE_COUNT = { slow: 4, normal: 9, vigorous: 14 } as const
const BUBBLES = Array.from({ length: BUBBLE_COUNT.vigorous }, (_, i) => ({
  x: 46 + noise(i, 5) * 28,
  r: 1.6 + noise(i, 6) * 2.2,
  delay: noise(i, 7) * 1.6,
}))
const CRYSTALS = PARTICLES.map((p, i) => ({ ...p, r: 1 + noise(i, 3) * 0.6 }))
const CURDS = Array.from({ length: 22 }, (_, i) => {
  const cx = 42 + noise(i, 11) * 36
  const cy = 100 + noise(i, 12) * 60
  const r = 2.5 + noise(i, 13) * 1.5
  const n = 5 + Math.floor(noise(i, 14) * 2)
  const pts = Array.from({ length: n }, (_, k) => {
    const a = (Math.PI * 2 * k) / n + noise(i * 7 + k, 15) * 0.6
    const rr = r * (0.7 + noise(i * 7 + k, 16) * 0.6)
    return `${(cx + Math.cos(a) * rr).toFixed(2)} ${(cy + Math.sin(a) * rr).toFixed(2)}`
  })
  return {
    y: cy,
    d: `M${pts.join(' L')} Z`,
    endY: 174 + noise(i, 17) * 24,
    delay: noise(i, 18) * 0.9,
  }
})
const CLOTS = Array.from({ length: 18 }, (_, i) => ({
  x: 42 + noise(i, 21) * 36,
  y: 100 + noise(i, 22) * 60,
  endY: 170 + noise(i, 23) * 22,
  r: 3.5 + noise(i, 24) * 2,
  delay: noise(i, 25) * 0.9,
}))

const POUR_MS = 60
const FIRST_STEP_MS = 900
const STEP_GAP_MS = 2600
const ACT_LEAD_MS = 800

const IDLE: TubeFrame = { phase: 'idle', step: 0, acting: false }

const REDUCED_QUERY = '(prefers-reduced-motion: reduce)'
function subscribeReduced(onChange: () => void) {
  if (typeof window.matchMedia !== 'function') return () => {}
  const mq = window.matchMedia(REDUCED_QUERY)
  mq.addEventListener?.('change', onChange)
  return () => mq.removeEventListener?.('change', onChange)
}
const reducedNow = () =>
  typeof window.matchMedia === 'function' && window.matchMedia(REDUCED_QUERY).matches
/** На сервере анимация «включена»: сервер рисует исходную пробирку, как и без JS. */
const reducedOnServer = () => false

/** Пользователь просит без анимации (prefers-reduced-motion); на сервере — нет. */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribeReduced, reducedNow, reducedOnServer)
}

const settleStyle = { transformBox: 'fill-box', transformOrigin: '50% 100%' } as const

export function TestTube({ scene, run, replayKey = 0, caption, className }: Props) {
  const clipId = useId()
  const reduced = useReducedMotion()
  // Кадр помнит, к какому проигрыванию относится: после «Повторить» старый кадр
  // не показывается, пока новый таймер не сработал, — без setState в эффекте.
  const [played, setPlayed] = useState<{ key: string | number | null; frame: TubeFrame }>({
    key: null,
    frame: IDLE,
  })
  const steps = scene.steps.length

  // Сцена в эффекте не читается — только число шагов: новая идентичность того же
  // объекта не перезапускает анимацию.
  useEffect(() => {
    if (!run || reduced) return
    const show = (frame: TubeFrame) => setPlayed({ key: replayKey, frame })
    const timers = [
      setTimeout(() => show({ phase: 'pour', step: 0, acting: false }), POUR_MS),
      setTimeout(() => show({ phase: 'react', step: 0, acting: false }), FIRST_STEP_MS),
    ]
    for (let k = 1; k < steps; k++) {
      const at = FIRST_STEP_MS + k * STEP_GAP_MS
      timers.push(
        setTimeout(() => show({ phase: 'react', step: k, acting: true }), at - ACT_LEAD_MS),
      )
      timers.push(setTimeout(() => show({ phase: 'react', step: k, acting: false }), at))
    }
    return () => timers.forEach(clearTimeout)
  }, [run, reduced, replayKey, steps])

  const frame: TubeFrame = !run
    ? IDLE
    : reduced
      ? lastFrame(scene)
      : played.key === replayKey
        ? played.frame
        : IDLE
  const view = tubeView(scene, frame)
  const poured = frame.phase !== 'idle'
  const { solid, metal, precipitate: precip, gas } = view
  const bubbles = BUBBLES.slice(0, BUBBLE_COUNT[gas?.rate ?? 'normal'])
  const bubbleClass =
    gas?.rate === 'vigorous'
      ? `${s.bubble} ${s.bubbleFast}`
      : gas?.rate === 'slow'
        ? `${s.bubble} ${s.bubbleSlow}`
        : s.bubble
  const liquidShift = { transform: `translateY(${view.liquid.top - 88}px)` }
  const bubbleY = gas?.fromMetal ? 180 : 192
  // Размер зависит от сцены, а не от фазы, чтобы фигура не прыгала при реакции.
  const wide = !!finalState(scene).gas?.probe
  const hasHeat = scene.steps.some((st) => st.trigger === 'heat')
  const height = hasHeat ? 262 : 230
  const captionY = hasHeat ? 240 : 214
  const clampY = (y: number) => Math.max(y, view.liquid.top + 6)
  const fallStyle = (dy: number, delay: number, dur: string) => ({
    ['--dy' as string]: `${dy}px`,
    ['--fall-dur' as string]: dur,
    animationDelay: `${delay}s`,
  })

  return (
    <svg
      viewBox={`0 0 ${wide ? 170 : 120} ${height}`}
      className={className}
      role="img"
      aria-label={caption}
      data-phase={frame.phase}
      data-step={frame.step}
    >
      <defs>
        <clipPath id={clipId}>
          <path d="M37 14 V178 A23 23 0 0 0 83 178 V14 Z" />
        </clipPath>
      </defs>

      {/* Струя: раствор приливают сверху */}
      {view.stream && (
        <rect
          x="57"
          y="0"
          width="6"
          height="150"
          rx="3"
          fill={view.stream.color ?? PALE_LIQUID}
          opacity={view.stream.visible ? 0.85 : 0}
          style={{ transition: 'opacity 200ms' }}
        />
      )}

      <g clipPath={`url(#${clipId})`}>
        <rect x="30" y="0" width="60" height="230" fill="#ffffff" opacity="0.6" />

        {/* Жидкость */}
        <rect
          x="30"
          y="88"
          width="60"
          height="142"
          fill={view.liquid.color}
          opacity={view.liquid.visible ? 0.75 : 0}
          style={{
            ...liquidShift,
            transition: `transform 700ms ease-out, opacity 400ms${view.liquid.fade ? ', fill 1800ms ease-in' : ''}`,
          }}
        />

        {/* Окраска бесцветного раствора */}
        <rect
          x="30"
          y="88"
          width="60"
          height="142"
          fill={view.tint ?? 'transparent'}
          opacity={view.tint ? 0.55 : 0}
          style={{ ...liquidShift, transition: 'transform 700ms ease-out, opacity 1200ms ease-in' }}
        />

        {/* Муть осадка */}
        <rect
          x="30"
          y="88"
          width="60"
          height="142"
          fill={precip?.color ?? 'transparent'}
          opacity={precip && !precip.dissolving ? 0.5 : 0}
          style={{
            ...liquidShift,
            transition: 'transform 700ms ease-out, opacity 1600ms ease-in, fill 3s ease-in',
          }}
        />

        {/* Твёрдое вещество на дне (или падающее сверху) */}
        {solid && (
          <g
            className={solid.falls ? `${s.drop} ${poured ? s.dropIn : ''}` : undefined}
            style={settleStyle}
          >
            <ellipse
              cx="60"
              cy="193"
              rx="18"
              ry="8"
              fill={solid.color}
              stroke="#b9b2c9"
              strokeWidth="0.6"
              className={solid.dissolves ? s.dissolve : undefined}
              style={settleStyle}
            />
          </g>
        )}

        {/* Кусочек металла */}
        {metal && (
          <g className={metal.falls ? `${s.drop} ${poured ? s.dropIn : ''}` : undefined}>
            <rect
              x="50"
              y="178"
              width="20"
              height="16"
              rx="4"
              fill={metal.color}
              stroke="#6b6f74"
              strokeWidth="0.6"
            />
            <rect
              x="50"
              y="178"
              width="20"
              height="16"
              rx="4"
              fill={metal.deposit ?? 'transparent'}
              opacity={metal.deposit ? 0.9 : 0}
              style={{ transition: 'opacity 1600ms ease-in 300ms' }}
            />
          </g>
        )}

        {/* Осадок оседает и собирается слоем на дне; вид зависит от текстуры */}
        <g
          className={precip?.dissolving ? `${s.dissolve} ${s.recolor}` : s.recolor}
          style={settleStyle}
        >
          {precip && precip.texture === 'plain' && (
            <>
              <rect
                x="30"
                y="172"
                width="60"
                height="40"
                fill={precip.color}
                className={s.settle}
                style={settleStyle}
              />
              {PARTICLES.map((p, i) => {
                const startY = clampY(p.y)
                return (
                  <circle
                    key={i}
                    cx={p.x}
                    cy={startY}
                    r={p.r}
                    fill={precip.color}
                    stroke="#0000003d"
                    strokeWidth="0.6"
                    className={s.fall}
                    style={{
                      ['--dy' as string]: `${p.endY - startY}px`,
                      animationDelay: `${p.delay}s`,
                    }}
                  />
                )
              })}
            </>
          )}
          {precip && precip.texture === 'crystalline' && (
            <>
              <rect
                x="30"
                y="178"
                width="60"
                height="34"
                fill={precip.color}
                className={s.settle}
                style={settleStyle}
              />
              {CRYSTALS.map((p, i) => {
                const startY = clampY(p.y)
                return (
                  <circle
                    key={i}
                    cx={p.x}
                    cy={startY}
                    r={p.r}
                    fill={precip.color}
                    stroke="#0000003d"
                    strokeWidth="0.5"
                    className={s.fall}
                    style={fallStyle(p.endY - startY, p.delay, '1.2s')}
                  />
                )
              })}
            </>
          )}
          {precip && precip.texture === 'curdy' && (
            <>
              <rect
                x="30"
                y="172"
                width="60"
                height="40"
                fill={precip.color}
                className={s.settle}
                style={settleStyle}
              />
              {CURDS.map((p, i) => {
                const startY = clampY(p.y)
                return (
                  <path
                    key={i}
                    d={p.d}
                    fill={precip.color}
                    stroke="#0000003d"
                    strokeWidth="0.6"
                    className={s.fall}
                    style={{
                      ...fallStyle(p.endY - startY, p.delay, '2.2s'),
                      translate: `0 ${startY - p.y}px`,
                    }}
                  />
                )
              })}
            </>
          )}
          {precip && precip.texture === 'gelatinous' && (
            <>
              <rect
                x="30"
                y="160"
                width="60"
                height="52"
                fill={precip.color}
                fillOpacity="0.6"
                className={s.settle}
                style={settleStyle}
              />
              {CLOTS.map((p, i) => {
                const startY = clampY(p.y)
                return (
                  <circle
                    key={i}
                    cx={p.x}
                    cy={startY}
                    r={p.r}
                    fill={precip.color}
                    fillOpacity="0.6"
                    stroke="#0000003d"
                    strokeWidth="0.6"
                    className={s.fall}
                    style={fallStyle(p.endY - startY, p.delay, '2.6s')}
                  />
                )
              })}
            </>
          )}
        </g>

        {/* Пузырьки газа; число и скорость — по скорости выделения */}
        {gas && (
          <g>
            {bubbles.map((b, i) => (
              <circle
                key={i}
                cx={b.x}
                cy={bubbleY}
                r={b.r}
                fill="#ffffff"
                fillOpacity="0.85"
                stroke="#5f7596"
                strokeWidth="0.9"
                className={bubbleClass}
                style={{
                  ['--rise' as string]: `${bubbleY - view.liquid.top}px`,
                  animationDelay: `${b.delay}s`,
                }}
              />
            ))}
          </g>
        )}
      </g>

      {/* Резкий запах — волны над пробиркой */}
      {gas?.pungent && (
        <g stroke="#836efe" strokeWidth="1.6" fill="none" strokeLinecap="round">
          {[46, 60, 74].map((x, i) => (
            <path
              key={x}
              d={`M${x} 10 q4 -6 0 -12 q-4 -6 0 -12`}
              className={s.smell}
              style={{ animationDelay: `${i * 0.4}s` }}
            />
          ))}
        </g>
      )}

      {/* Пробирка стала тёплой — свечение по контуру стекла */}
      {view.warm && (
        <path
          d="M37 60 V178 A23 23 0 0 0 83 178 V60"
          fill="none"
          stroke="#ff8a3d"
          strokeWidth="7"
          strokeLinecap="round"
          className={s.warm}
        />
      )}

      {/* Пламя спиртовки под донышком: шаг «при нагревании» */}
      {view.heating && (
        <g className={s.flame} data-flame>
          <path
            d="M60 228 q-11 -10 0 -24 q11 14 0 24 Z"
            fill="#ffb02e"
            stroke="#e5731a"
            strokeWidth="0.8"
          />
          <path d="M60 225 q-4.5 -5 0 -12 q4.5 7 0 12 Z" fill="#fff3b0" />
        </g>
      )}

      {/* Стекло поверх содержимого */}
      <path d="M37 14 V178 A23 23 0 0 0 83 178 V14" fill="none" stroke="#b9b2c9" strokeWidth="2" />
      <path d="M32 14 H88" stroke="#b9b2c9" strokeWidth="3" strokeLinecap="round" />
      <path d="M44 24 V170" stroke="#ffffff" strokeWidth="3" strokeLinecap="round" opacity="0.7" />

      {/* Подпись действия перед шагом */}
      {view.caption && (
        <text
          x="60"
          y={captionY}
          textAnchor="middle"
          fontSize="12"
          fontWeight="600"
          fill="currentColor"
          opacity="0.8"
        >
          <tspan x="60">{view.caption.split(' ')[0]}</tspan>
          <tspan x="60" dy="13">
            {view.caption.split(' ').slice(1).join(' ')}
          </tspan>
        </text>
      )}

      {view.probe && <TubeProbe probe={view.probe} />}
    </svg>
  )
}
