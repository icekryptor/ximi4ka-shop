# Сцены реакций в статьях блога — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** анимированные пробирки (сцены реакций из ximi-learn) в 5 опубликованных статьях блога и 4 новых
статьи-черновика со сценами.

**Architecture:** рендер сцен копируется из ximi-learn PR #41 (SHA `2b9f76d`) в `web/lib/reactionScene` и
`web/components/reactionScene`; сцены — именованные данные в каталоге; место в статье задаётся в
`web/lib/articleDiagrams.ts` (slug + начало заголовка), как у схем PR #167. Новые статьи — записи в
`api/data/seo-blog-drafts.json` (`isPublished: false`).

**Tech Stack:** Next.js 16.2 (читать `web/node_modules/next/dist/docs/` перед кодом), React 19, Tailwind 4, токены
`--color-lj-*`, vitest (jsdom) в web, тесты данных api.

**Spec:** `docs/superpowers/specs/2026-12-07-blog-reaction-scenes-design.md`

## Global Constraints

- Факты сцен — только из текста той же статьи; чего нет в тексте — нет в сцене (подписи веществ обобщённые, если
  статья говорит обобщённо).
- Подпись сцены (`caption`) пишется руками, `describeScene` в статьях не используется; `aria-label` = `caption`.
- Не рисуем реакции с ядовитыми газами и концентрированными кислотами (азотная с металлами, концентрированная серная).
- Позиционирование 14+: правила `shared/src/content/kidsPositioning.ts`; guard-тесты сканируют `web/components`,
  `web/lib`, `web/app` и `api/data`.
- Черновики: `isPublished: false`, рубрика «Химия школьнику», автор как у остальных черновиков, title 60–80,
  metaTitle 30–65, metaDescription 80–160, 900–1500 слов, 4–7 h2, раздел «Безопасность», `AGE_FORMULA` ровно один
  раз, FAQ 3–5, `product_grid` 1–3 slug из `tilda-catalog.json`, без `image`-блоков, первый блок — абзац без
  заголовка, без штампов раздела 6.3 WORKFLOW.
- Отличия копии движка от источника перечислены в шапке каждого скопированного файла.
- Мёрж — только по команде владельца.

## Review Focus

1. Заголовок раздела в админке переименован → сцена не появляется, статья рендерится без ошибок (тест в Task 3).
2. Статья открыта без JS / ботом → в HTML есть `figcaption` с итогом каждой сцены (тест в Task 2: SSR-рендер).
3. `prefers-reduced-motion: reduce` → пробирка сразу в итоговом состоянии, без таймеров (тест в Task 2).
4. Две сцены одного раздела и схема в том же разделе → порядок «схема, затем сцены», каждая один раз (Task 3).
5. Телефон 375 px → карточка из 2–3 пробирок без горизонтальной прокрутки (проверка скриншотом в Task 5).

---

### Task 1: Движок сцен (данные и вид пробирки)

**Files:**

- Create: `web/lib/reactionScene/scene.ts`, `web/lib/reactionScene/tubeView.ts`
- Test: `web/lib/reactionScene/scene.test.ts`, `web/lib/reactionScene/tubeView.test.ts`

**Interfaces:**

- Produces: типы `ReactionScene`, `SceneSubstance`, `SceneStep`, `Observation`, `SceneColor`, `SceneColorToken`,
  `StepTrigger = 'mix' | 'excess' | 'stand' | 'heat'`; функции `resolveColor`, `resolveLiquid`, `stateAt`,
  `finalState`, `isScene`; из `tubeView.ts` — `TubeFrame`, `TubeView`, `tubeView(scene, frame)`, `lastFrame(scene)`,
  `STAND_CAPTION`, `HEAT_CAPTION = 'При нагревании'`.

- [ ] **Step 1:** перенести тесты learn (`scene.test.ts`, `scene.stage2.test.ts`, `tubeView.test.ts` из FETCH_HEAD)
      на vitest, выкинув случаи `masked`, `sceneFromEffect`, `trustedScene`, `answerEffect`, `describeScene`. Добавить:
      `isScene` принимает шаг `trigger: 'heat'`; `tubeView` для шага `heat` даёт подпись `HEAT_CAPTION` и
      признак нагрева пламени (`frame.heating === true`).
- [ ] **Step 2:** `npm run test -w web -- reactionScene` → FAIL (модулей нет).
- [ ] **Step 3:** скопировать `scene.ts` (без `LabSubstance`, `sceneSubstance`, `sceneFromEffect`, `trustedScene`,
      `answerEffect`, `describeScene`, `effectDisplay`-импорта — нужные hex перенести константами) и `tubeView.ts`
      (без `masked`/`MASKED`); добавить `heat`. Шапка: источник + «Отличия от источника».
- [ ] **Step 4:** тесты PASS, `npm run typecheck` чист.
- [ ] **Step 5:** commit `feat(blog): движок сцен реакций из ximi-learn`.

### Task 2: Пробирка и карточка сцены

**Files:**

- Create: `web/components/reactionScene/TestTube.tsx`, `TubeProbe.tsx`, `reactionScene.module.css`,
  `ReactionSceneCard.tsx`
- Test: `web/components/reactionScene/ReactionSceneCard.test.tsx`

**Interfaces:**

- Consumes: Task 1.
- Produces: `TestTube({ scene, run, replayKey?, caption, className? })`;
  `ReactionSceneCard({ title, items: { scene: ReactionScene; caption: string }[] })` — `'use client'`, рамка как
  `DiagramFrame` (метка «Опыт» вместо «Схема»), сетка `grid-cols-2 sm:grid-cols-3`, под пробиркой подписи веществ и
  `caption`; запуск по IntersectionObserver (порог 0.4, один раз), кнопка «Повторить» меняет `replayKey`.

- [ ] **Step 1: тесты**
  - `renderToString(<ReactionSceneCard …/>)` содержит `<figure`, каждую `caption` и `aria-label` = `caption`.
  - при `matchMedia('(prefers-reduced-motion: reduce)').matches === true` после монтирования пробирка в итоговом
    состоянии (элемент `[data-phase="final"]`), таймеры не ставятся (`vi.useFakeTimers`, `vi.getTimerCount() === 0`).
  - без `IntersectionObserver` в окружении карточка сразу запускается (`data-phase` ≠ `idle` после таймеров).
  - клик «Повторить» возвращает `data-phase="idle"`, затем снова проигрывает.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** скопировать `TestTube.tsx`/`TubeProbe.tsx` (FETCH_HEAD), классы `rl-*` из `globals.css` learn
      (строки ~385–472 + добавки PR) → CSS-модуль; `data-phase` на корне SVG; пламя спиртовки под пробиркой для
      шага `heat`; написать карточку.
- [ ] **Step 4:** PASS; `npm run lint`.
- [ ] **Step 5:** commit `feat(blog): карточка сцены реакции`.

### Task 3: Каталог сцен и привязка к статьям

**Files:**

- Create: `web/lib/reactionScene/catalog.ts`, `web/lib/reactionScene/catalog.test.ts`
- Modify: `web/lib/articleDiagrams.ts`, `web/lib/articleDiagrams.test.ts`,
  `web/app/[locale]/(public)/blog/[slug]/page.tsx` (рендер сегмента)

**Interfaces:**

- Produces: `REACTION_SCENES: Record<ReactionSceneId, { title: string; scene: ReactionScene; caption: string }>`;
  `DiagramPlacement = { heading: string; diagram: ArticleDiagramName } | { heading: string; scenes: { title: string; ids: ReactionSceneId[] } }`;
  сегмент `{ kind: 'scenes'; title: string; ids: ReactionSceneId[] }`.

Сцены опубликованных статей (подписи — перефраз фраз статьи, см. таблицу спека):

| id                     | статья / раздел                                       | start → add                                            | шаги                        |
| ---------------------- | ----------------------------------------------------- | ------------------------------------------------------ | --------------------------- |
| `hno3-litmus`          | азотная / «Реакции, как у обычной сильной кислоты»    | HNO₃ → лакмус                                          | solution_color красный      |
| `hno3-phenolphthalein` | то же                                                 | HNO₃ → фенолфталеин                                    | none                        |
| `h2so4-zn`             | серная / «Как увидеть реакции в пробирке»             | H₂SO₄ (разб.) → Zn (metal)                             | gas                         |
| `h2so4-carbonate`      | то же                                                 | H₂SO₄ (разб.) → карбонат (solid)                       | gas, solid_dissolves        |
| `h2so4-bacl2`          | серная / «С какими веществами реагирует разбавленная» | H₂SO₄ → BaCl₂                                          | precipitate white           |
| `naoh-phenolphthalein` | фенолфталеин / «Что можно проверить фенолфталеином»   | щёлочь → фенолфталеин                                  | solution_color малиновый    |
| `crimson-acid`         | то же                                                 | щёлочь с фенолфталеином (малиновая) → кислота          | solution_color colorless    |
| `kmno4-reducer`        | перманганат / «Что можно показать в школьных опытах»  | раствор восстановителя, кислая среда → KMnO₄ (розовый) | solution_color colorless    |
| `cuso4-naoh`           | NaOH / «Что делает щёлочь в школьных опытах»          | соль меди (голубая) → NaOH                             | precipitate blue gelatinous |
| `fecl3-naoh`           | то же                                                 | соль железа (III) (жёлтая) → NaOH                      | precipitate brown           |

- [ ] **Step 1: тесты**
  - каждая сцена каталога проходит `isScene`, `caption` и `title` непустые;
  - каждый id в `ARTICLE_DIAGRAMS` есть в каталоге; для slug из `api/data/seo-blog-drafts.json` каждый `heading`
    привязки — начало какого-то h2 черновика (`fs.readFileSync` от корня репозитория);
  - `placeArticleDiagrams`: схема и сцены одного раздела → `[blocks, diagram, scenes, blocks…]`; заголовок не
    совпал → только `blocks`, без исключений; одна привязка не ставится дважды.
- [ ] **Step 2:** FAIL. **Step 3:** каталог, расширение типов и `placeArticleDiagrams`, рендер
      `<ReactionSceneCard title items>` в `page.tsx` в обёртке `py-3`, как у схем. **Step 4:** PASS + typecheck.
- [ ] **Step 5:** commit `feat(blog): сцены реакций в пяти статьях`.

### Task 4: Четыре статьи-черновика со сценами

**Files:**

- Modify: `api/data/seo-blog-drafts.json`, `api/src/seeds/_lib/seo-blog-drafts.test.ts` (13 → 17),
  `web/lib/reactionScene/catalog.ts`, `web/lib/articleDiagrams.ts`

**Interfaces:** Consumes Task 3 (`REACTION_SCENES`, `ARTICLE_DIAGRAMS`).

Статьи, кластеры, сцены и товары — таблица «Новые статьи» спека. Структура каждой: вводный абзац без заголовка → 4–7
h2 (что это / как пишется и выглядит / с чем реагирует — раздел со сценами / где применяется / как провести опыт /
«Безопасность» / FAQ) → `faq` → `product_grid`. Факты о товаре (концентрация, объём) — только из названий в
`tilda-catalog.json`: нитрат серебра 1 %, 35 мл; сульфат меди (II) 5 %, 35 мл; хлорид бария 3 %, 35 мл; карбонат
аммония 5 %, 35 мл.

- [ ] **Step 1:** поднять ожидание в тесте до 17 → FAIL.
- [ ] **Step 2–5:** по одной статье за шаг: текст, сцены каталога (`agno3-nacl`, `agno3-k3po4`, `cu-agno3`;
      `cuso4-naoh` (повторно), `fe-cuso4`; `h2so4-bacl2-test`, `hcl-bacl2`, `hcl-agno3`; `nh4-carbonate-hcl`,
      `nh4-carbonate-naoh-heat`), привязка в `ARTICLE_DIAGRAMS`. После каждой — `npm run test -w api -- seo-blog-drafts`
      (тест данных без БД) и тесты web Task 3.
- [ ] **Step 6:** `humanizer-ru` scan по текстам (ЧИСТОТА ≥ 85), правка штампов.
- [ ] **Step 7:** commit `feat(seo): четыре черновика статей со сценами реакций`.

### Task 5: Галерея, предпросмотр черновиков, проверка

**Files:**

- Create: `web/app/[locale]/design-lab/reactions/page.tsx`, `web/app/[locale]/design-lab/drafts/[slug]/page.tsx`

**Interfaces:** Consumes Tasks 2–4. Оба маршрута: `notFound()` в production, `robots: noindex`, `force-dynamic`.
Предпросмотр читает `../api/data/seo-blog-drafts.json` с диска и рендерит `BlockRenderer` + `placeArticleDiagrams`
так же, как страница статьи (без запросов к api; `product_grid` можно заменить заглушкой со списком slug).

- [ ] **Step 1:** маршруты; запуск `web` dev (конфиг в `.claude/launch.json`).
- [ ] **Step 2:** пройти галерею и 4 черновика; 5 опубликованных статей — через локальный web против публичного api
      (`API_URL=https://ximi4ka.ru`, только GET): консоль без ошибок гидрации, сцены стоят в нужных разделах.
- [ ] **Step 3:** скриншоты 1440 и 375 → владельцу (SendUserFile).
- [ ] **Step 4:** `npm run lint && npm run typecheck`, `npm run test -w web`, тест данных api,
      `npx prettier --check .` — с выводом.
- [ ] **Step 5:** commit `feat(blog): галерея сцен и предпросмотр черновиков`; независимое ревью ветки; PR (Что /
      Зачем / Как проверено / Что не вошло / Что сделать владельцу: вычитка, импорт черновиков по `deploy/SEO-LAUNCH.md`).
