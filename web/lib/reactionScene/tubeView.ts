/**
 * Чистая раскладка пробирки: по сцене и кадру анимации решает, что рисует TestTube.
 *
 * Источник: ximi-learn, `src/components/content/exercises/tubeView.ts`, PR #41 (SHA 2b9f76d).
 * Отличия от источника:
 * - нет режима `masked` (он нужен только заданиям уроков);
 * - нет `label`: подпись для `aria-label` даёт карточка (ручная подпись из каталога);
 * - шаг `heat`: пламя под пробиркой (`heating`) и подпись «При нагревании» перед шагом.
 */

import {
  resolveColor,
  resolveLiquid,
  stateAt,
  type GasProbe,
  type GasRate,
  type PrecipitateTexture,
  type ReactionScene,
  type SceneSubstance,
} from './scene'

/**
 * Кадр проигрывания: фаза, номер показываемого шага и «действие перед шагом»
 * (порция из пипетки перед избытком, подпись перед шагом на воздухе или нагревом).
 */
export interface TubeFrame {
  phase: 'idle' | 'pour' | 'react'
  step: number
  acting: boolean
}

export interface TubeView {
  /** fade — менять цвет плавно; только в реакции, иначе повтор не успеет вернуть исходный. */
  liquid: { color: string; top: number; visible: boolean; fade: boolean }
  stream: { color: string; visible: boolean } | null
  solid: { color: string; falls: boolean; dissolves: boolean } | null
  metal: { color: string; falls: boolean; deposit: string | null } | null
  tint: string | null
  precipitate: { color: string; texture: PrecipitateTexture; dissolving: boolean } | null
  gas: { pungent: boolean; fromMetal: boolean; rate?: GasRate } | null
  probe: GasProbe | null
  warm: boolean
  heating: boolean
  caption: string | null
}

export const PALE_LIQUID = '#dbe7f3'
const SOLID_DEFAULT = '#f4f4f0'
const METAL_DEFAULT = '#9aa0a6'
export const STAND_CAPTION = 'Прошло несколько минут'
export const HEAT_CAPTION = 'При нагревании'

const hex = (s: SceneSubstance) => (s.color ? resolveLiquid(s.color) : undefined)
const solidHex = (s: SceneSubstance) => (s.color ? resolveColor(s.color) : undefined)

/** Кадр без анимации (reduced-motion): итог всех шагов. */
export function lastFrame(scene: ReactionScene): TubeFrame {
  return { phase: 'react', step: Math.max(0, scene.steps.length - 1), acting: false }
}

export function tubeView(scene: ReactionScene, frame: TubeFrame): TubeView {
  const { start, add } = scene
  const { phase } = frame
  const poured = phase !== 'idle'
  const reacting = phase === 'react'
  // Кадр за концом сцены — последний шаг.
  const step = Math.min(Math.max(frame.step, 0), scene.steps.length - 1)
  const acting = reacting && frame.acting && step > 0
  const trigger = scene.steps[step]?.trigger
  // Во время действия перед шагом пробирка ещё в состоянии предыдущего шага.
  const shown = acting ? step - 1 : step
  const fin = stateAt(scene, shown)
  const dissolvingNow =
    reacting && !acting && scene.steps[step]?.show.some((o) => o.kind === 'precipitate_dissolves')
  const precipSrc = dissolvingNow ? stateAt(scene, step - 1).precipitate : fin.precipitate

  const addedColor = hex(add)
  const liquidColor =
    (start.form === 'solution' ? hex(start) : undefined) ??
    (add.form === 'solution' ? hex(add) : undefined) ??
    PALE_LIQUID
  const liquidTop = start.form === 'solution' ? (poured && add.form === 'solution' ? 88 : 120) : 118

  const solidSrc = start.form === 'solid' ? start : add.form === 'solid' ? add : null
  const solidIsAdded = solidSrc === add
  const metalSrc = start.form === 'metal' ? start : add.form === 'metal' ? add : null

  const tintHex = reacting && fin.solutionColor ? resolveLiquid(fin.solutionColor) : null
  // Окрашенный раствор меняет цвет целиком (CuSO₄ с железом зеленеет); бесцветный
  // окрашивается полупрозрачной подложкой.
  const liquidSide = start.form === 'solution' ? start : add.form === 'solution' ? add : null
  const sideHex = liquidSide ? hex(liquidSide) : undefined
  const recolor = !!sideHex && sideHex.toLowerCase() !== PALE_LIQUID && !!tintHex
  // Пламя горит со «действия» перед шагом нагревания и дальше.
  const heatFrom = scene.steps.findIndex((s) => s.trigger === 'heat')
  const heating = reacting && heatFrom > 0 && step >= heatFrom

  return {
    liquid: {
      color: recolor ? tintHex! : liquidColor,
      top: liquidTop,
      visible: start.form === 'solution' || poured,
      fade: reacting,
    },
    stream:
      add.form === 'solution'
        ? {
            color: addedColor ?? PALE_LIQUID,
            visible: phase === 'pour' || (acting && trigger === 'excess'),
          }
        : null,
    solid: solidSrc
      ? {
          color: solidHex(solidSrc) ?? SOLID_DEFAULT,
          falls: solidIsAdded,
          dissolves: reacting && fin.solidGone,
        }
      : null,
    metal: metalSrc
      ? {
          color: solidHex(metalSrc) ?? METAL_DEFAULT,
          falls: metalSrc === add,
          deposit: reacting && fin.deposit ? resolveColor(fin.deposit) : null,
        }
      : null,
    tint: recolor ? null : tintHex,
    precipitate:
      reacting && precipSrc
        ? {
            color: resolveColor(precipSrc.color),
            texture: precipSrc.texture,
            dissolving: !!dissolvingNow,
          }
        : null,
    gas:
      reacting && fin.gas
        ? {
            pungent: fin.gas.odor === 'pungent',
            fromMetal: metalSrc !== null,
            ...(fin.gas.rate ? { rate: fin.gas.rate } : {}),
          }
        : null,
    probe: reacting && fin.gas?.probe ? fin.gas.probe : null,
    warm: reacting && fin.heat,
    heating,
    caption:
      acting && trigger === 'stand'
        ? STAND_CAPTION
        : acting && trigger === 'heat'
          ? HEAT_CAPTION
          : null,
  }
}
