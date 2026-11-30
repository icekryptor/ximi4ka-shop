# Новогодняя рулетка (PR 2) — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** один бесплатный спин рулетки на каждый оплаченный заказ с подарком (≥ 2900 ₽): приз — ещё один товар в той же
посылке, передача в СДЭК и карточка Telegram ждут спина, через 15 минут сервер крутит сам.

**Architecture:** при переходе в `paid` (`writeOrderStatusEvent`) создаётся строка `order_spins` (`pending`), и тогда
задача СДЭК и событие `status:paid` не ставятся. Спин (покупатель через `POST /api/public/orders/:number/spin` или
воркер автоспина) в одной транзакции под блокировкой строки выбирает приз (`crypto.randomInt`), добавляет строку
`order_items` (`is_gift`, `gift_source='roulette'`), пересчитывает места СДЭК и только потом ставит СДЭК и `status:paid`.
Шансы, пулы и тексты правил — одни константы в `shared`, их читают сервер, страница заказа и страница правил.

**Tech Stack:** Express + TypeORM + Postgres, Vitest + supertest на своей БД (api); Next 16 / React 19 / Tailwind 4,
framer-motion через `LazyMotion strict` (`m.*`), Vitest + jsdom (web); `shared` — типы и константы.

**Spec:** `docs/superpowers/specs/2026-11-30-new-year-roulette-design.md`, раздел «3. Рулетка», «Края», «Выкатка», «Тесты».
PR 1 (каталог, добавки, `gift_message`) — `docs/superpowers/plans/2026-11-30-new-year-pr1-catalog-addons.md`.

## Global Constraints

- Шансы редкостей: серый 60%, зелёный 25%, синий 10%, фиолетовый 4,5%, золотой 0,5% — в промилле `600/250/100/45/5`
  из 1000.
- Пулы (только `isPublished`, `stockStatus = 'in_stock'`, не удалённые, **не `is_addon`**): серый — категория
  `reagents`, без комбо (`REAGENT_COMBO_SLUGS`, SKU `RRR`, `RRR1`, мини-комплекты), `priceRub ≤ 119`; зелёный — то же,
  `> 119`; синий — `tri-kisloti`, `mini-nabor`, `ovr-nabor`, `cvetnye-reaktivy`; фиолетовый — `mini-himichka`;
  золотой — `himichka-30`, `elektrohimichka`, `bolshoi-nabor-dlya-oge`.
- Пустой пул → ближайшая нижняя непустая редкость; нет нижних → ближайшая верхняя; пусто всё → `skipped`, заказ уходит
  без приза.
- Право на спин: выключатель `site_settings.roulette_enabled` включён в момент оплаты, заказ не YCP
  (`order.source !== 'ycp'`), база ≥ `GIFT_THRESHOLD_RUB` (2900, `api/src/lib/gift.ts`). База = Σ сумм строк
  (`lineTotalRub ?? unitPriceRub × quantity`) без `is_gift` и без товаров `is_addon` — то же правило, что
  `loadGift(…, subtotalRub − discountRub)`: после оптовых скидок, до промокода. Выбрал ли покупатель подарок — не важно.
- Один спин на заказ (PK `order_id`); выключение рулетки не отбирает выданные спины.
- Случайность — `crypto.randomInt`, ГСЧ внедряется параметром (`Rng`) для тестов.
- Автоспин: `pending` старше 15 минут, проверка раз в 60 с; возраст считается в SQL (`created_at timestamptz`).
- Цена приза в `productSnapshot.priceRub` — текущая `priceRub` на момент спина; строка приза — 0 ₽, в чек 54-ФЗ не
  попадает (`receipt.ts` уже отбрасывает `is_gift`).
- Тексты витрины — позиционирование 14+ (`shared/src/content/kidsPositioning.ts`; сторож
  `web/lib/kidsPositioning.guard.test.ts` сам сканирует `web/app`, `web/components`, `web/lib`). Возраст — только
  `AGE_FORMULA`. Копирайт: заголовок «Новогодняя рулетка: ещё один подарок к заказу», кнопка «Крутить», после остановки
  «Положим в посылку вместе с заказом», пусто — «Рулетка сегодня отдыхает», ссылка «Правила акции».
- Лента: 5–7 с (берём 6), `prefers-reduced-motion` — без прокрутки; от 360 px — 3 карточки в кадре; цвета рамок:
  серый, зелёный, синий, фиолетовый, золотой; токены `--color-lj-*`, шрифты `font-lj-*`.
- Страница правил — юридический текст: черновик, `noindex`, не в меню и не в `sitemap.xml`; вычитка владельцем до
  включения рулетки (WORKFLOW 1, правила 5, 8). Реквизиты не выдумывать; ИНН в репозиторий не класть (WORKFLOW 1, правило 10).
- Миграция — по WORKFLOW 6.2: только новая таблица и nullable/default-колонки, `IF NOT EXISTS`; метка времени
  `1790890000000` (`1790880000000` оставлена PR 1).
- `shared`: никаких runtime-импортов `./x.js` (Turbopack), только `import type`; новый модуль — подпуть в `exports`.
- web: `m.*` из `framer-motion/m` внутри `MotionRoot`; перед кодом Next — `web/AGENTS.md`.
- Перед PR: `npm run lint && npm run typecheck`, `npm run test -w web`, `npm run test -w shared`,
  `TEST_DATABASE_URL=<своя одноразовая БД> npm run test -w api`, `npx prettier --check .` в корне.
- Мёрж в `main` = прод — только по команде владельца. Рулетка выходит выключенной.
- Коммиты — на русском в стиле `git log` (`feat(roulette): …`), каждый:
  `git commit -m "<заголовок>" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"`; ниже «(+ Co-Authored-By)»
  означает эту вторую строку.

**Consumes from PR 1 (сверить имена с планом PR 1, если он появился):**

- `products.is_addon` → поле `Product.isAddon: boolean`.
- `MINI_KIT_COMPOSITIONS: Readonly<Record<string, readonly string[]>>` (слаг комплекта → слаги состава) — ожидается в
  `shared/src/types/miniKits.ts` (подпуть `@ximi4ka-shop/shared/types/miniKits`; там же `MINI_KITS`, `MINI_KIT_SLUGS`, `miniKitBySku`, `REAGENT_COMBO_SLUGS` — PR 1, Task 1).
- `REAGENT_COMBO_SLUGS: readonly string[]` — единый, из `@ximi4ka-shop/shared/types/miniKits` (PR 1 заменил им локальные
  копии в `worker.ts`, `prices-and-combos.ts`, `web/lib/allReagents.ts`).
- Раскрытие состава комплектов в карточке Telegram и таблице — **уже сделано в PR 1** (Task 7: по SKU через
  `miniKitBySku`, сигнатура `telegramCard(order, reagentNames)` не меняется). PR 2 его не дублирует.
- Товары `mini-nabor`, `ovr-nabor`, `cvetnye-reaktivy`, `mednaya-provoloka`, `rastvor-iodata-kaliya`; цена `tri-kisloti`.

## Review Focus

1. Заказ отменили (возврат) или админ вручную перевёл его дальше `paid`, пока спин `pending` → автоспин и кнопка не
   добавляют приз и не ставят СДЭК/`status:paid`; спин становится `skipped` (тест — Task 6).
2. Двойной клик, две вкладки или покупатель одновременно с автоспином → ровно одна строка приза, оба ответа одинаковы
   (тест — Task 6).
3. Перезагрузка страницы посреди анимации или возврат после автоспина → сразу карточка выигрыша, повторного запроса
   спина нет (тест — Task 10).
4. Рулетку выключили между оплатой и спином → спин всё равно выполняется (тест — Task 6).
5. Приз совпал с купленным товаром или с обычным подарком → в местах СДЭК один `productId`, строки СДЭК слиты, вес
   учтён (тест — Task 6).

---

### Task 1: Контракт рулетки в `shared`

**Files:**

- Create: `shared/src/types/roulette.ts`, `shared/src/types/roulette.test.ts`
- Modify: `shared/package.json` (`exports["./types/roulette"]`), `shared/src/types/order.ts` (`PublicOrderStatus`,
  `OrderItem`, `OrderItemSnapshot`), `shared/src/types/account.ts` (позиции `AccountOrderSummary.items`)

**Interfaces:**

- Produces (`@ximi4ka-shop/shared/types/roulette`):
  - `type RouletteTier = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary'`
  - `ROULETTE_TIERS: readonly RouletteTier[]` — от низшей к высшей
  - `ROULETTE_TIER_WEIGHTS: Readonly<Record<RouletteTier, number>>` (промилле), `ROULETTE_WEIGHT_TOTAL = 1000`
  - `ROULETTE_GREY_MAX_PRICE_RUB = 119`
  - `ROULETTE_RARE_SLUGS`, `ROULETTE_EPIC_SLUGS`, `ROULETTE_LEGENDARY_SLUGS: readonly string[]`
  - `ROULETTE_TIER_LABELS: Record<RouletteTier, string>` — «обычный», «необычный», «редкий», «эпический», «легендарный»
  - `ROULETTE_POOL_RULES: Record<RouletteTier, string>` — состав пулов словами для страницы правил
  - `ROULETTE_REEL_LENGTH = 50`, `ROULETTE_WIN_INDEX = 44`, `ROULETTE_AUTOSPIN_AFTER_MS = 15 * 60_000`
  - `interface RouletteReelCard { slug: string; name: string; imageUrl: string | null; collage?: string[]; tier: RouletteTier }`
  - `type SpinStatus = 'pending' | 'spun' | 'skipped'`, `type SpunBy = 'customer' | 'auto'`, `type GiftSource = 'threshold' | 'roulette'`
  - `interface PublicOrderSpin { status: SpinStatus; reel?: RouletteReelCard[]; winIndex?: number; prize?: RouletteReelCard; spunBy?: SpunBy }`
  - `PublicOrderStatus.spin?: PublicOrderSpin | null`; `OrderItem.giftSource?: GiftSource | null`;
    `OrderItemSnapshot.rouletteTier?: RouletteTier`; `AccountOrderSummary.items[].giftSource?: GiftSource | null`

- [ ] **Step 1: Write the failing test** `roulette.test.ts`

```ts
it('шансы 60/25/10/4,5/0,5 % в сумме дают 1000 промилле', () => {
  expect(ROULETTE_TIER_WEIGHTS).toEqual({
    common: 600,
    uncommon: 250,
    rare: 100,
    epic: 45,
    legendary: 5,
  })
  expect(Object.values(ROULETTE_TIER_WEIGHTS).reduce((a, b) => a + b, 0)).toBe(
    ROULETTE_WEIGHT_TOTAL,
  )
})
it('редкости — от низшей к высшей', () => {
  expect(ROULETTE_TIERS).toEqual(['common', 'uncommon', 'rare', 'epic', 'legendary'])
})
it('пулы фиксированных редкостей', () => {
  expect(ROULETTE_RARE_SLUGS).toEqual([
    'tri-kisloti',
    'mini-nabor',
    'ovr-nabor',
    'cvetnye-reaktivy',
  ])
  expect(ROULETTE_EPIC_SLUGS).toEqual(['mini-himichka'])
  expect(ROULETTE_LEGENDARY_SLUGS).toEqual([
    'himichka-30',
    'elektrohimichka',
    'bolshoi-nabor-dlya-oge',
  ])
})
it('лента 40–60 карточек, выигрыш ближе к концу', () => {
  expect(ROULETTE_REEL_LENGTH).toBeGreaterThanOrEqual(40)
  expect(ROULETTE_REEL_LENGTH).toBeLessThanOrEqual(60)
  expect(ROULETTE_WIN_INDEX).toBeGreaterThan(ROULETTE_REEL_LENGTH * 0.75)
  expect(ROULETTE_WIN_INDEX).toBeLessThan(ROULETTE_REEL_LENGTH - 3)
})
it('правила пулов без детского позиционирования', () => {
  for (const t of Object.values(ROULETTE_POOL_RULES))
    expect(findKidsPositioning(t, 'body')).toEqual([])
})
```

- [ ] **Step 2: Run** `cd shared && npx vitest run src/types/roulette.test.ts` — FAIL (модуля нет).
- [ ] **Step 3: Implement** константы и типы из Interfaces в `roulette.ts`; `import type` в `order.ts`/`account.ts`;
      подпуть в `shared/package.json`. Серый пул в `ROULETTE_POOL_RULES` упоминает порог через
      `ROULETTE_GREY_MAX_PRICE_RUB`, без цен отдельных реактивов.
- [ ] **Step 4: Run** `cd shared && npm test` — PASS (включая `tsc --noEmit`).
- [ ] **Step 5: Commit**

```bash
git add shared
git commit -m "feat(roulette): константы и типы рулетки в shared" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 2: Миграция, сущности, выключатель

**Files:**

- Create: `api/src/migrations/1790890000000-AddRoulette.ts`, `api/src/entities/OrderSpin.ts`,
  `api/src/entities/RouletteMigration.test.ts`
- Modify: `api/src/config/dataSource.ts` (`entities` += `OrderSpin`), `api/src/entities/OrderItem.ts`
  (`giftSource`), `api/src/entities/SiteSettings.ts` (`rouletteEnabled`), `api/src/routes/checkout.ts:377-390`
  (подарок пишет `giftSource: 'threshold'`), `api/src/routes/admin/settings.ts` (zod `rouletteEnabled:
z.boolean().optional()`), `api/src/routes/public/settings.ts` (`rouletteEnabled: s.rouletteEnabled`),
  `web/lib/adminApi.ts` (`rouletteEnabled: boolean`), `web/lib/api.ts` (`PublicSettings.rouletteEnabled?: boolean`),
  `web/components/admin/SettingsForm.tsx` (чекбокс рядом с химикоинами)
- Test: `api/src/routes/settings.test.ts`, `api/src/routes/checkout.test.ts`, `web/components/admin/SettingsForm.test.tsx`

**Interfaces:**

- Consumes: `SpinStatus`, `SpunBy`, `RouletteTier`, `RouletteReelCard`, `GiftSource` (Task 1).
- Produces: `OrderSpin` (`order_spins`): `orderId` (PK, FK `orders` ON DELETE CASCADE), `status: SpinStatus`
  (default `'pending'`), `tier: RouletteTier | null`, `prizeProductId: string | null` (FK `products` ON DELETE SET NULL),
  `reel: RouletteReelCard[] | null` (jsonb), `winIndex: number | null` (smallint), `spunBy: SpunBy | null`,
  `createdAt: Date` (timestamptz default now()), `spunAt: Date | null`; индекс `(status, created_at)`.
  `OrderItem.giftSource: GiftSource | null` (`gift_source varchar(16)`, NULL у платных строк, бэкфилл `'threshold'` для
  `is_gift`). `SiteSettings.rouletteEnabled: boolean` (`roulette_enabled boolean NOT NULL DEFAULT false`).

- [ ] **Step 1: Write the failing tests**
  - `RouletteMigration.test.ts`: таблица `order_spins` и колонки `order_items.gift_source`,
    `site_settings.roulette_enabled` есть; повторный `up()` не падает; `down()` → `up()` возвращает схему; бэкфилл:
    строка `is_gift = true` без `gift_source` после `up()` получает `'threshold'`.
  - `settings.test.ts`: `PATCH /api/admin/settings {rouletteEnabled:true}` → `data.rouletteEnabled === true`;
    `GET /api/public/settings` → `data.rouletteEnabled === true`; по умолчанию `false`; редактор без прав → 403 (как у
    `coinsEnabled`). Вернуть `false` в `afterEach`.
  - `checkout.test.ts`: заказ с подарком — строка подарка `giftSource === 'threshold'`, платные строки — `null`.
  - `SettingsForm.test.tsx`: чекбокс «Новогодняя рулетка» отражает `initial.rouletteEnabled`; сохранение отправляет
    `rouletteEnabled: true`.
- [ ] **Step 2: Run** `cd api && npx vitest run src/entities/RouletteMigration.test.ts src/routes/settings.test.ts src/routes/checkout.test.ts`
      и `cd web && npx vitest run components/admin/SettingsForm.test.tsx` — FAIL.
- [ ] **Step 3: Implement** миграцию `AddRoulette1790890000000` (образец стиля — `1790870000000-AddCoins.ts`,
      `IF NOT EXISTS`, CHECK статуса и `spun_by`), сущность, поля, проводку настроек. Подсказка в форме:
      «Спин только для оплаченных заказов от 2900 ₽; выключение не отбирает выданные спины».
- [ ] **Step 4: Run** те же команды — PASS.
- [ ] **Step 5: Commit**

```bash
git add api/src/migrations api/src/entities api/src/config/dataSource.ts api/src/routes web/lib web/components/admin
git commit -m "feat(roulette): таблица order_spins, gift_source у позиций, выключатель в настройках" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 3: Выбор редкости, приза и ленты (чистая логика)

**Files:**

- Create: `api/src/lib/roulette/pick.ts`, `api/src/lib/roulette/pick.test.ts`

**Interfaces:**

- Consumes: константы Task 1.
- Produces:
  - `type Rng = (maxExclusive: number) => number`; `const cryptoRng: Rng` (`randomInt` из `node:crypto`)
  - `interface RoulettePoolProduct { id: string; slug: string; name: string; sku: string | null; priceRub: number; imageUrl: string | null; collage?: string[] }`
  - `type RoulettePools = Record<RouletteTier, RoulettePoolProduct[]>`
  - `rollTier(rng: Rng): RouletteTier`
  - `resolveTier(rolled: RouletteTier, pools: RoulettePools): RouletteTier | null`
  - `toReelCard(p: RoulettePoolProduct, tier: RouletteTier): RouletteReelCard`
  - `pickPrize(pools: RoulettePools, rng?: Rng): { tier: RouletteTier; product: RoulettePoolProduct; reel: RouletteReelCard[]; winIndex: number } | null`

- [ ] **Step 1: Write the failing tests** (`mulberry32(seed)` в тесте → `seeded: Rng = (n) => Math.floor(next() * n)`)

```ts
it('распределение на 100 000 прогонов — в пределах 4σ', () => {
  const rng = seeded(20261130); const n = 100_000
  const counts = Object.fromEntries(ROULETTE_TIERS.map((t) => [t, 0]))
  for (let i = 0; i < n; i++) counts[rollTier(rng)]++
  for (const t of ROULETTE_TIERS) {
    const p = ROULETTE_TIER_WEIGHTS[t] / ROULETTE_WEIGHT_TOTAL
    expect(Math.abs(counts[t] / n - p)).toBeLessThanOrEqual(4 * Math.sqrt((p * (1 - p)) / n))
  }
})
it('границы: rng=0 → common, 599 → common, 600 → uncommon, 994 → epic, 995 → legendary', …)
it('пустой пул → ближайшая нижняя', () => expect(resolveTier('epic', pools({ common: 1, rare: 1 }))).toBe('rare'))
it('нижних нет → ближайшая верхняя', () => expect(resolveTier('common', pools({ epic: 1, legendary: 1 }))).toBe('epic'))
it('пусто всё → null', () => expect(pickPrize(pools({}), seeded(1))).toBeNull())
it('лента: длина ROULETTE_REEL_LENGTH, reel[winIndex] — приз, winIndex === ROULETTE_WIN_INDEX', …)
it('наполнители ленты — только из непустых пулов', …)  // pools({ common: 2 }) → все карточки tier 'common'
it('внутри пула — равновероятно (3 товара, 30 000 прогонов, 4σ)', …)
it('по умолчанию — crypto.randomInt', …)  // vi.mock('node:crypto', …) с шпионом randomInt; pickPrize(pools) вызывает его
```

- [ ] **Step 2: Run** `cd api && npx vitest run src/lib/roulette/pick.test.ts` — FAIL.
- [ ] **Step 3: Implement** `pick.ts`. `rollTier`: `r = rng(ROULETTE_WEIGHT_TOTAL)`, накопленная сумма по
      `ROULETTE_TIERS`. `resolveTier`: вниз по `ROULETTE_TIERS` от выпавшей, затем вверх. Наполнители: на каждую позицию
      ленты, кроме `ROULETTE_WIN_INDEX`, — `resolveTier(rollTier(rng))` и случайный товар пула.
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat(roulette): выбор редкости и приза на crypto.randomInt, лента для анимации` (+ строка Co-Authored-By).

### Task 4: Пулы из базы

**Files:**

- Create: `api/src/lib/roulette/pools.ts`, `api/src/lib/roulette/pools.test.ts`

**Interfaces:**

- Consumes: `RoulettePools`, `RoulettePoolProduct` (Task 3); `Product.isAddon`, `REAGENT_COMBO_SLUGS`,
  `MINI_KIT_COMPOSITIONS` (PR 1); `ALL_REAGENTS_SKU`, `ALL_REAGENTS_ONE_SKU` (`api/src/lib/notifications/format.ts`).
- Produces: `loadRoulettePools(em: EntityManager): Promise<RoulettePools>`.

- [ ] **Step 1: Write the failing tests** (реальная БД; товары через `seedProduct` из `lib/materials/testUtils.ts` +
      привязка к категории `reagents`)
  - реактив 119 ₽ → `common`, 120 ₽ → `uncommon`;
  - не попадают ни в один пул: неопубликованный, `out_of_stock`, `preorder`, удалённый (`deletedAt`), `isAddon = true`
    (даже в категории `reagents` за 50 ₽), `tri-kisloti`, SKU `RRR`/`RRR1`, `mini-nabor` в категории `reagents`, товар
    вне `reagents`;
  - `rare` = только опубликованные в наличии из `ROULETTE_RARE_SLUGS`; `epic`/`legendary` — так же;
  - `imageUrl` — картинка с наименьшим `sortOrder`; у комплекта без фото `collage` — до 4 картинок состава по
    `MINI_KIT_COMPOSITIONS`, у товара без фото и состава — `imageUrl: null`, `collage` нет.
- [ ] **Step 2: Run** `cd api && npx vitest run src/lib/roulette/pools.test.ts` — FAIL.
- [ ] **Step 3: Implement** `loadRoulettePools`: два запроса через `em` (реактивы категории `reagents` с исключениями
      `slug NOT IN (REAGENT_COMBO_SLUGS ∪ ROULETTE_RARE_SLUGS)` и `sku` не `RRR`/`RRR1`; фиксированные слаги), затем
      картинки одним запросом `ProductImage` по id. Фиксированные пулы фильтруются только по публикации, наличию,
      удалению и `isAddon`.
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat(roulette): пулы призов из каталога` (+ Co-Authored-By).

### Task 5: Спин при оплате придерживает СДЭК и `status:paid`

**Files:**

- Create: `api/src/lib/roulette/spins.ts`, `api/src/lib/roulette/lifecycle.test.ts`
- Modify: `api/src/lib/notifications/outbox.ts:77-105` (`writeOrderStatusEvent`), `api/src/lib/gift.ts`

**Interfaces:**

- Consumes: `OrderSpin`, `SiteSettings.rouletteEnabled` (Task 2); `GIFT_THRESHOLD_RUB`; `Product.isAddon` (PR 1).
- Produces:
  - `giftThresholdBaseRub(em: EntityManager, orderId: string): Promise<number>` (в `gift.ts`)
  - `createPendingSpinIfEligible(em: EntityManager, order: Order): Promise<boolean>` — `true`, если после вставки у
    заказа есть спин в статусе `pending` (значит, СДЭК и `status:paid` придержаны)
  - `releaseHeldOrder(em: EntityManager, order: Order): Promise<void>` — `enqueueCdekShipment` + `enqueueOrderEvent(…, 'status:paid')`

- [ ] **Step 1: Write the failing tests** (`saveOrderWithStatusEvent(order, 'pending')` после `status = 'paid'`,
      `vi.stubEnv('CDEK_ORDERS_ENABLED', 'true')`, рулетка включена, если не сказано иное)
  - 2900 ₽ (ровно) за товары, `cdek_pvz` → `order_spins.status === 'pending'`; нет строки `cdek_shipments`; нет
    `order_notifications` с `status:paid` (ни `sheets`, ни `telegram`); `metrika_conversions` и `material_grants` есть;
  - 2899 ₽ → спина нет, `cdek_shipments` и `status:paid` × 2 канала есть (как раньше);
  - 2850 ₽ товаров + строка добавки `isAddon` 200 ₽ → спина нет; строка подарка `is_gift` в базу не входит;
  - 3000 ₽ после оптовой скидки (`lineTotalRub`) при `subtotalRub` 3300 → база 3000;
  - подарок не выбран (строки `is_gift` нет), 3500 ₽ → спин есть;
  - рулетка выключена → спина нет; `source: 'ycp'` → спина нет;
  - повторный `paid → paid` — no-op, второй строки нет; `cancelled → paid` (оплата пришла после отмены) → спин есть;
  - уже `spun` спин и снова оплата после отмены → `createPendingSpinIfEligible` → `false`, события ставятся как обычно.
- [ ] **Step 2: Run** `cd api && npx vitest run src/lib/roulette/lifecycle.test.ts src/lib/notifications/outbox.test.ts` — FAIL.
- [ ] **Step 3: Implement.** `giftThresholdBaseRub` — SQL `SUM(COALESCE(oi.line_total_rub, oi.unit_price_rub *
oi.quantity))` по `order_items JOIN products` с `NOT oi.is_gift AND NOT p.is_addon`. Настройки читать через `em`.
      Вставка — `orIgnore()`, затем перечитать статус. В `writeOrderStatusEvent`:

```ts
const becamePaid = order.status === 'paid' && previousStatus !== 'paid'
const heldForSpin = becamePaid && (await createPendingSpinIfEligible(em, order))
// key === 'status:paid' при heldForSpin не ставится; enqueueCdekShipment — только если !heldForSpin;
// enqueueMetrikaConversion и grantMaterialsForOrder — как раньше.
```

- [ ] **Step 4: Run** те же файлы + `src/routes/tbank-webhook.test.ts src/routes/yandex-pay-webhook.test.ts
src/routes/cloudpayments-webhook.test.ts src/lib/payments` — PASS (порог в старых тестах не достигается или
      рулетка выключена по умолчанию).
- [ ] **Step 5: Commit** `feat(roulette): спин при оплате придерживает СДЭК и карточку заказа` (+ Co-Authored-By).

### Task 6: Выполнение спина

**Files:**

- Modify: `api/src/lib/roulette/spins.ts`, `api/src/lib/cdek/orderInput.ts`
- Test: `api/src/lib/roulette/spin.test.ts`, `api/src/lib/cdek/orderInput.test.ts`

**Interfaces:**

- Consumes: `pickPrize`, `Rng`, `cryptoRng` (Task 3); `loadRoulettePools` (Task 4); `releaseHeldOrder` (Task 5);
  `grantMaterialsForOrder` (`lib/materials/grants.ts`); `packCart` (`lib/shipping/pack.ts`).
- Produces:
  - `packOrderItems(em: EntityManager, items: Pick<OrderItem, 'productId' | 'quantity'>[]): Promise<ShippingPackage[]>`
    в `orderInput.ts` — строки одного `productId` суммируются (как `withGiftUnit` в чекауте); фолбэк
    `loadShipmentInput` переходит на него
  - `performSpin(orderId: string, spunBy: SpunBy, rng?: Rng): Promise<PublicOrderSpin | null>` — `null`, если спина нет
  - `toPublicSpin(spin: OrderSpin): PublicOrderSpin` — у `pending` только `{ status }`

- [ ] **Step 1: Write the failing tests** (заказ ≥ 2900 ₽ доведён до `pending`-спина через `saveOrderWithStatusEvent`;
      ГСЧ `seeded`; пулы — несколько товаров)
  - `pending` → `spun`, `spunBy`, `spunAt`, `tier`, `prizeProductId`, `reel.length === 50`, `winIndex === 44`,
    `reel[44].slug === prize.slug`;
  - строка приза: `isGift true`, `giftSource 'roulette'`, `quantity 1`, `unitPriceRub 0`, `lineTotalRub 0`,
    `productSnapshot.priceRub` = текущая цена, `productSnapshot.rouletteTier` = редкость; `totalRub` заказа не изменился;
  - после спина — строка `cdek_shipments` и `status:paid` в `sheets` и `telegram`; для `cdek_manual_cis` — только
    `status:paid`;
  - `deliveryAddress.packages` пересчитаны: приз-набор с `shipBoxes` добавляет место; приз = купленный реактив →
    в `packOrderItems` один `productId` с `quantity + 1` (Review Focus 5); `loadShipmentInput` сливает строки;
  - повторный `performSpin` → тот же `reel`/`prize`, вторая строка не появляется;
  - `Promise.all([performSpin(id,'customer'), performSpin(id,'auto')])` → одна строка приза, ответы равны
    (Review Focus 2);
  - все пулы пусты → `skipped`, строки нет, `cdek_shipments` и `status:paid` поставлены;
  - заказ `cancelled` (или `shipped`) при `pending`-спине → `skipped`, строки нет, СДЭК и `status:paid` не поставлены
    (Review Focus 1);
  - рулетку выключили после оплаты → спин выполняется (Review Focus 4);
  - у приза есть учебный материал → `material_grants` выдан;
  - `orderInput.test.ts`: `packOrderItems` с двумя строками одного товара даёт тот же результат, что одна строка с
    суммой.
- [ ] **Step 2: Run** `cd api && npx vitest run src/lib/roulette/spin.test.ts src/lib/cdek/orderInput.test.ts` — FAIL.
- [ ] **Step 3: Implement** `performSpin`: `AppDataSource.transaction`; спин —
      `findOne({ where: { orderId }, lock: { mode: 'pessimistic_write' } })`; не `pending` → `toPublicSpin`; заказ с
      `items` под той же транзакцией; `status !== 'paid'` → `skipped` без событий; иначе `loadRoulettePools` →
      `pickPrize`; `null` → `skipped` + `releaseHeldOrder`; иначе строка приза, `em.update(Order, id, { deliveryAddress:
{ ...order.deliveryAddress, packages } })` (только эта колонка), запись спина, `grantMaterialsForOrder`,
      `releaseHeldOrder`.
- [ ] **Step 4: Run** — PASS; плюс `npx vitest run src/lib/cdek` — PASS.
- [ ] **Step 5: Commit** `feat(roulette): спин под блокировкой — приз в заказе, места СДЭК, затем СДЭК и карточка` (+ Co-Authored-By).

### Task 7: Публичные эндпоинты спина

**Files:**

- Modify: `api/src/routes/public/orders.ts`
- Test: `api/src/routes/public/orderSpin.test.ts`

**Interfaces:**

- Consumes: `performSpin`, `toPublicSpin` (Task 6); `tokenMatches`, `rateLimit` (тот же файл).
- Produces:
  - `POST /api/public/orders/:number/spin?t=<publicToken>` → `200 { data: PublicOrderSpin }`; неверный/пустой `t`,
    нет заказа или нет спина → `404` (`order_not_found` / `spin_not_found`); `rateLimit({ limit: 30, windowMs: 60_000 })`
  - `GET /:number/status` с верным `t` добавляет `spin: PublicOrderSpin | null`; без `t` ключа `spin` нет
  - `publicSpinFor(orderId: string): Promise<PublicOrderSpin | null>`

- [ ] **Step 1: Write the failing tests**
  - `POST` без `t`, с чужим `t`, с `t` другой длины/многобайтным → 404, спин остаётся `pending`;
  - заказ без спина (ниже порога) → 404 `spin_not_found`;
  - верный `t` → 200, `data.status === 'spun'`, `data.spunBy === 'customer'`, `data.reel.length === 50`,
    `data.winIndex === 44`, `data.prize.tier` задан; повтор → тело совпадает (`toEqual`);
  - `GET status?t=` до спина → `spin: { status: 'pending' }`; после → `spin.status 'spun'`, `prize`; без `t` →
    `expect(body.data).not.toHaveProperty('spin')`; неоплаченный заказ с `t` → `spin: null`.
- [ ] **Step 2: Run** `cd api && npx vitest run src/routes/public/orderSpin.test.ts` — FAIL.
- [ ] **Step 3: Implement** маршрут и поле статуса (секрет — тем же `tokenMatches`, ответ отказа один и тот же 404).
- [ ] **Step 4: Run** — PASS; `npx vitest run src/routes/public src/routes/abuse-protection.test.ts` — PASS.
- [ ] **Step 5: Commit** `feat(roulette): POST /orders/:number/spin и спин в статусе заказа` (+ Co-Authored-By).

### Task 8: Автоспин

**Files:**

- Create: `api/src/lib/roulette/autoSpin.ts`, `api/src/lib/roulette/autoSpin.test.ts`
- Modify: `api/src/index.ts`

**Interfaces:**

- Consumes: `performSpin` (Task 6); `skipWhileRunning` (`lib/payments/reconcile.ts`); `ROULETTE_AUTOSPIN_AFTER_MS`.
- Produces: `ROULETTE_AUTOSPIN_INTERVAL_MS = 60_000`;
  `autoSpinDueOrders(spin: typeof performSpin = performSpin): Promise<{ spun: number; failed: number }>`;
  `startRouletteAutoSpinJob(): NodeJS.Timeout`.

- [ ] **Step 1: Write the failing tests** — возраст задаётся `UPDATE order_spins SET created_at = now() - interval '16
minutes'`: старше 15 минут → `spun`, `spunBy 'auto'`, `spun === 1`; 14 минут → остаётся `pending`; `spun`/`skipped`
      не трогаются; переданный `spin`, падающий на первом заказе, не мешает второму: `spun === 1`, `failed === 1`.
- [ ] **Step 2: Run** `cd api && npx vitest run src/lib/roulette/autoSpin.test.ts` — FAIL.
- [ ] **Step 3: Implement.** Отдельный таймер, не внутри `startReconciliationJob` (тот не запускается без ключей
      провайдеров); `timer.unref()`; ошибки — `console.error` с номером заказа. В `index.ts` запуск без условий, с
      логом `roulette auto-spin job started`.
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat(roulette): автоспин через 15 минут` (+ Co-Authored-By).

### Task 9: Приз и комплекты в Telegram, таблице, админке и кабинете

**Files:**

- Modify: `api/src/lib/notifications/format.ts` (`NotifiableOrder.items[]`, `itemLine`, `telegramCard`),
  `api/src/lib/account/orders.ts:154-161`,
  `web/app/[locale]/(public)/account/_components/OrderDetails.tsx:60`, `web/app/admin/(authed)/orders/[id]/page.tsx:91`
- Create: `web/lib/giftLabel.ts`, `web/lib/giftLabel.test.ts`
- Test: `api/src/lib/notifications/format.test.ts`, `api/src/routes/account-profile.test.ts`, `web/app/[locale]/(public)/account/_components/OrderDetails.test.tsx`

**Interfaces:**

- Consumes: `GiftSource`, `ROULETTE_TIER_LABELS`, `OrderItemSnapshot.rouletteTier` (Task 1); `miniKitBySku` (PR 1, раскрытие состава).
- Produces:
  - `NotifiableOrder.items[]` += `productId?: string`, `giftSource?: GiftSource | null`, `productSnapshot.rouletteTier?`
  - `giftLabel(item: { isGift?: boolean; giftSource?: GiftSource | null }): string | null` (web)

- [ ] **Step 1: Write the failing tests**
  - `format.test.ts`: строка приза — ровно `🎰 приз рулетки (редкий): Мини-набор · MN-1`; обычный подарок —
    по-прежнему `… · 🎁 подарок`; обе строки в конце списка, приз отдельной строкой; в `sheetRow` — то же; выигранный
    комплект (`giftSource: 'roulette'`, SKU `MINI26`) раскрыт составом так же, как купленный (раскрытие — из PR 1).
  - `account-profile.test.ts`: позиция приза в `/api/account/orders` содержит `giftSource: 'roulette'`.
  - `giftLabel.test.ts`: `roulette` → `🎰 приз рулетки`; `isGift` без источника или `threshold` → `🎁 подарок`;
    платная → `null`. `OrderDetails.test.tsx`: позиция приза показывает «🎰 приз рулетки» вместо суммы.
- [ ] **Step 2: Run** `cd api && npx vitest run src/lib/notifications src/routes/account-profile.test.ts`;
      `cd web && npx vitest run lib/giftLabel.test.ts "app/[locale]/(public)/account"` — FAIL.
- [ ] **Step 3: Implement.** `itemLine`: при `giftSource === 'roulette'` — `` `🎰 приз рулетки (${label}): ${name}` `` + ` · ${sku}`, если есть. Раскрытие комплектов не трогать — оно из PR 1 и
      работает по SKU для любой строки, включая приз. Админка и кабинет — через `giftLabel`.
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Commit** `feat(roulette): приз рулетки и состав комплектов в карточке, таблице, админке и кабинете` (+ Co-Authored-By).

### Task 10: Лента рулетки на странице заказа

**Files:**

- Create: `web/lib/roulette.ts`, `web/lib/roulette.test.ts`,
  `web/app/[locale]/(public)/order/[number]/_components/RouletteBlock.tsx`,
  `web/app/[locale]/(public)/order/[number]/_components/RouletteBlock.test.tsx`
- Modify: `web/lib/api.ts` (`spinOrder`), `web/app/[locale]/(public)/order/[number]/_components/OrderStatusView.tsx`
- Test: `web/app/[locale]/(public)/order/[number]/_components/OrderStatusView.test.tsx`

**Interfaces:**

- Consumes: `PublicOrderSpin`, `RouletteReelCard`, `ROULETTE_TIER_LABELS`, `ROULETTE_TIER_WEIGHTS` (Task 1); API Task 7.
- Produces:
  - `spinOrder(orderNumber: string, token: string): Promise<PublicOrderSpin>` — `POST …/spin?t=`, `cache: 'no-store'`
  - `ROULETTE_SPIN_DURATION_S = 6`; `ROULETTE_TIER_FRAME: Record<RouletteTier, string>` (классы рамок);
    `reelTargetX(winIndex: number, cardPx: number, gapPx: number, viewportPx: number): number`;
    `formatOddsPercent(perMille: number): string`
  - `RouletteBlock({ orderNumber, token, spin, onSpun }: { orderNumber: string; token: string; spin: PublicOrderSpin; onSpun: () => void })`
  - `RULES_PATH = '/ruletka-pravila'`

- [ ] **Step 1: Write the failing tests**
  - `roulette.test.ts`: `reelTargetX(44, 100, 8, 324) === -4640` (центр карточки 44 под указателем);
    `formatOddsPercent(45) === '4,5 %'`, `(5) === '0,5 %'`, `(600) === '60 %'`.
  - `RouletteBlock.test.tsx` (`vi.mock('@/lib/api')`, `vi.mock('framer-motion', …)` для `useReducedMotion`, фейковые таймеры):
    - `pending` → заголовок «Новогодняя рулетка: ещё один подарок к заказу», кнопка «Крутить», ссылка «Правила акции»
      с `href` `/ruletka-pravila`;
    - клик → `spinOrder('XM-1', 'tok')` один раз, кнопка `disabled`; до `6 s` приза нет; после
      `vi.advanceTimersByTime(6_500)` — имя приза, «легендарный», «Положим в посылку вместе с заказом»; `onSpun` вызван
      после показа;
    - `useReducedMotion() → true` → приз сразу после ответа, без таймера;
    - `spin.status === 'spun'` → сразу карточка выигрыша, кнопки нет, `spinOrder` не вызывается (Review Focus 3);
    - `skipped` → «Рулетка сегодня отдыхает»;
    - `spinOrder` отклонён → «Не получилось — попробуйте ещё раз», кнопка снова активна;
    - карточка без `imageUrl` с `collage` → 4 картинки; без обоих → иконка колбы (`FlaskConical`, `aria-hidden`).
  - `OrderStatusView.test.tsx`: блок есть только при `order.spin` (оплачен + спин); у `pending`-оплаты и без `t` —
    нет; после `onSpun` статус перезапрашивается (`getOrderStatus` вызван второй раз).
- [ ] **Step 2: Run** `cd web && npx vitest run lib/roulette.test.ts "app/[locale]/(public)/order"` — FAIL.
- [ ] **Step 3: Implement.** Лента — `m.div` (`import * as m from 'framer-motion/m'`) внутри `MotionRoot`,
      `animate={{ x: reelTargetX(...) }}`, `transition={{ duration: ROULETTE_SPIN_DURATION_S, ease: EASE_SMOOTH }}`;
      показ приза — по `onAnimationComplete` или запасному таймеру `ROULETTE_SPIN_DURATION_S * 1000 + 300`, что раньше.
      Ширина карточки — треть видимой ленты на мобильном (`ResizeObserver` на контейнере), указатель по центру.
      Пока идёт анимация, новые пропсы `spin` не сбрасывают состояние. До нажатия лента — заглушки рамок редкостей с
      иконкой колбы. Блок ставится в `OrderStatusView` под заголовком об оплате, только при `token && order.spin`.
- [ ] **Step 4: Run** — PASS; `npx vitest run lib/kidsPositioning.guard.test.ts` — PASS.
- [ ] **Step 5: Commit** `feat(roulette): лента рулетки на странице заказа` (+ Co-Authored-By).

### Task 11: Страница правил акции (черновик)

**Files:**

- Create: `web/app/[locale]/(public)/ruletka-pravila/page.tsx`, `web/app/[locale]/(public)/ruletka-pravila/page.test.tsx`
- Test: `web/app/sitemap.test.ts` (если есть, иначе в `page.test.tsx` — импорт `sitemap()`)

**Interfaces:**

- Consumes: `ROULETTE_TIERS`, `ROULETTE_TIER_WEIGHTS`, `ROULETTE_TIER_LABELS`, `ROULETTE_POOL_RULES`,
  `ROULETTE_GREY_MAX_PRICE_RUB` (Task 1); `formatOddsPercent` (Task 10); `AGE_FORMULA`; `getPublicSettings`,
  `buildMetadata`. Образец — `web/app/[locale]/(public)/himikoiny/page.tsx` (ISR 60 с, `notFound()` при выключенной
  программе, `robots: { index: false, follow: false }`).
- Produces: страница `/ruletka-pravila`.

- [ ] **Step 1: Write the failing tests** (`page.test.tsx`, `getPublicSettings` замокан)
  - `rouletteEnabled: false` → `notFound()`;
  - `generateMetadata` → `robots: { index: false, follow: false }`;
  - текст содержит каждую долю `formatOddsPercent(ROULETTE_TIER_WEIGHTS[t])` с подписью редкости, «119 ₽» из константы,
    `AGE_FORMULA` дословно, «Купить в 1 клик», «один спин», «денежной замены нет», ссылку на `/oferta`;
  - `sitemap()` не содержит `/ruletka-pravila`.
- [ ] **Step 2: Run** `cd web && npx vitest run "app/[locale]/(public)/ruletka-pravila"` — FAIL.
- [ ] **Step 3: Implement** разделы: организатор, сроки, кто участвует, как проходит спин, шансы и призы (таблица из
      констант), выдача приза, возраст. Организатор — «Индивидуальный предприниматель Аистов Василий Андреевич», реквизиты —
      ссылкой «в публичной оферте» (`/oferta`); ИНН и ОГРНИП в код не переносить. Сроки: с даты включения до
      `ROULETTE_END_DATE_LABEL = '31 января 2027 года'` (константа в файле страницы; в комментарии и в PR — «дата — черновик,
      уточнить у владельца»). Меню и футер не трогать.
- [ ] **Step 4: Run** — PASS; `npx vitest run lib/kidsPositioning.guard.test.ts` — PASS.
- [ ] **Step 5: Commit** `feat(roulette): черновик страницы правил акции (noindex, на вычитку владельцу)` (+ Co-Authored-By).

### Task 12: Проверки, заметка о миграции, ревью, PR

**Files:**

- Modify: `deploy/README.md` (раздел «Рулетка: миграция `AddRoulette1790890000000`» по образцу «Блог: поля автора»)

- [ ] **Step 1:** Раздел в `deploy/README.md`: SQL проверки владельцев `orders`, `order_items`, `site_settings`
      (`SELECT tablename, tableowner FROM pg_tables WHERE tablename IN (…)`), что делать при `supabase_admin` (ALTER от
      superuser до мёржа — те же `CREATE TABLE IF NOT EXISTS`/`ADD COLUMN IF NOT EXISTS`, что в миграции), проверка
      после выкатки (`\d order_spins`, `roulette_enabled = false`).
- [ ] **Step 2: Run** в корне `npm run lint && npm run typecheck && npm run test -w shared && npm run test -w web &&
TEST_DATABASE_URL=<своя БД> npm run test -w api && npx prettier --check .` — всё зелёное, вывод сохранить для PR.
- [ ] **Step 3:** Независимое ревью (WORKFLOW 6.1, шаг 6): code-reviewer и security-reviewer отдельными проходами по
      диффу (секрет `t`, гонки спина, перекрут, порядок событий). Найденное исправить с тестом.
- [ ] **Step 4: Commit** `docs(deploy): миграция рулетки и проверка владельцев таблиц` (+ Co-Authored-By).
- [ ] **Step 5:** PR (base `main`, после мёржа PR 1) с разделами Что / Зачем / Как проверено / Что не вошло / Что сделать
      владельцу: проверить владельцев таблиц до мёржа; вычитать страницу правил (организатор, дата окончания
      31.01.2027, нужна ли уведомительная процедура для стимулирующей акции); решить про заказы, вручную отмеченные
      оплаченными в админке (они тоже получают спин); включить рулетку в админке после вычитки. Мёрж — только по команде
      владельца.
