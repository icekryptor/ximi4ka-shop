/** Десять рисунков библиотеки флюидных фонов — см. design-tokens/backgrounds.css. */
export type FluidBackground = {
  /** Класс-рисунок, ставится вместе с блоком `x-fluid`. */
  cls: string
  name: string
  /** Что изображает. */
  idea: string
  /** Где применять. */
  use: string
  /** Берёт цвета из тройной схемы (`data-theme`) или из общего спектра. */
  source: 'scheme' | 'spectrum'
  /** Рисунок сам ставит тёмную основу. */
  dark?: boolean
}

export const FLUID_BACKGROUNDS: readonly FluidBackground[] = [
  {
    cls: 'x-fluid-ribbon',
    name: 'Сияние',
    idea: 'Наклонные ленты акцента и контракцента',
    use: 'Герой главной, первые экраны разделов',
    source: 'scheme',
  },
  {
    cls: 'x-fluid-titration',
    name: 'Титрование',
    idea: 'Капля падает сверху и расходится кольцом',
    use: 'Шаги опыта, «как это работает», подписка',
    source: 'scheme',
  },
  {
    cls: 'x-fluid-indicator',
    name: 'Индикатор',
    idea: 'Спектр pH от кислоты к щёлочи',
    use: 'Разделы без продукта: блог, «о нас», 404',
    source: 'spectrum',
  },
  {
    cls: 'x-fluid-plasma',
    name: 'Плазма',
    idea: 'Горячее ядро на тёмной основе',
    use: 'Тёмные секции, промо, чёрная пятница',
    source: 'scheme',
    dark: true,
  },
  {
    cls: 'x-fluid-precipitate',
    name: 'Осадок',
    idea: 'Плотный цвет оседает на дно, верх чистый',
    use: 'Подвал, призыв в конце страницы',
    source: 'scheme',
  },
  {
    cls: 'x-fluid-meniscus',
    name: 'Мениск',
    idea: 'Выпуклые дуги жидкости снизу',
    use: 'Широкие баннеры, переходы между секциями',
    source: 'scheme',
  },
  {
    cls: 'x-fluid-flame',
    name: 'Пламя',
    idea: 'Проба на пламя: тёплые языки снизу',
    use: 'Распродажи, срочные предложения',
    source: 'spectrum',
  },
  {
    cls: 'x-fluid-crystal',
    name: 'Кристалл',
    idea: 'Грани: два конических перелива вращаются навстречу',
    use: 'Химикоины, достижения, премиальные плашки',
    source: 'scheme',
  },
  {
    cls: 'x-fluid-solution',
    name: 'Раствор',
    idea: 'Едва окрашенная вода',
    use: 'Фон страниц с длинным текстом: статья, чекаут, кабинет',
    source: 'scheme',
  },
  {
    cls: 'x-fluid-electrolysis',
    name: 'Электролиз',
    idea: 'Два полюса: акцент слева, контракцент справа',
    use: 'Сравнения, комбо-наборы, «до и после»',
    source: 'scheme',
  },
]

/** Классы блока по выбранным на стенде модификаторам. */
export function fluidClassName(
  cls: string,
  mods: { calm?: boolean; soft?: boolean; night?: boolean; grain?: boolean },
): string {
  return [
    'x-fluid',
    cls,
    mods.calm && 'x-fluid-calm',
    mods.soft && 'x-fluid-soft',
    mods.night && 'x-fluid-night',
    mods.grain && 'x-fluid-grain',
  ]
    .filter(Boolean)
    .join(' ')
}
