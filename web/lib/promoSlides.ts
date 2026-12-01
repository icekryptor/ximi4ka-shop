/**
 * Слайды промо-слайдера первого экрана. Тексты зашиты в код: это короткие
 * акционные плашки, а не CMS-контент. Композиция — по трём баннерам из Figma
 * («Химичка — витрина», страница «баннеры», узлы 144:4627 / 144:4642 /
 * 144:4664), фоны — градиенты схем дизайн-системы 2026.
 */
import { LEARN_THEME } from './productThemes'

export type PromoVisual = 'gift' | 'oge' | 'learn'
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
}

export const OGE_PRODUCT_SLUG = 'bolshoi-nabor-dlya-oge'
export const LEARN_URL = 'https://learn.ximi4ka.ru'

/** Общий заголовок слайда одной строкой — для aria-label и тестов. */
export function slideTitle(slide: PromoSlide): string {
  return slide.titleLines.join(' ')
}

export function buildPromoSlides(): PromoSlide[] {
  return [
    {
      id: 'gift',
      titleLines: ['Реактив в подарок', 'за заказ от 2900 руб'],
      leadLines: [
        'В честь запуска нового сайта мы дарим любой реактив на выбор за заказ от 2900 рублей + скидки на все товары!',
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
