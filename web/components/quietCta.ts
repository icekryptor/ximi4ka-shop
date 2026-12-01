/**
 * Тихая акцентная кнопка для мест рядом с текстом (сайдбар статьи): светлый тон
 * бренда и тёмно-фиолетовый текст вместо яркого градиента `lj-cta-bright`.
 * Фон — мягкий тон схемы (--theme-soft), на ховере плотнее; текст — тёмный акцент. Внутри [data-theme]
 * кнопка берёт цвета набора. Отдельный модуль без
 * 'use client', чтобы строку можно было импортировать и в серверный компонент.
 */
export const QUIET_CTA =
  'bg-[var(--theme-soft)] text-[var(--color-lj-brand-deep)] transition-colors hover:bg-[color-mix(in_oklch,var(--theme-accent)_24%,var(--theme-bg))] motion-reduce:transition-none'
