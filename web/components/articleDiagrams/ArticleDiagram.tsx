import type { ReactElement } from 'react'
import type { ArticleDiagramName } from '@/lib/articleDiagrams'
import { COLORS, Formula } from './DiagramFrame'
import { EquationList, type EquationItem } from './EquationList'
import {
  ActivitySeries,
  CompareColumns,
  HomeExperiments,
  Indicators,
  NitricMetals,
  PermanganateMedia,
} from './chemistryDiagrams'
import {
  AtomParticles,
  ElementCell,
  PeriodicTrends,
  ValenceByFormula,
  ValenceByGroup,
} from './periodicDiagrams'

/* Уравнения — дословно из разделов «Уравнения реакций…» соответствующих статей. */

const SULFURIC_EQUATIONS: EquationItem[] = [
  { label: 'цинк', equation: 'Zn + H₂SO₄ = ZnSO₄ + H₂↑' },
  { label: 'оксид меди', equation: 'CuO + H₂SO₄ = CuSO₄ + H₂O' },
  { label: 'щёлочь', equation: '2NaOH + H₂SO₄ = Na₂SO₄ + 2H₂O' },
  { label: 'сода', equation: 'Na₂CO₃ + H₂SO₄ = Na₂SO₄ + H₂O + CO₂↑' },
  { label: 'хлорид бария', equation: 'BaCl₂ + H₂SO₄ = BaSO₄↓ + 2HCl' },
]

const NITRIC_EQUATIONS: EquationItem[] = [
  { label: 'нейтрализация', equation: 'NaOH + HNO₃ = NaNO₃ + H₂O' },
  { label: 'оксид меди', equation: 'CuO + 2HNO₃ = Cu(NO₃)₂ + H₂O' },
  { label: 'карбонат кальция', equation: 'CaCO₃ + 2HNO₃ = Ca(NO₃)₂ + H₂O + CO₂↑' },
  {
    label: 'медь + конц. кислота',
    equation: 'Cu + 4HNO₃ = Cu(NO₃)₂ + 2NO₂↑ + 2H₂O',
    observe: { text: 'бурый газ NO₂', color: COLORS.rust },
  },
  {
    label: 'медь + разб. кислота',
    equation: '3Cu + 8HNO₃ = 3Cu(NO₃)₂ + 2NO↑ + 4H₂O',
    observe: { text: 'бесцветный NO, на воздухе буреет', color: null },
  },
]

const NAOH_EQUATIONS: EquationItem[] = [
  { label: 'нейтрализация', equation: 'NaOH + HCl = NaCl + H₂O' },
  {
    label: 'осадок меди',
    equation: '2NaOH + CuSO₄ = Cu(OH)₂↓ + Na₂SO₄',
    observe: { text: 'голубой осадок', color: COLORS.lightBlue },
  },
  {
    label: 'осадок железа',
    equation: '3NaOH + FeCl₃ = Fe(OH)₃↓ + 3NaCl',
    observe: { text: 'бурый осадок', color: COLORS.brown },
  },
  { label: 'поглощение CO₂', equation: '2NaOH + CO₂ = Na₂CO₃ + H₂O' },
]

const DIAGRAMS: Record<ArticleDiagramName, () => ReactElement> = {
  'activity-series': ActivitySeries,
  'sulfuric-dilute-vs-concentrated': () => (
    <CompareColumns
      title="Разбавленная и концентрированная серная кислота"
      left={{
        label: 'Разбавленная',
        points: [
          'типичная сильная кислота — свойства объясняет ион водорода H⁺',
          'реагирует с металлами, оксидами, основаниями и солями',
        ],
      }}
      right={{
        label: 'Концентрированная',
        points: [
          'к кислотным свойствам добавляются окислительные и водоотнимающие',
          'реагирует даже с некоторыми металлами, которые не взаимодействуют с разбавленным раствором',
          'обугливает органические вещества',
        ],
      }}
    />
  ),
  'sulfuric-uses-dilute-vs-concentrated': () => (
    <CompareColumns
      title="Разбавленная и концентрированная серная кислота"
      left={{
        label: 'Разбавленная',
        badge: 'единицы %',
        points: [
          'раствор кислоты в воде — такая доля в учебных наборах',
          'ведёт себя как обычная сильная кислота: растворяет активные металлы, нейтрализует щёлочи, разлагает карбонаты',
          'действует намного мягче, но ожог и порчу вещей вызвать может',
        ],
      }}
      right={{
        label: 'Концентрированная',
        badge: '96–98%',
        points: [
          'совсем немного воды',
          'водоотнимающие и окисляющие свойства',
          'обращаться — только на производстве или в оборудованной лаборатории',
        ],
      }}
    />
  ),
  'sulfuric-equations': () => (
    <EquationList
      title="Серная кислота: по уравнению на каждую группу веществ"
      items={SULFURIC_EQUATIONS}
    />
  ),
  'nitric-metals': NitricMetals,
  'nitric-equations': () => (
    <EquationList
      title="Азотная кислота: основные уравнения"
      items={NITRIC_EQUATIONS}
      caption={
        <>
          Над разбавленной кислотой с медью газ буреет:{' '}
          <Formula className="not-italic">2NO + O₂ = 2NO₂</Formula>.
        </>
      }
    />
  ),
  'naoh-equations': () => (
    <EquationList
      title="Гидроксид натрия: по примеру на каждую группу реакций"
      items={NAOH_EQUATIONS}
      caption="Последняя реакция объясняет, почему открытый реактив портится: щёлочь поглощает углекислый газ из воздуха."
    />
  ),
  indicators: Indicators,
  'permanganate-media': PermanganateMedia,
  'valence-by-group': ValenceByGroup,
  'valence-by-formula': ValenceByFormula,
  'element-cell': ElementCell,
  'atom-particles': AtomParticles,
  'periodic-trends': PeriodicTrends,
  'home-experiments': HomeExperiments,
}

export function ArticleDiagram({ name }: { name: ArticleDiagramName }) {
  const Diagram = DIAGRAMS[name]
  return Diagram ? <Diagram /> : null
}
