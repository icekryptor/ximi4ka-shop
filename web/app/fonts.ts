import localFont from 'next/font/local'

// Шрифты дизайн-системы 2026: Onest — текст и интерфейс, Geologica — заголовки,
// Roboto Mono — формулы и цифры. Все три свободные (OFL, лицензия лежит рядом
// с файлами), файлы .woff2 в public/fonts/<family>/ — вариативные, нарезанные на
// подмножества unicode-range так же, как их отдаёт Google Fonts (взяты из Fontsource).
// Через next/font/google не подключаем: загрузка с Google во время `next build`
// с нашей сети (включая московский VPS) срывалась и ломала выкатку.
//
// На каждое подмножество — свой вызов localFont(): next/font/local применяет
// `declarations` ко всем файлам вызова, а unicode-range у файлов разный. Каждый вызов:
//   - называет лицо настоящим именем ('Onest'), чтобы файлы сложились в одно семейство;
//   - повторяет имя в `fallback`: Turbopack (Next 16.2) ставит в значение `variable`
//     сгенерированное имя ("onestLatin") первым, такого лица нет, и браузер
//     переходит к 'Onest';
//   - у Onest и Geologica объявляет всю ось wght (100–900): промежуточные жирности
//     (600, 800 из шкалы заголовков) рисуются точно, а не подменяются соседними;
//   - задаёт `variable` семейства, чтобы CSS каждого вызова попал в сборку
//     (список классов уходит на <html>);
//   - не генерирует метрическую замену: лица '<Family> Fallback' описаны в globals.css.
//
// Ни один шрифт не предзагружается (за этим следит app/fonts-preload.test.ts).
// HTTP/2 у Caddy (Go) делит канал между потоками по кругу и не смотрит на приоритеты
// браузера, поэтому предзагруженный шрифт отбирает полосу у блокирующего CSS:
// на стенде «медленный 4G» (tools/perf-lab) это стоило 0,33–0,42 с FCP и LCP.
//
// ₽ (U+20BD) в подборках Google входит в latin-ext, а цены есть на главной: ради
// одного знака браузер качал бы весь latin-ext. Знак вырезан в файлы
// <family>-ruble.woff2 (~1 КБ, pyftsubset --unicodes=U+20BD из того же latin-ext),
// а из диапазонов latin-ext U+20BD убран. В Roboto Mono знака ₽ нет вовсе.
// При замене исходных latin-ext файлы ₽ нужно вырезать заново.

// Onest — основной текст и интерфейс (globals.css: --font-sans → --font-x-text).
const onestCyrillicExt = localFont({
  src: [
    { path: '../public/fonts/onest/onest-cyrillic-ext.woff2', weight: '100 900', style: 'normal' },
  ],
  declarations: [
    { prop: 'font-family', value: 'Onest' },
    {
      prop: 'unicode-range',
      value: 'U+0460-052F, U+1C80-1C8A, U+20B4, U+2DE0-2DFF, U+A640-A69F, U+FE2E-FE2F',
    },
  ],
  variable: '--font-x-text',
  fallback: ["'Onest'", "'Onest Fallback'"],
  adjustFontFallback: false,
  preload: false,
})
const onestCyrillic = localFont({
  src: [{ path: '../public/fonts/onest/onest-cyrillic.woff2', weight: '100 900', style: 'normal' }],
  declarations: [
    { prop: 'font-family', value: 'Onest' },
    {
      prop: 'unicode-range',
      value: 'U+0301, U+0400-045F, U+0490-0491, U+04B0-04B1, U+2116',
    },
  ],
  variable: '--font-x-text',
  fallback: ["'Onest'", "'Onest Fallback'"],
  adjustFontFallback: false,
  preload: false,
})
const onestLatinExt = localFont({
  src: [
    { path: '../public/fonts/onest/onest-latin-ext.woff2', weight: '100 900', style: 'normal' },
  ],
  declarations: [
    { prop: 'font-family', value: 'Onest' },
    {
      prop: 'unicode-range',
      value:
        'U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20BC, U+20BE-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF',
    },
  ],
  variable: '--font-x-text',
  fallback: ["'Onest'", "'Onest Fallback'"],
  adjustFontFallback: false,
  preload: false,
})
const onestRuble = localFont({
  src: [{ path: '../public/fonts/onest/onest-ruble.woff2', weight: '100 900', style: 'normal' }],
  declarations: [
    { prop: 'font-family', value: 'Onest' },
    {
      prop: 'unicode-range',
      value: 'U+20BD',
    },
  ],
  variable: '--font-x-text',
  fallback: ["'Onest'", "'Onest Fallback'"],
  adjustFontFallback: false,
  preload: false,
})
const onestLatin = localFont({
  src: [{ path: '../public/fonts/onest/onest-latin.woff2', weight: '100 900', style: 'normal' }],
  declarations: [
    { prop: 'font-family', value: 'Onest' },
    {
      prop: 'unicode-range',
      value:
        'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD',
    },
  ],
  variable: '--font-x-text',
  fallback: ["'Onest'", "'Onest Fallback'"],
  adjustFontFallback: false,
  preload: false,
})

// Roboto Mono — Tailwind's `font-mono` (globals.css: --font-mono → --font-mono-google).
const robotoMonoCyrillicExt = localFont({
  src: [
    {
      path: '../public/fonts/roboto-mono/roboto-mono-cyrillic-ext.woff2',
      weight: '400',
      style: 'normal',
    },
    {
      path: '../public/fonts/roboto-mono/roboto-mono-cyrillic-ext.woff2',
      weight: '500',
      style: 'normal',
    },
    {
      path: '../public/fonts/roboto-mono/roboto-mono-cyrillic-ext.woff2',
      weight: '700',
      style: 'normal',
    },
  ],
  declarations: [
    { prop: 'font-family', value: 'Roboto Mono' },
    {
      prop: 'unicode-range',
      value: 'U+0460-052F, U+1C80-1C8A, U+20B4, U+2DE0-2DFF, U+A640-A69F, U+FE2E-FE2F',
    },
  ],
  variable: '--font-mono-google',
  fallback: ["'Roboto Mono'", "'Roboto Mono Fallback'"],
  adjustFontFallback: false,
  preload: false,
})
const robotoMonoCyrillic = localFont({
  src: [
    {
      path: '../public/fonts/roboto-mono/roboto-mono-cyrillic.woff2',
      weight: '400',
      style: 'normal',
    },
    {
      path: '../public/fonts/roboto-mono/roboto-mono-cyrillic.woff2',
      weight: '500',
      style: 'normal',
    },
    {
      path: '../public/fonts/roboto-mono/roboto-mono-cyrillic.woff2',
      weight: '700',
      style: 'normal',
    },
  ],
  declarations: [
    { prop: 'font-family', value: 'Roboto Mono' },
    { prop: 'unicode-range', value: 'U+0301, U+0400-045F, U+0490-0491, U+04B0-04B1, U+2116' },
  ],
  variable: '--font-mono-google',
  fallback: ["'Roboto Mono'", "'Roboto Mono Fallback'"],
  adjustFontFallback: false,
  preload: false,
})
const robotoMonoGreek = localFont({
  src: [
    { path: '../public/fonts/roboto-mono/roboto-mono-greek.woff2', weight: '400', style: 'normal' },
    { path: '../public/fonts/roboto-mono/roboto-mono-greek.woff2', weight: '500', style: 'normal' },
    { path: '../public/fonts/roboto-mono/roboto-mono-greek.woff2', weight: '700', style: 'normal' },
  ],
  declarations: [
    { prop: 'font-family', value: 'Roboto Mono' },
    {
      prop: 'unicode-range',
      value: 'U+0370-0377, U+037A-037F, U+0384-038A, U+038C, U+038E-03A1, U+03A3-03FF',
    },
  ],
  variable: '--font-mono-google',
  fallback: ["'Roboto Mono'", "'Roboto Mono Fallback'"],
  adjustFontFallback: false,
  preload: false,
})
const robotoMonoVietnamese = localFont({
  src: [
    {
      path: '../public/fonts/roboto-mono/roboto-mono-vietnamese.woff2',
      weight: '400',
      style: 'normal',
    },
    {
      path: '../public/fonts/roboto-mono/roboto-mono-vietnamese.woff2',
      weight: '500',
      style: 'normal',
    },
    {
      path: '../public/fonts/roboto-mono/roboto-mono-vietnamese.woff2',
      weight: '700',
      style: 'normal',
    },
  ],
  declarations: [
    { prop: 'font-family', value: 'Roboto Mono' },
    {
      prop: 'unicode-range',
      value:
        'U+0102-0103, U+0110-0111, U+0128-0129, U+0168-0169, U+01A0-01A1, U+01AF-01B0, U+0300-0301, U+0303-0304, U+0308-0309, U+0323, U+0329, U+1EA0-1EF9, U+20AB',
    },
  ],
  variable: '--font-mono-google',
  fallback: ["'Roboto Mono'", "'Roboto Mono Fallback'"],
  adjustFontFallback: false,
  preload: false,
})
const robotoMonoLatinExt = localFont({
  src: [
    {
      path: '../public/fonts/roboto-mono/roboto-mono-latin-ext.woff2',
      weight: '400',
      style: 'normal',
    },
    {
      path: '../public/fonts/roboto-mono/roboto-mono-latin-ext.woff2',
      weight: '500',
      style: 'normal',
    },
    {
      path: '../public/fonts/roboto-mono/roboto-mono-latin-ext.woff2',
      weight: '700',
      style: 'normal',
    },
  ],
  declarations: [
    { prop: 'font-family', value: 'Roboto Mono' },
    {
      prop: 'unicode-range',
      value:
        'U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20BC, U+20BE-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF',
    },
  ],
  variable: '--font-mono-google',
  fallback: ["'Roboto Mono'", "'Roboto Mono Fallback'"],
  adjustFontFallback: false,
  preload: false,
})
const robotoMonoLatin = localFont({
  src: [
    { path: '../public/fonts/roboto-mono/roboto-mono-latin.woff2', weight: '400', style: 'normal' },
    { path: '../public/fonts/roboto-mono/roboto-mono-latin.woff2', weight: '500', style: 'normal' },
    { path: '../public/fonts/roboto-mono/roboto-mono-latin.woff2', weight: '700', style: 'normal' },
  ],
  declarations: [
    { prop: 'font-family', value: 'Roboto Mono' },
    {
      prop: 'unicode-range',
      value:
        'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD',
    },
  ],
  variable: '--font-mono-google',
  fallback: ["'Roboto Mono'", "'Roboto Mono Fallback'"],
  adjustFontFallback: false,
  preload: false,
})

// Geologica — заголовки (globals.css: --font-lj-display → --font-x-display).
const geologicaCyrillicExt = localFont({
  src: [
    {
      path: '../public/fonts/geologica/geologica-cyrillic-ext.woff2',
      weight: '100 900',
      style: 'normal',
    },
  ],
  declarations: [
    { prop: 'font-family', value: 'Geologica' },
    {
      prop: 'unicode-range',
      value: 'U+0460-052F, U+1C80-1C8A, U+20B4, U+2DE0-2DFF, U+A640-A69F, U+FE2E-FE2F',
    },
  ],
  variable: '--font-x-display',
  fallback: ["'Geologica'", "'Geologica Fallback'"],
  adjustFontFallback: false,
  preload: false,
})
const geologicaCyrillic = localFont({
  src: [
    {
      path: '../public/fonts/geologica/geologica-cyrillic.woff2',
      weight: '100 900',
      style: 'normal',
    },
  ],
  declarations: [
    { prop: 'font-family', value: 'Geologica' },
    {
      prop: 'unicode-range',
      value: 'U+0301, U+0400-045F, U+0490-0491, U+04B0-04B1, U+2116',
    },
  ],
  variable: '--font-x-display',
  fallback: ["'Geologica'", "'Geologica Fallback'"],
  adjustFontFallback: false,
  preload: false,
})
const geologicaLatinExt = localFont({
  src: [
    {
      path: '../public/fonts/geologica/geologica-latin-ext.woff2',
      weight: '100 900',
      style: 'normal',
    },
  ],
  declarations: [
    { prop: 'font-family', value: 'Geologica' },
    {
      prop: 'unicode-range',
      value:
        'U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20BC, U+20BE-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF',
    },
  ],
  variable: '--font-x-display',
  fallback: ["'Geologica'", "'Geologica Fallback'"],
  adjustFontFallback: false,
  preload: false,
})
const geologicaRuble = localFont({
  src: [
    { path: '../public/fonts/geologica/geologica-ruble.woff2', weight: '100 900', style: 'normal' },
  ],
  declarations: [
    { prop: 'font-family', value: 'Geologica' },
    {
      prop: 'unicode-range',
      value: 'U+20BD',
    },
  ],
  variable: '--font-x-display',
  fallback: ["'Geologica'", "'Geologica Fallback'"],
  adjustFontFallback: false,
  preload: false,
})
const geologicaLatin = localFont({
  src: [
    { path: '../public/fonts/geologica/geologica-latin.woff2', weight: '100 900', style: 'normal' },
  ],
  declarations: [
    { prop: 'font-family', value: 'Geologica' },
    {
      prop: 'unicode-range',
      value:
        'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD',
    },
  ],
  variable: '--font-x-display',
  fallback: ["'Geologica'", "'Geologica Fallback'"],
  adjustFontFallback: false,
  preload: false,
})

export const fontVariables = [
  onestCyrillicExt,
  onestCyrillic,
  onestLatinExt,
  onestRuble,
  onestLatin,
  robotoMonoCyrillicExt,
  robotoMonoCyrillic,
  robotoMonoGreek,
  robotoMonoVietnamese,
  robotoMonoLatinExt,
  robotoMonoLatin,
  geologicaCyrillicExt,
  geologicaCyrillic,
  geologicaLatinExt,
  geologicaRuble,
  geologicaLatin,
]
  .map((font) => font.variable)
  .join(' ')
