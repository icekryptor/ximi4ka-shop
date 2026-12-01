import { KIT_COMBOS } from './kitCombos'

// Тройные цветовые схемы продуктов (фон, акцент, контракцент). Сами цвета живут
// в design-tokens/tokens.css — блоки [data-theme='…']; здесь только соответствие
// «слаг товара → имя схемы». Атрибут data-theme на любом предке перекрашивает
// всё внутри: кнопки, акценты, стекло, фон секций (см. [data-theme] в globals.css).
//
// Своя схема есть у четырёх наборов и у обучающей платформы. Комбо получают
// схему с градиентом по акцентам входящих наборов. Реактивы, методички и
// прочие товары остаются в общей фирменной схеме — для них функция вернёт undefined.

/** Схема обучающей платформы — для её баннеров и слайдов. */
export const LEARN_THEME = 'learn'

const KIT_THEMES: Readonly<Record<string, string>> = {
  'himichka-30': 'himichka-30',
  elektrohimichka: 'elektrohimichka',
  'mini-himichka': 'mini-himichka',
  'bolshoi-nabor-dlya-oge': 'oge',
}

// На проде «Все четыре набора» заведён под слагом all-4-kits.
const SLUG_ALIASES: Readonly<Record<string, string>> = {
  'all-4-kits': 'vse-chetyre-nabora',
}

const COMBO_THEMES = new Set(KIT_COMBOS.map((combo) => combo.slug))

/** Имя схемы для атрибута data-theme или undefined, если у товара своей схемы нет. */
export function productTheme(slug: string): string | undefined {
  const canonical = SLUG_ALIASES[slug] ?? slug
  return KIT_THEMES[canonical] ?? (COMBO_THEMES.has(canonical) ? canonical : undefined)
}
