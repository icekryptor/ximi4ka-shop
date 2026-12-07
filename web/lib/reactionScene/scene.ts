/**
 * Сцена реакции: декларативное описание того, что видно в пробирке.
 *
 * Источник: ximi-learn, `src/lib/chem/scene.ts`, PR #41 (SHA 2b9f76d).
 * Отличия от источника:
 * - шаг `trigger: 'heat'` («при нагревании») — для пробы на ион аммония;
 * - нет `LabSubstance`, `sceneSubstance`, `sceneFromEffect`, `trustedScene`, `answerEffect`
 *   (нужны только старым данным уроков) и `describeScene`: в статьях подпись сцены пишется
 *   руками по тексту статьи (каталог `catalog.ts`), автоподпись добавляла бы детали, которых
 *   в статье нет;
 * - цвета осадков — константы здесь, без `effectDisplay`.
 */

export type SceneColorToken =
  | 'colorless'
  | 'white'
  | 'pale_yellow'
  | 'yellow'
  | 'blue'
  | 'pale_blue'
  | 'brown'
  | 'gray_green'
  | 'pale_green'
  | 'copper'
  | 'silver'
export type SceneColor = SceneColorToken | `#${string}`
export type PrecipitateTexture = 'plain' | 'crystalline' | 'curdy' | 'gelatinous'
export type GasProbe = 'limewater_turbid' | 'splint_pop' | 'litmus_blue'
export type GasRate = 'slow' | 'vigorous'
/** mix — смешали; excess — добавили до избытка; stand — постояло на воздухе; heat — нагрели. */
export type StepTrigger = 'mix' | 'excess' | 'stand' | 'heat'

export type Observation =
  | { kind: 'precipitate'; color: SceneColorToken; texture: PrecipitateTexture }
  | { kind: 'precipitate_dissolves' }
  | { kind: 'precipitate_color'; to: SceneColorToken }
  | { kind: 'gas'; odor: 'none' | 'pungent'; probe?: GasProbe; rate?: GasRate }
  | { kind: 'solid_dissolves' }
  | { kind: 'solution_color'; to: SceneColor }
  | { kind: 'deposit'; color: SceneColorToken }
  | { kind: 'heat_release' }
  | { kind: 'none' }

export interface SceneSubstance {
  form: 'solution' | 'solid' | 'metal'
  color?: SceneColor
  label: string
}
export interface SceneStep {
  trigger: StepTrigger
  show: Observation[]
}
export interface ReactionScene {
  v: 1
  start: SceneSubstance
  add: SceneSubstance
  steps: SceneStep[]
}

/** Что в пробирке после шагов. */
export interface SceneFinal {
  solidGone: boolean
  solutionColor: SceneColor | null
  precipitate: { color: SceneColorToken; texture: PrecipitateTexture } | null
  deposit: SceneColorToken | null
  gas: { odor: 'none' | 'pungent'; probe?: GasProbe; rate?: GasRate } | null
  heat: boolean
}

export const SCENE_COLOR_HEX: Record<SceneColorToken, string> = {
  colorless: '#dbe7f3',
  white: '#f4f4f0',
  pale_yellow: '#f6e9a0',
  yellow: '#f2d23c',
  blue: '#5fb4e8',
  pale_blue: '#9FD4F4',
  brown: '#9a4a1f',
  gray_green: '#6e7d5a',
  pale_green: '#A8C97D',
  copper: '#c1582f',
  silver: '#d9dde2',
}

/** Оттенок жидкости: голубой раствор светлее голубого осадка. */
export const SOLUTION_HEX: Partial<Record<SceneColorToken, string>> = {
  blue: '#9FD4F4',
  yellow: '#F0C77A',
  pale_green: '#A8C97D',
  colorless: '#dbe7f3',
}

export function resolveColor(c: SceneColor): string {
  return c.startsWith('#') ? c : SCENE_COLOR_HEX[c as SceneColorToken]
}

export function resolveLiquid(c: SceneColor): string {
  return c.startsWith('#')
    ? c
    : (SOLUTION_HEX[c as SceneColorToken] ?? SCENE_COLOR_HEX[c as SceneColorToken])
}

/**
 * Что в пробирке после шагов 0..lastStep. Осадок — первый из встреченных;
 * растворение его убирает, перекрашивание меняет цвет.
 */
export function stateAt(scene: ReactionScene, lastStep: number): SceneFinal {
  const f: SceneFinal = {
    solidGone: false,
    solutionColor: null,
    precipitate: null,
    deposit: null,
    gas: null,
    heat: false,
  }
  let seenPrecipitate = false
  for (const step of scene.steps.slice(0, Math.max(0, lastStep + 1))) {
    for (const o of step.show) {
      switch (o.kind) {
        case 'precipitate':
          if (!seenPrecipitate) f.precipitate = { color: o.color, texture: o.texture }
          seenPrecipitate = true
          break
        case 'precipitate_dissolves':
          f.precipitate = null
          break
        case 'precipitate_color':
          if (f.precipitate) f.precipitate = { ...f.precipitate, color: o.to }
          break
        case 'gas':
          f.gas = {
            odor: o.odor,
            ...(o.probe ? { probe: o.probe } : {}),
            ...(o.rate ? { rate: o.rate } : {}),
          }
          break
        case 'heat_release':
          f.heat = true
          break
        case 'solid_dissolves':
          f.solidGone = true
          break
        case 'solution_color':
          f.solutionColor = o.to
          break
        case 'deposit':
          f.deposit = o.color
          break
      }
    }
  }
  return f
}

export function finalState(scene: ReactionScene): SceneFinal {
  return stateAt(scene, scene.steps.length - 1)
}

const FORMS = ['solution', 'solid', 'metal']
const KINDS = [
  'precipitate',
  'precipitate_dissolves',
  'precipitate_color',
  'gas',
  'solid_dissolves',
  'solution_color',
  'deposit',
  'heat_release',
  'none',
]
const LATER_TRIGGERS = ['excess', 'stand', 'heat']
const TEXTURES = ['plain', 'crystalline', 'curdy', 'gelatinous']
const PROBES = ['limewater_turbid', 'splint_pop', 'litmus_blue']
const RATES = ['slow', 'vigorous']
const MAX_STEPS = 3
const HEX_RE = /^#[0-9a-fA-F]{3,8}$/

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null
const isToken = (x: unknown): x is SceneColorToken =>
  typeof x === 'string' && Object.hasOwn(SCENE_COLOR_HEX, x)
const isColor = (x: unknown): x is SceneColor =>
  isToken(x) || (typeof x === 'string' && HEX_RE.test(x))
const isSubstance = (x: unknown) =>
  isObj(x) &&
  FORMS.includes(x.form as string) &&
  typeof x.label === 'string' &&
  (x.color === undefined || isColor(x.color))

function isObservation(o: unknown): boolean {
  if (!isObj(o) || !KINDS.includes(o.kind as string)) return false
  switch (o.kind) {
    case 'precipitate':
      return isToken(o.color) && TEXTURES.includes(o.texture as string)
    case 'precipitate_color':
      return isToken(o.to)
    case 'gas':
      return (
        (o.odor === 'none' || o.odor === 'pungent') &&
        (o.probe === undefined || PROBES.includes(o.probe as string)) &&
        (o.rate === undefined || RATES.includes(o.rate as string))
      )
    case 'solution_color':
      return isColor(o.to)
    case 'deposit':
      return isToken(o.color)
    default:
      return true
  }
}

/** Проверка сцены: первый шаг — смешивание, дальше избыток, воздух или нагрев. */
export function isScene(x: unknown): x is ReactionScene {
  if (
    !isObj(x) ||
    x.v !== 1 ||
    !isSubstance(x.start) ||
    !isSubstance(x.add) ||
    !Array.isArray(x.steps)
  )
    return false
  if (x.steps.length === 0 || x.steps.length > MAX_STEPS) return false
  return x.steps.every(
    (s, i) =>
      isObj(s) &&
      (i === 0 ? s.trigger === 'mix' : LATER_TRIGGERS.includes(s.trigger as string)) &&
      Array.isArray(s.show) &&
      s.show.every(isObservation),
  )
}
