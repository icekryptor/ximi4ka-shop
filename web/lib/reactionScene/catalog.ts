/**
 * Сцены реакций для статей блога. Каждая сцена — рисунок утверждения статьи, поэтому
 * и вещества, и итог берутся только из текста той статьи, где сцена стоит (правило
 * «не выдумывать факты», docs/seo/WORKFLOW.md). Если статья говорит обобщённо
 * («соль меди», «восстановитель»), подпись вещества тоже обобщённая. Подпись итога
 * (`caption`) — перефраз фразы статьи; она видна под пробиркой и читается скринридером.
 *
 * Где сцена стоит, задаёт `ARTICLE_DIAGRAMS` в `web/lib/articleDiagrams.ts`.
 */
import type { ReactionScene } from './scene'

export interface CatalogScene {
  scene: ReactionScene
  caption: string
}

/** Малиновая окраска фенолфталеина в щёлочи. */
const CRIMSON = '#d6336c'
/** Лакмус: фиолетовый в нейтральной среде, красный в кислой. */
const LITMUS_VIOLET = '#8e6bbf'
const LITMUS_RED = '#e0524f'
/** Розовый раствор перманганата. */
const PERMANGANATE_PINK = '#d77fc0'

const s = (scene: Omit<ReactionScene, 'v'>, caption: string): CatalogScene => ({
  scene: { v: 1, ...scene },
  caption,
})

export const REACTION_SCENES = {
  // «С чем реагирует азотная кислота» → «Реакции, как у обычной сильной кислоты»
  'hno3-litmus': s(
    {
      start: { form: 'solution', label: 'HNO₃' },
      add: { form: 'solution', color: LITMUS_VIOLET, label: 'лакмус' },
      steps: [{ trigger: 'mix', show: [{ kind: 'solution_color', to: LITMUS_RED }] }],
    },
    'Лакмус в кислоте краснеет.',
  ),
  'hno3-phenolphthalein': s(
    {
      start: { form: 'solution', label: 'HNO₃' },
      add: { form: 'solution', label: 'фенолфталеин' },
      steps: [{ trigger: 'mix', show: [{ kind: 'none' }] }],
    },
    'Фенолфталеин в кислоте остаётся бесцветным.',
  ),
  'hno3-carbonate': s(
    {
      start: { form: 'solution', label: 'HNO₃' },
      add: { form: 'solid', color: 'white', label: 'карбонат' },
      steps: [
        { trigger: 'mix', show: [{ kind: 'solid_dissolves' }, { kind: 'gas', odor: 'none' }] },
      ],
    },
    'С карбонатом выделяется углекислый газ — раствор «шипит».',
  ),

  // «С чем реагирует серная кислота» → «Как увидеть реакции в пробирке»
  'h2so4-zn': s(
    {
      start: { form: 'solution', label: 'H₂SO₄' },
      add: { form: 'metal', label: 'Zn' },
      steps: [{ trigger: 'mix', show: [{ kind: 'gas', odor: 'none' }] }],
    },
    'Гранула цинка покрывается пузырьками водорода.',
  ),
  'h2so4-soda': s(
    {
      start: { form: 'solution', label: 'H₂SO₄' },
      add: { form: 'solid', color: 'white', label: 'сода' },
      steps: [
        { trigger: 'mix', show: [{ kind: 'solid_dissolves' }, { kind: 'gas', odor: 'none' }] },
      ],
    },
    'Шипение — это выделяется углекислый газ.',
  ),
  'h2so4-barium': s(
    {
      start: { form: 'solution', label: 'H₂SO₄' },
      add: { form: 'solution', label: 'соль бария' },
      steps: [
        { trigger: 'mix', show: [{ kind: 'precipitate', color: 'white', texture: 'plain' }] },
      ],
    },
    'Белая муть сульфата бария — признак сульфат-иона.',
  ),

  // «Фенолфталеин» → «Что можно проверить фенолфталеином»
  'alkali-phenolphthalein': s(
    {
      start: { form: 'solution', label: 'щёлочь' },
      add: { form: 'solution', label: 'фенолфталеин' },
      steps: [{ trigger: 'mix', show: [{ kind: 'solution_color', to: CRIMSON }] }],
    },
    'Капля индикатора окрашивает раствор щёлочи в малиновый цвет.',
  ),
  'acid-phenolphthalein': s(
    {
      start: { form: 'solution', label: 'кислота' },
      add: { form: 'solution', label: 'фенолфталеин' },
      steps: [{ trigger: 'mix', show: [{ kind: 'none' }] }],
    },
    'В растворе кислоты индикатор остаётся бесцветным.',
  ),
  'crimson-neutralization': s(
    {
      start: { form: 'solution', color: CRIMSON, label: 'щёлочь + индикатор' },
      add: { form: 'solution', label: 'кислота' },
      steps: [{ trigger: 'mix', show: [{ kind: 'solution_color', to: 'colorless' }] }],
    },
    'Малиновая окраска исчезает, когда щёлочь нейтрализована.',
  ),

  // «Перманганат калия» → «Что можно показать в школьных опытах»
  'permanganate-decolorize': s(
    {
      start: { form: 'solution', color: 'colorless', label: 'восстановитель, кислая среда' },
      add: { form: 'solution', color: PERMANGANATE_PINK, label: 'KMnO₄' },
      steps: [{ trigger: 'mix', show: [{ kind: 'solution_color', to: 'colorless' }] }],
    },
    'Розовый раствор перманганата в кислой среде с восстановителем обесцвечивается.',
  ),

  // «Гидроксид натрия» → «Что делает щёлочь в школьных опытах»
  'naoh-phenolphthalein': s(
    {
      start: { form: 'solution', label: 'NaOH' },
      add: { form: 'solution', label: 'фенолфталеин' },
      steps: [{ trigger: 'mix', show: [{ kind: 'solution_color', to: CRIMSON }] }],
    },
    'Фенолфталеин в растворе щёлочи становится малиновым.',
  ),
  'copper-salt-naoh': s(
    {
      start: { form: 'solution', color: 'blue', label: 'соль меди' },
      add: { form: 'solution', label: 'NaOH' },
      steps: [
        { trigger: 'mix', show: [{ kind: 'precipitate', color: 'blue', texture: 'gelatinous' }] },
      ],
    },
    'С солью меди выпадает голубой осадок.',
  ),
  'iron3-salt-naoh': s(
    {
      start: { form: 'solution', color: 'yellow', label: 'соль железа (III)' },
      add: { form: 'solution', label: 'NaOH' },
      steps: [
        { trigger: 'mix', show: [{ kind: 'precipitate', color: 'brown', texture: 'gelatinous' }] },
      ],
    },
    'С солью железа (III) выпадает бурый осадок.',
  ),
} satisfies Record<string, CatalogScene>

export type ReactionSceneId = keyof typeof REACTION_SCENES
