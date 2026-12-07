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

  // «Нитрат серебра» (черновик) → «Какой осадок даёт нитрат серебра», «Медь и нитрат серебра»
  'agno3-nacl': s(
    {
      start: { form: 'solution', label: 'AgNO₃' },
      add: { form: 'solution', label: 'NaCl' },
      steps: [
        { trigger: 'mix', show: [{ kind: 'precipitate', color: 'white', texture: 'curdy' }] },
      ],
    },
    'С хлоридом натрия выпадает белый творожистый осадок хлорида серебра.',
  ),
  'agno3-k3po4': s(
    {
      start: { form: 'solution', label: 'AgNO₃' },
      add: { form: 'solution', label: 'K₃PO₄' },
      steps: [
        { trigger: 'mix', show: [{ kind: 'precipitate', color: 'yellow', texture: 'plain' }] },
      ],
    },
    'С фосфатом калия выпадает жёлтый осадок фосфата серебра.',
  ),
  'cu-agno3': s(
    {
      start: { form: 'solution', label: 'AgNO₃' },
      add: { form: 'metal', color: 'copper', label: 'Cu' },
      steps: [
        {
          trigger: 'mix',
          show: [
            { kind: 'deposit', color: 'silver' },
            { kind: 'solution_color', to: 'pale_blue' },
          ],
        },
      ],
    },
    'Медь обрастает серебристыми кристаллами, раствор голубеет.',
  ),

  // «Сульфат меди» (черновик) → «С чем реагирует сульфат меди»
  'cuso4-naoh': s(
    {
      start: { form: 'solution', color: 'blue', label: 'CuSO₄' },
      add: { form: 'solution', label: 'NaOH' },
      steps: [
        { trigger: 'mix', show: [{ kind: 'precipitate', color: 'blue', texture: 'gelatinous' }] },
      ],
    },
    'Со щёлочью выпадает голубой студенистый осадок гидроксида меди (II).',
  ),
  'fe-cuso4': s(
    {
      start: { form: 'solution', color: 'blue', label: 'CuSO₄' },
      add: { form: 'metal', label: 'Fe' },
      steps: [
        {
          trigger: 'mix',
          show: [
            { kind: 'deposit', color: 'copper' },
            { kind: 'solution_color', to: 'pale_green' },
          ],
        },
      ],
    },
    'Железо покрывается красноватым налётом меди, раствор зеленеет.',
  ),

  // «Как распознать серную кислоту» (черновик) → «Как отличить серную кислоту от соляной»
  'h2so4-bacl2-test': s(
    {
      start: { form: 'solution', label: 'H₂SO₄' },
      add: { form: 'solution', label: 'BaCl₂' },
      steps: [
        { trigger: 'mix', show: [{ kind: 'precipitate', color: 'white', texture: 'plain' }] },
      ],
    },
    'Серная кислота: выпадает белый осадок сульфата бария.',
  ),
  'hcl-bacl2': s(
    {
      start: { form: 'solution', label: 'HCl' },
      add: { form: 'solution', label: 'BaCl₂' },
      steps: [{ trigger: 'mix', show: [{ kind: 'none' }] }],
    },
    'Соляная кислота: с хлоридом бария изменений нет.',
  ),
  'hcl-agno3': s(
    {
      start: { form: 'solution', label: 'HCl' },
      add: { form: 'solution', label: 'AgNO₃' },
      steps: [
        { trigger: 'mix', show: [{ kind: 'precipitate', color: 'white', texture: 'curdy' }] },
      ],
    },
    'Соляная кислота: с нитратом серебра выпадает белый творожистый осадок.',
  ),

  // «Карбонат аммония» (черновик) → «С чем реагирует карбонат аммония»
  'nh4-carbonate-hcl': s(
    {
      start: { form: 'solution', label: '(NH₄)₂CO₃' },
      add: { form: 'solution', label: 'HCl' },
      steps: [{ trigger: 'mix', show: [{ kind: 'gas', odor: 'none', probe: 'limewater_turbid' }] }],
    },
    'С кислотой выделяется углекислый газ — известковая вода мутнеет.',
  ),
  'nh4-carbonate-naoh-heat': s(
    {
      start: { form: 'solution', label: '(NH₄)₂CO₃' },
      add: { form: 'solution', label: 'NaOH' },
      steps: [
        { trigger: 'mix', show: [{ kind: 'none' }] },
        { trigger: 'heat', show: [{ kind: 'gas', odor: 'pungent', probe: 'litmus_blue' }] },
      ],
    },
    'При нагревании со щёлочью выделяется аммиак: влажная лакмусовая бумажка синеет.',
  ),
} satisfies Record<string, CatalogScene>

export type ReactionSceneId = keyof typeof REACTION_SCENES
