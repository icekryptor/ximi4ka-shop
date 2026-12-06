/**
 * Слайды промо-слайдера первого экрана. Тексты зашиты в код: это короткие
 * акционные плашки, а не CMS-контент. Композиция — по трём баннерам из Figma
 * («Химичка — витрина», страница «баннеры», узлы 144:4627 / 144:4642 /
 * 144:4664), фоны — градиенты схем дизайн-системы 2026.
 */
import { LEARN_THEME } from './productThemes'

export type PromoVisual = 'new-year' | 'gift' | 'oge' | 'learn'
export interface PromoCta {
  label: string
  href: string
  /** внешняя ссылка — открываем в новой вкладке */
  external?: boolean
}

export interface PromoSlide {
  id: string
  /** строки заголовка — разрыв строки задан макетом */
  titleLines: string[]
  /** абзацы лида; в макете у баннера ОГЭ это две отдельные строки */
  leadLines: string[]
  /** ширина лида в px макета (1440); без неё лид тянется на всю колонку 680 */
  leadWidth?: number
  cta: PromoCta
  visual: PromoVisual
  /** Тройная схема дизайн-системы (data-theme из design-tokens/tokens.css):
   *  подложка баннера — её градиент --theme-gradient. */
  theme: string
  /** Своя подложка вместо градиента схемы — когда градиент схемы выбивается из
   *  соседних слайдов. */
  background?: string
  /** Светлая подложка: тёмный текст и переключатели, фиолетовая кнопка вместо белой. */
  surface?: 'light'
  /** Уже xl арт прижат к правому краю карточки, без поля справа, — когда
   *  иллюстрация уходит за правый край кадра (готовый визуал на весь баннер). */
  artBleed?: boolean
}

/** Подложка слайда ОГЭ. Градиент схемы «oge» (синий акцент → лаймовая середина)
 *  выбивался из соседних фиолетовых слайдов; здесь фиолетовый, как у слайдов
 *  «подарок» и «платформа», а цвет набора ОГЭ остаётся мягким лаймовым светом
 *  за коробкой в правом верхнем углу. */
export const OGE_SLIDE_BACKGROUND = [
  'radial-gradient(70% 75% at 88% 18%, color-mix(in oklch, var(--kit-oge-bg) 55%, transparent), transparent 62%)',
  'linear-gradient(135deg in oklch, var(--kit-himichka-30-accent), color-mix(in oklch, var(--kit-himichka-30-accent) 55%, var(--kit-elektrohimichka-accent)))',
].join(', ')

/** Подложка новогоднего слайда — цвет снега с картинки (public/img/promo/
 *  new-year-sale.webp). Видна на телефоне под текстом, где картинка показывает
 *  только правую часть и сверху растворяется в этом фоне. */
export const NEW_YEAR_SLIDE_BACKGROUND = 'linear-gradient(180deg, #d0daeb, #e4e9f7 55%, #edf0fa)'

export const OGE_PRODUCT_SLUG = 'bolshoi-nabor-dlya-oge'
export const LEARN_URL = 'https://learn.ximi4ka.ru'

/** Общий заголовок слайда одной строкой — для aria-label и тестов. */
export function slideTitle(slide: PromoSlide): string {
  return slide.titleLines.join(' ')
}

/** Новогодняя распродажа — первым слайдом, только в сезон (см. lib/newYearDecor.ts). */
export const NEW_YEAR_SALE_SLIDE: PromoSlide = {
  id: 'new-year-sale',
  titleLines: ['Новогодняя', 'распродажа'],
  leadLines: ['Выбирайте заказы по самым выгодным ценам и собирайте подарки!'],
  leadWidth: 520,
  cta: { label: 'В каталог', href: '/catalog' },
  visual: 'new-year',
  theme: 'himichka-30',
  background: NEW_YEAR_SLIDE_BACKGROUND,
  surface: 'light',
  artBleed: true,
}

export interface PromoSlidesOptions {
  /** добавить первым слайд новогодней распродажи */
  newYearSale?: boolean
}

export function buildPromoSlides({ newYearSale = false }: PromoSlidesOptions = {}): PromoSlide[] {
  return [
    ...(newYearSale ? [NEW_YEAR_SALE_SLIDE] : []),
    {
      id: 'gift',
      titleLines: ['Реактив в подарок', 'за заказ от 3000 руб'],
      leadLines: [
        'В честь запуска нового сайта мы дарим любой реактив на выбор за заказ от 3000 рублей + скидки на все товары!',
      ],
      cta: { label: 'В каталог', href: '/catalog' },
      visual: 'gift',
      theme: 'himichka-i-elektrohimichka',
    },
    {
      id: 'oge',
      titleLines: ['Новый набор:', 'Химичка ОГЭ'],
      leadLines: [
        '29 реактивов и подробное методическое пособие',
        'Доступ на месяц к учебной платформе к модулю ОГЭ',
      ],
      cta: { label: 'Подробнее', href: `/product/${OGE_PRODUCT_SLUG}` },
      visual: 'oge',
      theme: 'oge',
      background: OGE_SLIDE_BACKGROUND,
    },
    {
      id: 'learn',
      titleLines: ['Наша обучающая', 'платформа'],
      leadLines: [
        'Мы создали обучающую платформу с объяснением теории и интересными упражнениями по химии, уже открыта регистрация и оформление пробного периода',
      ],
      leadWidth: 557.08,
      cta: { label: 'Подробнее', href: LEARN_URL, external: true },
      visual: 'learn',
      theme: LEARN_THEME,
    },
  ]
}
