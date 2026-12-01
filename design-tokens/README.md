# design-tokens — дизайн-система ximi4ka 2026

Единый источник оформления для магазина (`web`, Tailwind 4) и обучающей платформы
(`learn.ximi4ka.ru`, Tailwind 3). Чистый CSS без синтаксиса Tailwind.

| Файл                   | Что внутри                                                                  |
| ---------------------- | --------------------------------------------------------------------------- |
| `tokens.css`           | Цвета (OKLCH), типографика, радиусы, стекло, движение, схемы `[data-theme]` |
| `effects.css`          | Классы `x-*`: флюидный фон, стекло, кнопки, формы, 3D                       |
| `backgrounds.css`      | Библиотека флюидных фонов: блок `x-fluid` и десять рисунков                 |
| `DESIGN-SYSTEM.md`     | Полное описание: блоки, элементы, модификаторы, правила скруглений, пробелы |
| `tailwind3-preset.cjs` | Утилиты Tailwind 3, ссылающиеся на переменные из `tokens.css`               |
| `check-contrast.mjs`   | Проверка контраста текстовых пар (`npm test -w design-tokens`)              |

## Основа

- **Шрифты:** заголовки — Geologica, текст — Onest, формулы — моноширинный. Жирность заголовков:
  Mega 800, H1 700, H2 и мельче 600. Курсива нет — у шрифтов нет курсивных начертаний.
- **Палитра «Аврора»:** сиреневая бумага `--x-paper`, чернила `--x-ink`, фиолетовый `--x-violet`,
  контракцент — лайм `--x-lime`. Тёмной темы нет, есть тёмные секции (`--x-night`).
- **Тройная схема:** `--theme-bg` (фон), `--theme-accent` (акцент), `--theme-counter` (контракцент).
  Атрибут `data-theme` на любом предке перекрашивает всё внутри. Свои схемы: `himichka-30`,
  `elektrohimichka`, `mini-himichka`, `oge`, `learn` и четыре комбо. Цвета наборов — примитивы `--kit-*`.

## Эффекты

- **Фон:** `x-aurora` (блок), `x-aurora x-page-aurora` (вся страница), `x-aurora-calm` (без анимации, для сеток).
- **Библиотека фонов:** `x-fluid` + рисунок (`x-fluid-ribbon`, `-titration`, `-indicator`, `-plasma`,
  `-precipitate`, `-meniscus`, `-flame`, `-crystal`, `-solution`, `-electrolysis`); модификаторы `-calm`, `-soft`,
  `-night`, `-page`, `-grain`. Стенд — `/ru/design-lab/backgrounds`.
- **Скругления:** шесть ролей `--x-radius-tag / -field / -card / -panel / -section / -pill`; правила —
  `DESIGN-SYSTEM.md`, раздел 4.
- **Стекло:** `x-glass` + `x-glass-thin` (шапка, чипы) / `x-glass-frost` (карточки) / `x-glass-thick` (корзина,
  модальные окна); на тёмном — `x-glass-night`.
- **Кнопки:** `x-btn` добавляет поведение любой кнопке: объём, блик раз в 3 с, пузырьки при наведении.
  Цвета слоёв — `--btn-edge`, `--btn-glow`, `--btn-bubble`; для светлых кнопок `x-btn-light`.
- **Формы и 3D:** `x-cut` (срезанные углы), `x-hex` (шестиугольник), `x-tilt` (наклон за указателем), `x-prism`.

Все анимации отключаются при `prefers-reduced-motion`.

## Подключение в магазине

`web/app/globals.css` импортирует `tokens.css`, `effects.css` и `backgrounds.css` (эффекты и фоны — в слой `components`, чтобы утилиты
Tailwind могли их перебить) и привязывает старые имена токенов витрины (`--color-lj-*`) к `--x-*`.

## Подключение в обучалке (Tailwind 3)

1. Скопировать пакет или подключить его зависимостью из репозитория магазина.
2. В глобальных стилях:

   ```css
   @import '@ximi4ka-shop/design-tokens/tokens.css';
   @layer components {
     @import '@ximi4ka-shop/design-tokens/effects.css';
     @import '@ximi4ka-shop/design-tokens/backgrounds.css';
   }
   ```

   Если сборщик не разрешает `@import` внутри `@layer`, импортируйте `effects.css` обычным образом и не
   вешайте на один элемент `x-glass` вместе с утилитами `fixed`/`sticky` — оберните его.

3. В `tailwind.config.ts`: `presets: [require('@ximi4ka-shop/design-tokens/tailwind3-preset')]`.
4. Подключить шрифты Geologica и Onest (OFL) и задать `--x-font-display`, `--x-font-text` в `:root`.
5. Весь интерфейс платформы обернуть в `data-theme="learn"`.

## Как менять цвета наборов

Стенд `/ru/design-lab/schemes` (только dev): подобрать цвета, нажать «Скопировать» и заменить блок
«Цвета продуктов» в `tokens.css`. Стенд сразу приводит цвет к охвату sRGB и показывает контраст.
После правки — `npm test -w design-tokens`.
