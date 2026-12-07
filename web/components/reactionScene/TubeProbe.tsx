/**
 * Проба на газ у горлышка и справа от пробирки (до x 166 в её viewBox).
 * Источник: ximi-learn, `TubeProbe.tsx`, PR #41 (SHA 2b9f76d). Отличие: классы из CSS-модуля.
 */
import type { GasProbe } from '@/lib/reactionScene/scene'
import s from './reactionScene.module.css'

export function TubeProbe({ probe }: { probe: GasProbe }) {
  if (probe === 'limewater_turbid') {
    return (
      <g>
        {/* Газоотводная трубка от горлышка в стаканчик с известковой водой */}
        <path
          d="M80 6 H122 V176"
          fill="none"
          stroke="#b9b2c9"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path d="M84 14 V6" stroke="#b9b2c9" strokeWidth="3" strokeLinecap="round" />
        <rect
          x="102"
          y="150"
          width="58"
          height="64"
          rx="6"
          fill="#dbe7f3"
          fillOpacity="0.5"
          stroke="#b9b2c9"
          strokeWidth="2"
        />
        <rect x="104" y="166" width="54" height="46" rx="4" fill="#ffffff" className={s.turbid} />
        {[116, 122, 128].map((x, i) => (
          <circle
            key={x}
            cx={x}
            cy={176}
            r={1.6}
            fill="#ffffff"
            fillOpacity="0.85"
            stroke="#5f7596"
            strokeWidth="0.8"
            className={s.bubble}
            style={{ ['--rise' as string]: '8px', animationDelay: `${i * 0.5}s` }}
          />
        ))}
      </g>
    )
  }
  if (probe === 'splint_pop') {
    return (
      <g>
        <path d="M164 4 L69 23" stroke="#b08a5a" strokeWidth="3" strokeLinecap="round" />
        <g className={s.flash} style={{ transformBox: 'fill-box', transformOrigin: '50% 100%' }}>
          <path
            d="M67 24 q-6 -8 0 -16 q6 8 0 16 Z"
            fill="#ffb02e"
            stroke="#e5731a"
            strokeWidth="0.8"
          />
          <path d="M67 22 q-2.5 -4 0 -8 q2.5 4 0 8 Z" fill="#fff3b0" />
        </g>
      </g>
    )
  }
  return (
    <g>
      {/* Влажная лакмусовая бумажка у горлышка: красная → синяя */}
      <path d="M94 56 V10" stroke="#8d8aa0" strokeWidth="1.4" strokeLinecap="round" />
      <rect
        x="96"
        y="8"
        width="12"
        height="46"
        rx="1.5"
        className={s.paper}
        stroke="#00000026"
        strokeWidth="0.6"
      />
    </g>
  )
}
