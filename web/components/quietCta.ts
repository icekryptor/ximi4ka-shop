/**
 * Тихая акцентная кнопка для мест рядом с текстом (сайдбар статьи): светлый тон
 * бренда и тёмно-фиолетовый текст вместо яркого градиента `lj-cta-bright`.
 * Контраст текста #6703ff на #ece8ff — 5.8:1, на ховере #ddd6ff — 5:1 (WCAG AA). Отдельный модуль без
 * 'use client', чтобы строку можно было импортировать и в серверный компонент.
 */
export const QUIET_CTA =
  'bg-[#ece8ff] text-[var(--color-lj-brand-deep)] transition-colors hover:bg-[#ddd6ff] motion-reduce:transition-none'
