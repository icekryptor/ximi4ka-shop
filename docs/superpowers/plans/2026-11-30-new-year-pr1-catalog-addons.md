# Новогодний PR 1: каталог (мини-комплекты, новые реактивы) и открытка/упаковка — план

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** завести медную проволоку, раствор иодата калия, три мини-комплекта и цену «Трёх кислот», а в корзину добавить открытку (+50 ₽, с текстом) и подарочную упаковку (+200 ₽) как скрытые служебные товары.

**Architecture:** состав мини-комплектов и слаги добавок — константы в двух новых подпутях `shared` (их же возьмёт рулетка из PR 2). Добавки — обычные товары с флагом `products.is_addon`: публичный API их не отдаёт, `loadCart` отделяет их от товаров, поэтому пороги, промокод, кэшбек и опт считаются только по товарам, а в заказ добавки ложатся обычными строками. Товары заводит идемпотентный сид, запускает его владелец.

**Tech Stack:** api — Express, TypeORM, Postgres, zod, Vitest + supertest; web — Next 16, React 19, Tailwind 4, Vitest + jsdom; shared — TS-модули без сборки.

**Spec:** `docs/superpowers/specs/2026-11-30-new-year-roulette-design.md`, разделы «1. Каталог: новые товары и комплекты» и «2. Открытка и подарочная упаковка». Раздел 3 (рулетка) — отдельный план, сюда не входит.

## Global Constraints

- Перед работой: `CLAUDE.md`, `docs/seo/WORKFLOW.md` (разделы 1, 6.1–6.4), `web/AGENTS.md`. Ветка от свежего `origin/main`: `claude/new-year-catalog-addons`. Мёрж, прод и прод-БД — только по команде владельца.
- Слаги, артикулы, цены (проверено: в `api/data/*`, `api/src`, `web/` таких слагов и SKU нет):

  | slug                            | name                 | SKU        | ₽       | категория     | is_addon |
  | ------------------------------- | -------------------- | ---------- | ------- | ------------- | -------- |
  | `mednaya-provoloka`             | Медная проволока     | `CUWIRE`   | 69      | `reagents`    | false    |
  | `rastvor-iodata-kaliya`         | Раствор иодата калия | `KIO3-SOL` | 209     | `reagents`    | false    |
  | `mini-nabor`                    | Мини-набор           | `MINI26`   | 555     | `reagents`    | false    |
  | `ovr-nabor`                     | ОВР-набор            | `OVR26`    | 666     | `reagents`    | false    |
  | `cvetnye-reaktivy`              | Цветные реактивы     | `CVET26`   | 777     | `reagents`    | false    |
  | `tri-kisloti` (есть, SKU `HHH`) | —                    | —          | **555** | без изменений | false    |
  | `otkrytka`                      | Открытка             | `CARD26`   | 50      | нет           | **true** |
  | `podarochnaya-upakovka`         | Подарочная упаковка  | `WRAP26`   | 200     | нет           | **true** |

- Состав комплектов — дословно из спеки (слаги компонентов: `nabor-dlya-elektroliza`, `hlorid-olova-ii`, `mednaya-provoloka`, `gidrosulfat-natriya`; `permanganat-kaliya`, `dihromat-kaliya`, `perekis-vodoroda`, `iodid-kaliya`, `rastvor-iodata-kaliya`, `tiosulfat-natriya`; `sulfat-medi-ii`, `sulfat-zheleza-ii`, `dihromat-kaliya`, `sulfat-kobalta`, `nitrat-nikelya`, `gidroksid-natriya`). Состав «Трёх кислот» в репозитории не записан (описание в `tilda-catalog.json` пустое) — `components: null`, не выдумывать (WORKFLOW, правило 4).
- Текст открытки: `GIFT_MESSAGE_MAX = 300` кодовых точек; обрезка пробелов, без HTML-тегов и управляющих символов (перевод строки остаётся); пустой текст → `null`; без открытки в заказе текст не сохраняется.
- Деньги: добавки **не** входят в порог подарка 2900 ₽, порог бесплатной доставки, тариф ЕАЭС, базу промокода и кэшбека; опт на них не действует. В `orders.subtotal_rub` и `total_rub` добавки **входят** (строки заказа, «Товары + Доставка = Итого» в таблице). Надбавка CloudPayments — от суммы с добавками.
- Чекаут: добавка только из `GIFT_ADDON_SLUGS`, количество ровно 1 (после слияния дублей) → иначе `400 addon_invalid`; корзина только из добавок → `400 addons_only`.
- Коробки и вес (решение сборщика, владелец сверит в PR): открытка 20 г, упаковка 150 г, `shipBoxes: []`, `looseUnits: 1` (0 не пропустит схема админки `looseUnits.min(1)`); проволока — вес как у `gidrosulfat-natriya`, раствор — как у `gidroksid-natriya` (65 мл); комплекты — сумма весов состава (`null` → `DEFAULT_ITEM_WEIGHT_G`), `looseUnits` = сумма `looseUnits` состава, `shipBoxes: []` (как у `tri-kisloti`, у которого `looseUnits: 3`), `minBox` — наибольший из состава или `null`. Цена доставки для покупателя считается по местам **без** добавок (как с подарком сейчас), в `deliveryAddress.packages` добавки есть.
- Оптовые проценты: `api/src/lib/pricing/wholesale.ts` и `web/lib/wholesale.ts` **не трогаем**. `tri-kisloti` там не исключён (категория `reagents` → процент от 5 шт), и комплекты ведут себя так же. Если владелец решит иначе — одна проверка в `isPercentEligible` в обоих зеркалах.
- `shared`: каждый новый модуль — один файл подпути, без runtime-импорта соседей (`./x.js`), с записью в `shared/package.json` → `exports`. После правок открыть `/cart` и `/checkout` в dev-сервере (Turbopack).
- Миграция одна: `api/src/migrations/1790880000000-AddGiftAddons.ts` (`products.is_addon boolean NOT NULL DEFAULT false`, `orders.gift_message text NULL`, `IF NOT EXISTS`). PR 2 (рулетка) берёт метки времени позже `1790880000000`.
- Тексты на витрине и в сиде — 14+: без «для детей», «ребёнок», «игрушка» и т. п. (`shared/src/content/kidsPositioning.ts`; UI проверяет `web/lib/kidsPositioning.guard.test.ts`).
- Новые товары создаются неопубликованными; `--publish` публикует (так владелец и запустит, спека требует `isPublished: true`). SEO-тексты карточек (6.3) — не в этом PR, см. «Что не вошло».
- Тесты api — только на своей БД: `TEST_DATABASE_URL=postgres://…/ximi4ka_pr1_<ник> npm run test -w api -- <файл>`. Коммиты на русском в стиле `git log` (`feat(catalog): …`), последняя строка — `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Корзина «на грани порога»:** товары 2800 ₽ + упаковка 200 ₽ — подарка нет, доставка платная, кэшбек и промокод от 2800 ₽, а витрина показывает ту же сумму, что сервер (тесты в задачах 6 и 11).
2. **Промокод + добавки + неровная партия:** сумма чека Т-Кассы и корзины Яндекса = `totalRub × 100`, строки добавок без скидки (задача 5, задача 6 — через Init).
3. **Устаревший выбор в localStorage:** покупатель отметил открытку, владелец снял её с публикации или она кончилась — блок и строка пропадают, чекаут не шлёт старый id и не получает 409 (задача 10).
4. **Текст открытки с HTML, эмодзи, переносами, > 300 символов:** в базе чистый текст ≤ 300, в Telegram экранирован и карточка не вылезает за 4096 (задачи 6, 7).
5. **Добавка в обход корзины:** `/product/otkrytka`, каталог, категории, поиск, YML/Turbo/sitemap/llms.txt (все берут `/api/public/products`), YCP — её нет; две строки открытки или количество 2 → 400 (задачи 3, 4).

---

### Task 1: Общие константы — мини-комплекты и добавки

**Files:**

- Create: `shared/src/types/miniKits.ts`, `shared/src/types/miniKits.test.ts`
- Create: `shared/src/types/giftAddons.ts`, `shared/src/types/giftAddons.test.ts`
- Modify: `shared/package.json` (`exports`: `./types/miniKits`, `./types/giftAddons`)
- Modify: `web/lib/allReagents.ts:24` (локальный `REAGENT_COMBO_SLUGS` → импорт), `api/src/lib/notifications/worker.ts:142-144`, `api/src/seeds/_lib/prices-and-combos.ts:49-50`
- Test: `web/lib/allReagents.test.ts`

**Interfaces:**

- Produces (`@ximi4ka-shop/shared/types/miniKits`):
  - `interface MiniKitComponent { slug: string; name: string }`
  - `interface MiniKit { slug: string; sku: string; name: string; priceRub: number; components: readonly MiniKitComponent[] | null }`
  - `const MINI_KITS: readonly MiniKit[]` — порядок: `tri-kisloti`/`HHH`/555/`null`, `mini-nabor`, `ovr-nabor`, `cvetnye-reaktivy` (значения — Global Constraints; `name` компонента — краткое имя для сборщика, напр. «Хлорид олова (II)»)
  - `const MINI_KIT_SLUGS: readonly string[]`, `const REAGENT_COMBO_SLUGS: readonly string[]` (= все четыре; рулетка исключает их из серого/зелёного пулов)
  - `function miniKitBySku(sku: string | null | undefined): MiniKit | null`
  - `const MINI_KIT_COMPOSITIONS: Readonly<Record<string, readonly string[]>>` — слаг комплекта → слаги состава, только комплекты с известным составом (без `tri-kisloti`); форма, которую ждёт план PR 2 (там подпуть назван `types/kits` — сверить при исполнении PR 2)
- Produces (`@ximi4ka-shop/shared/types/giftAddons`):
  - `const GIFT_CARD_SLUG = 'otkrytka'`, `const GIFT_WRAP_SLUG = 'podarochnaya-upakovka'`, `const GIFT_ADDON_SLUGS: readonly string[]` (в этом порядке)
  - `const GIFT_MESSAGE_MAX = 300`
  - `interface GiftAddon { id: string; slug: string; name: string; priceRub: number }`
  - `function normalizeGiftMessage(raw: string): string`

- [ ] **Step 1: Write the failing tests**

```ts
// miniKits.test.ts
it('четыре комплекта, цены из спеки, состав трёх новых', () => {
  expect(MINI_KITS.map((k) => [k.slug, k.priceRub])).toEqual([
    ['tri-kisloti', 555],
    ['mini-nabor', 555],
    ['ovr-nabor', 666],
    ['cvetnye-reaktivy', 777],
  ])
  expect(MINI_KITS.find((k) => k.slug === 'ovr-nabor')!.components!.map((c) => c.slug)).toEqual([
    'permanganat-kaliya',
    'dihromat-kaliya',
    'perekis-vodoroda',
    'iodid-kaliya',
    'rastvor-iodata-kaliya',
    'tiosulfat-natriya',
  ])
  expect(MINI_KITS.find((k) => k.slug === 'tri-kisloti')!.components).toBeNull()
  expect(REAGENT_COMBO_SLUGS).toEqual(MINI_KIT_SLUGS)
  expect(Object.keys(MINI_KIT_COMPOSITIONS)).toEqual([
    'mini-nabor',
    'ovr-nabor',
    'cvetnye-reaktivy',
  ])
})
it('miniKitBySku: OVR26 → ОВР-набор, неизвестный и null → null', () => {
  /* … */
})
it('тексты без запрещённого для 14+', () => {
  for (const k of MINI_KITS)
    expect(
      findKidsPositioning([k.name, ...(k.components ?? []).map((c) => c.name)].join(' ')),
    ).toEqual([])
})

// giftAddons.test.ts
it.each([
  ['  <b>С Новым</b> годом!  ', 'С Новым годом!'],
  ['Строка 1\nСтрока 2', 'Строка 1\nСтрока 2'],
  ['a\u0000b', 'ab'],
  ['', ''],
])('normalizeGiftMessage(%j) → %j', (raw, clean) => expect(normalizeGiftMessage(raw)).toBe(clean))
it('режет до 300 кодовых точек и не рвёт эмодзи', () => {
  expect(Array.from(normalizeGiftMessage('🎄'.repeat(301)))).toHaveLength(300)
})
```

`allReagents.test.ts`: `withAllReagentsContents(blocks, [ {slug:'mini-nabor',…}, {slug:'sulfat-medi-ii',…} ])` — в списке только сульфат меди.

- [ ] **Step 2: Run to verify they fail**

Run: `npm run test -w shared -- src/types/miniKits.test.ts src/types/giftAddons.test.ts && npm run test -w web -- lib/allReagents.test.ts`
Expected: FAIL — модулей нет; `mini-nabor` попадает в состав.

- [ ] **Step 3: Implement both modules and switch the three copies of `REAGENT_COMBO_SLUGS` to the shared import**

`normalizeGiftMessage`: `\r\n → \n`, убрать `<[^>]*>`, управляющие символы кроме `\n`, одинокие суррогаты; `trim`; `Array.from(…).slice(0, GIFT_MESSAGE_MAX).join('').trim()`. В тесте shared импорт `findKidsPositioning` из `../content/kidsPositioning.js` допустим (тесты не собирает Turbopack), в самом модуле — нет.

- [ ] **Step 4: Run to verify they pass**

Run: та же команда + `npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add shared/ web/lib/allReagents.ts web/lib/allReagents.test.ts api/src/lib/notifications/worker.ts api/src/seeds/_lib/prices-and-combos.ts
git commit -m "feat(catalog): состав мини-комплектов и слаги открытки и упаковки в shared

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Миграция `AddGiftAddons` и поля сущностей

**Files:**

- Create: `api/src/migrations/1790880000000-AddGiftAddons.ts`
- Create: `api/src/entities/GiftAddonsMigration.test.ts` (образец — `ProductCategorySeoBlocksMigration.test.ts`)
- Modify: `api/src/entities/Product.ts:88-91` (после `ycpEnabled`), `api/src/entities/Order.ts:~102` (рядом с промокодом), `api/src/entities/OrderItem.ts:29-30`
- Modify: `shared/src/types/product.ts` (`Product`), `shared/src/types/order.ts:53-57,152-205,~220` (`OrderItemSnapshot`, `OrderDto`, `CheckoutRequest`)
- Modify: `deploy/README.md` — раздел «Открытка и упаковка: миграция `AddGiftAddons1790880000000`» по образцу «Блог: поля автора» (проверка владельцев `products`, `orders`; колонки заранее от superuser; проверка после)

**Interfaces:**

- Produces: `class AddGiftAddons1790880000000`; `Product.isAddon: boolean` (`is_addon`, default false); `Order.giftMessage: string | null` (`gift_message`, text); `OrderItem.productSnapshot: { name: string; sku: string | null; priceRub: number; isAddon?: true }`; в shared — `Product.isAddon?: boolean`, `OrderItemSnapshot.isAddon?: true`, `OrderDto.giftMessage?: string | null`, `CheckoutRequest.giftMessage?: string`.

- [ ] **Step 1: Write the failing test**

```ts
it('down снимает обе колонки, up возвращает их без потери строк', async () => {
  // products: строка 'old'; orders — через testUtils/seed, как в соседних тестах
  expect(await column('products', 'is_addon')).toEqual({
    data_type: 'boolean',
    is_nullable: 'NO',
    column_default: 'false',
  })
  expect(await column('orders', 'gift_message')).toEqual({
    data_type: 'text',
    is_nullable: 'YES',
    column_default: null,
  })
  await migration.down(qr)
  expect(await column('products', 'is_addon')).toBeUndefined()
  await migration.up(qr)
  expect((await AppDataSource.query(`SELECT is_addon FROM products WHERE slug='old'`))[0]).toEqual({
    is_addon: false,
  })
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `TEST_DATABASE_URL=… npm run test -w api -- src/entities/GiftAddonsMigration.test.ts`
Expected: FAIL — миграции нет.

- [ ] **Step 3: Implement the migration (`ADD COLUMN IF NOT EXISTS` / `DROP COLUMN IF EXISTS`), entity columns, shared types, deploy/README section**

- [ ] **Step 4: Run to verify it passes**

Run: та же команда + `npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/src/migrations/1790880000000-AddGiftAddons.ts api/src/entities/ shared/src/types/ deploy/README.md
git commit -m "feat(db): products.is_addon и orders.gift_message

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Добавки скрыты из витрины; `GET /api/public/gift-addons`

**Files:**

- Modify: `api/src/routes/public/products.ts:19,52-56` (`isAddon: false` в обоих запросах)
- Modify: `api/src/routes/public/categories.ts:52`, `api/src/routes/public/search.ts:52`, `api/src/lib/ycp/pricing.ts:62`
- Create: `api/src/routes/public/giftAddons.ts`; Modify: `api/src/app.ts:~177` (монтирование)
- Test: `api/src/routes/gift-addons.test.ts`

**Interfaces:**

- Consumes: `Product.isAddon` (Task 2), `GIFT_ADDON_SLUGS`, `GiftAddon` (Task 1).
- Produces: `publicGiftAddonsRouter`; `GET /api/public/gift-addons` → `{ data: GiftAddon[] }` — опубликованные, не удалённые, `in_stock`, `isAddon = true`, слаг из `GIFT_ADDON_SLUGS`, в порядке списка.

- [ ] **Step 1: Write the failing tests**

```ts
it('добавки нет в /products, /products/:slug → 404, нет в категории и поиске', async () => {
  // seed: обычный товар + otkrytka (isAddon, опубликована), обе в категории reagents
  expect((await get('/api/public/products')).body.data.map((p) => p.slug)).toEqual([
    'sulfat-medi-ii',
  ])
  expect((await get('/api/public/products/otkrytka')).status).toBe(404)
  expect(
    (await get('/api/public/categories/reagents/products')).body.data.map((p) => p.slug),
  ).not.toContain('otkrytka')
  expect((await get('/api/public/search?q=Открытка')).body.data.products).toEqual([])
})
it('loadYcpLines не берёт добавку даже с ycpEnabled', async () => {
  expect((await loadYcpLines([{ id: card.id, quantity: 1 }])).size).toBe(0)
})
it('/gift-addons: обе добавки по порядку с ценами', async () => {
  expect((await get('/api/public/gift-addons')).body.data).toEqual([
    { id: card.id, slug: 'otkrytka', name: 'Открытка', priceRub: 50 },
    { id: wrap.id, slug: 'podarochnaya-upakovka', name: 'Подарочная упаковка', priceRub: 200 },
  ])
})
it('/gift-addons: без снятой с публикации, закончившейся, удалённой, без флага и с чужим слагом', async () => {
  /* каждая → data: [] */
})
```

Форму ответа поиска взять из `search.test.ts`.

- [ ] **Step 2: Run to verify they fail**

Run: `TEST_DATABASE_URL=… npm run test -w api -- src/routes/gift-addons.test.ts`
Expected: FAIL — добавка видна, маршрута нет (404).

- [ ] **Step 3: Implement the filters and the router**

Фиды, `sitemap.xml`, `llms.txt`, Turbo и AMP берут товары из `/api/public/products` (`web/app/sitemap.ts:56`, `yml.xml/route.ts:24`, `turbo.xml/route.ts:16`, `llms.txt/route.ts:56`, `amp/product/[slug]`) — отдельных правок не нужно; админка (`routes/admin/products.ts`) добавки показывает.

- [ ] **Step 4: Run to verify they pass** — та же команда + `products.test.ts`, `search.test.ts`, `categories-and-pages.test.ts`. Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/src/routes/ api/src/lib/ycp/pricing.ts api/src/app.ts
git commit -m "feat(catalog): служебные товары скрыты с витрины, список добавок для корзины

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: `loadCart` отделяет добавки

**Files:**

- Modify: `api/src/lib/shipping/cart.ts` (интерфейс `LoadedCart` и разбор после проверки наличия, строки 56–93)
- Test: `api/src/routes/shipping.test.ts` (новый `describe('добавки')`)

**Interfaces:**

- Consumes: `Product.isAddon`, `GIFT_ADDON_SLUGS`.
- Produces: `LoadedCart` = `{ lines: CartLine[] /* только товары */; addonLines: CartLine[]; subtotalRub: number /* только товары */; discountRub: number; addonsRub: number; packLines: PackLine[] /* только товары */; addonPackLines: PackLine[] }`. Добавка: `quantity 1`, `lineTotalRub = unitPriceRub = priceRub`, в `wholesaleLineTotals` не идёт. Ошибки: `ApiError(400, 'addon_invalid', …)` — флаг стоит, а слаг не из списка, или количество после слияния ≠ 1; `ApiError(400, 'addons_only', …)` — товаров нет. `routes/public/shipping.ts` не меняется.

- [ ] **Step 1: Write the failing tests**

```ts
it('открытка не меняет сумму и места расчёта', async () => {
  const withCard = await quote([{ productId: p.id, quantity: 1 }, { productId: card.id, quantity: 1 }])
  const without = await quote([{ productId: p.id, quantity: 1 }])
  expect(withCard.body.data.subtotalRub).toBe(1000)
  expect(withCard.body.data.packages).toEqual(without.body.data.packages)
})
it.each([
  ['количество 2', [{ card, quantity: 2 }]],
  ['две строки по 1', [{ card, quantity: 1 }, { card, quantity: 1 }]],
  ['флаг с чужим слагом', [{ foreignAddon, quantity: 1 }]],
])('400 addon_invalid: %s', …)
it('400 addons_only: в корзине одни добавки', …)
```

- [ ] **Step 2: Run to verify they fail**

Run: `TEST_DATABASE_URL=… npm run test -w api -- src/routes/shipping.test.ts`
Expected: FAIL — открытка входит в `subtotalRub` и места.

- [ ] **Step 3: Implement the split in `loadCart(items): Promise<LoadedCart>`**

- [ ] **Step 4: Run to verify they pass** — та же команда + `checkout.test.ts` (старое поведение не сломано). Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/src/lib/shipping/cart.ts api/src/routes/shipping.test.ts
git commit -m "feat(checkout): корзина отделяет открытку и упаковку от товаров

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Промокод в чеке и корзине Яндекса — только по товарам

**Files:**

- Modify: `api/src/lib/payments/receipt.ts:93-123`, `api/src/lib/payments/yandexPay/cart.ts:79-81`
- Test: `api/src/lib/payments/receipt.test.ts`, `api/src/lib/payments/yandexPay/cart.test.ts`

**Interfaces:**

- Consumes: `OrderItem.productSnapshot.isAddon` (Task 2).
- Produces: `spreadDiscount(lineRub: number[], discountRub: number, eligible?: readonly boolean[]): number[]` — без `eligible` поведение прежнее; с ним скидка делится только между строками `true`, прочие возвращаются как есть. Оба построителя передают `paid.map((l) => !l.productSnapshot.isAddon)`.

- [ ] **Step 1: Write the failing tests**

```ts
it('скидка не трогает строки вне eligible', () => {
  expect(spreadDiscount([1000, 50], 50, [true, false])).toEqual([950, 50])
})
it('открытка в чеке целиком, сумма = total', () => {
  const r = buildReceipt(
    order({
      items: [goods(3000), addon('Открытка', 50)],
      promoDiscountRub: 150,
      shippingRub: 0,
      totalRub: 2900,
    }),
    CFG,
  )
  expect(r.Items.map((i) => i.Amount)).toEqual([285000, 5000])
})
// cart.test.ts: то же для buildYandexCart — сумма строк 290000, у открытки amountKop 5000
```

- [ ] **Step 2: Run to verify they fail**

Run: `npm run test -w api -- src/lib/payments/receipt.test.ts src/lib/payments/yandexPay/cart.test.ts`
Expected: FAIL — открытке достаётся доля промокода (`[285200, 4800]`).

- [ ] **Step 3: Implement the `eligible` mask and pass it from both builders**

- [ ] **Step 4: Run to verify they pass** — та же команда. Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/src/lib/payments/
git commit -m "fix(payments): промокод в чеке распределяется только по товарам

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: Чекаут принимает добавки и текст открытки

**Files:**

- Modify: `api/src/routes/checkout.schemas.ts:120-125` (поле `giftMessage`)
- Modify: `api/src/routes/checkout.ts:212-275` (места, суммы), `:339-345` (заказ), `:359-389` (строки)
- Test: `api/src/routes/checkout-addons.test.ts` (хелперы — как в `checkout-attribution.test.ts`; кэшбек — `setCoinsProgram` из `checkout.test.ts`)

**Interfaces:**

- Consumes: `LoadedCart` (Task 4), `normalizeGiftMessage`, `GIFT_CARD_SLUG` (Task 1), `Order.giftMessage` (Task 2).
- Produces: `CheckoutSchema.giftMessage: z.string().max(2000).optional()`. В заказе: `subtotalRub = cart.subtotalRub + cart.addonsRub`; `baseTotalRub = cart.subtotalRub − discountRub − promoRub + shippingRub + addonsRub`; `promisedCashback`, `loadGift`, `quoteDelivery`, `cisShippingRub`, `promoDiscountRub` — по товарам (как сейчас); `deliveryAddress.packages = packCart([...packLines, ...addonPackLines] + подарок)`, `quotePackages` — без добавок; строки добавок: `productSnapshot { name, sku, priceRub, isAddon: true }`, `unitPriceRub = lineTotalRub = priceRub`; `giftMessage` = нормализованный текст, если в корзине есть `GIFT_CARD_SLUG` и он не пустой, иначе `null`.

- [ ] **Step 1: Write the failing tests**

```ts
it('строки и суммы: товар 1000 + открытка 50 + упаковка 200', async () => {
  const o = await place([[p, 1], [card, 1], [wrap, 1]])
  expect(o.subtotalRub).toBe(1250)
  expect(o.totalRub).toBe(1250 + o.shippingRub)
  expect(items(o).filter((i) => i.productSnapshot.isAddon).map((i) => [i.unitPriceRub, i.lineTotalRub, i.isGift])).toEqual([[50, 50, false], [200, 200, false]])
})
it('2800 + упаковка: подарка нет, доставка платная', async () => {
  const o = await place([[p2800, 1], [wrap, 1]], { giftProductId: giftReagent.id })
  expect(items(o).some((i) => i.isGift)).toBe(false)
  expect(o.shippingRub).toBeGreaterThan(0)
})
it('промокод с 3000 ₽ товаров, не с 3050', async () => { expect((await place([[p3000, 1], [card, 1]], { promoCode: 'RENATA2026' })).promoDiscountRub).toBe(150) })
it('кэшбек как без добавок', async () => { /* setCoinsProgram(true, 10); 4000 + wrap → cashbackPromisedCoins 400 */ })
it('вес добавок в местах заказа', async () => { /* сумма weightG packages с открыткой и упаковкой = без них + 170 */ })
it.each([
  ['  <b>С Новым годом!</b>  ', 'С Новым годом!'],
  ['', null],
  ['я'.repeat(400), 'я'.repeat(300)],
])('giftMessage %j при открытке → %j', …)
it('без открытки текст не сохраняется', async () => { expect((await place([[p, 1], [wrap, 1]], { giftMessage: 'Привет' })).giftMessage).toBeNull() })
it('400 addon_invalid и addons_only — заказ не создаётся', …)
it('Т-Касса: Receipt сходится с Amount при промокоде и добавках', …) // по образцу checkout.test.ts:947
```

- [ ] **Step 2: Run to verify they fail**

Run: `TEST_DATABASE_URL=… npm run test -w api -- src/routes/checkout-addons.test.ts`
Expected: FAIL — строк добавок нет, `giftMessage` не сохраняется.

- [ ] **Step 3: Implement schema field and route changes**

- [ ] **Step 4: Run to verify they pass** — та же команда + `checkout.test.ts`, `checkout-yandex-pay.test.ts`, `checkout-cloudpayments.test.ts`. Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/src/routes/checkout.ts api/src/routes/checkout.schemas.ts api/src/routes/checkout-addons.test.ts
git commit -m "feat(checkout): открытка и подарочная упаковка в заказе, текст открытки

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: Telegram и таблица: текст открытки и состав комплектов

**Files:**

- Modify: `api/src/lib/notifications/format.ts:12-41` (`NotifiableOrder`), `:196-217` (`sheetRow`), `:228-300` (`telegramCard`)
- Test: `api/src/lib/notifications/format.test.ts`

**Interfaces:**

- Consumes: `miniKitBySku` (Task 1), `Order.giftMessage` (Task 2).
- Produces: `NotifiableOrder.giftMessage?: string | null`; в карточке после «Комментарий» — строка `Текст открытки: <escapeHtml(clip(text, CARD_TEXT_LIMIT))>`; под строкой комплекта с известным составом — `compositionLines(names, 1, item.quantity)` в том же лимите, что «Запас всех реактивов»; в ячейке «Состав» таблицы последней строкой — `Текст открытки: <text>`. Сигнатура `telegramCard(order, reagentNames)` не меняется; `worker.ts` правок не требует.

- [ ] **Step 1: Write the failing tests**

```ts
it('текст открытки экранирован', () => {
  expect(telegramCard({ ...ORDER, giftMessage: '<С Новым годом> & всё' })).toContain('Текст открытки: &lt;С Новым годом&gt; &amp; всё')
})
it('без текста — строки нет', () => expect(telegramCard({ ...ORDER, giftMessage: null })).not.toContain('Текст открытки'))
it('ОВР-набор ×2 раскрыт составом', () => {
  const card = telegramCard({ ...ORDER, items: [line({ sku: 'OVR26', quantity: 2 })] })
  expect(card).toContain('— Перманганат калия — 2 шт')
  expect(card.match(/^— /gm)).toHaveLength(6)
})
it('«Три кислоты» (HHH) без состава не раскрываются', …)
it('таблица: текст открытки в ячейке «Состав»', () => {
  expect(String(sheetRow({ ...ORDER, giftMessage: 'С Новым годом!' })[7])).toMatch(/\nТекст открытки: С Новым годом!$/)
})
it('длинный текст открытки и 50 позиций — карточка ≤ 4096', …)
```

- [ ] **Step 2: Run to verify they fail**

Run: `npm run test -w api -- src/lib/notifications/format.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

- [ ] **Step 4: Run to verify they pass** — та же команда + `worker.test.ts`. Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/src/lib/notifications/
git commit -m "feat(notifications): текст открытки и состав мини-комплектов в карточке заказа

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 8: Текст открытки в админке заказа

**Files:**

- Create: `web/app/admin/(authed)/orders/[id]/GiftMessagePanel.tsx`, `GiftMessagePanel.test.tsx`
- Modify: `web/app/admin/(authed)/orders/[id]/page.tsx:~300` (рядом с «Комментарий»)

**Interfaces:**

- Consumes: `OrderDto.giftMessage` (Task 2; `GET /api/admin/orders/:id` отдаёт сущность целиком — правок api нет).
- Produces: `GiftMessagePanel({ message }: { message: string | null | undefined }): JSX.Element | null`.

- [ ] **Step 1: Write the failing test** — `render(<GiftMessagePanel message={'Строка 1\nСтрока 2'} />)`: заголовок «Текст открытки», текст с сохранённым переносом (`whitespace-pre-line`); `message={null}` → пусто; строка `<b>x</b>` выводится текстом, не разметкой.
- [ ] **Step 2: Run** `npm run test -w web -- "app/admin/(authed)/orders/[id]/GiftMessagePanel.test.tsx"` → FAIL.
- [ ] **Step 3: Implement the panel and place it on the page**
- [ ] **Step 4: Run** — та же команда → PASS.
- [ ] **Step 5: Commit**

```bash
git add "web/app/admin/(authed)/orders/[id]/"
git commit -m "feat(admin): текст открытки на странице заказа

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 9: Сид `apply:new-year-catalog`

**Files:**

- Create: `api/src/seeds/_lib/new-year-catalog.ts`, `api/src/seeds/_lib/new-year-catalog.test.ts` (настоящий Postgres, образец — `heo-combo.test.ts`)
- Create: `api/src/seeds/apply-new-year-catalog.ts` (флаги `--dry-run`, `--publish`; образец — `apply-after-black-friday.ts`)
- Modify: `api/package.json` (`"apply:new-year-catalog": "tsx src/seeds/apply-new-year-catalog.ts"`)
- Modify: `deploy/CARD-SEEDS.md` (строка в таблице «Скрипты» и раздел запуска: бэкап → dry-run → `node api/dist/seeds/apply-new-year-catalog.js --publish` → SQL-проверка семи слагов и цены `tri-kisloti`)

**Interfaces:**

- Consumes: `MINI_KITS` (Task 1), `GIFT_CARD_SLUG`/`GIFT_WRAP_SLUG`, `Product.isAddon` (Task 2), `fourKitsContentsBlock` (`_lib/prices-and-combos.ts:105`), `DEFAULT_ITEM_WEIGHT_G` (`lib/shipping/pack.ts`).
- Produces:
  - `interface NewYearCatalogReport { dryRun: boolean; created: { slug: string; isPublished: boolean; weightG: number | null; looseUnits: number }[]; priceChanges: { slug: string; from: number; to: number; compareAtFrom: number | null; compareAtTo: number | null }[] }`
  - `function applyNewYearCatalog(ds: DataSource, opts?: { dryRun?: boolean; publish?: boolean }): Promise<NewYearCatalogReport>` — одна транзакция.
- Поведение: создать отсутствующие из таблицы Global Constraints (реактивы → комплекты → добавки; в dry-run новые реактивы участвуют в весах комплектов виртуально); `stockStatus: 'in_stock'`, `isPublished: publish`, `ycpEnabled: false`, категория `reagents` у пяти, у добавок — нет, `isAddon: true` у двух; `sortOrder` — как у `tri-kisloti` (комплекты) и у аналога (реактивы); у комплектов `shortDescription: 'Комплект: ' + имена компонентов из MINI_KITS через запятую`, `longDescriptionBlocks: [fourKitsContentsBlock(имена компонентов из БД)]`; у реактивов описание пустое; у открытки `shortDescription: 'Напечатаем ваш текст на открытке и вложим в посылку'`, у упаковки — `'Упакуем заказ в подарочную упаковку'`. Существующий товар: только `priceRub` (и `compareAtPriceRub → null`, если стал ≤ цены), у двух добавок ещё `isAddon: true`; остальное не трогать. Мягко удалённый слаг или отсутствующий компонент/аналог/категория → `Error`, ничего не записано.

- [ ] **Step 1: Write the failing tests**

```ts
it('создаёт семь товаров по таблице и ставит «Трём кислотам» 555', async () => {
  await seedCatalog() // компоненты с весами, tri-kisloti 690/compareAt 700, категория reagents
  await applyNewYearCatalog(AppDataSource, { publish: true })
  expect(await bySlug(['mednaya-provoloka', 'rastvor-iodata-kaliya', 'mini-nabor', 'ovr-nabor', 'cvetnye-reaktivy', 'otkrytka', 'podarochnaya-upakovka']))
    .toEqual([['CUWIRE', 69, false, ['reagents']], ['KIO3-SOL', 209, false, ['reagents']], ['MINI26', 555, false, ['reagents']], ['OVR26', 666, false, ['reagents']], ['CVET26', 777, false, ['reagents']], ['CARD26', 50, true, []], ['WRAP26', 200, true, []]])
  expect(await price('tri-kisloti')).toEqual({ priceRub: 555, compareAtPriceRub: null })
})
it('вес и места комплекта — сумма состава; проволока — как гидросульфат', …) // mini-nabor: weightG = сумма 4 компонентов, looseUnits = сумма
it('открытка 20 г, упаковка 150 г, без коробок', …)
it('повтор: дублей нет, правки админки целы, цены снова по спеке', …) // переименовать mini-nabor и снять с наличия → после повтора имя и статус те же, цена 555
it('без --publish товары скрыты', …)
it('dry-run ничего не пишет', …)
it('нет компонента — ошибка, в базе ничего нового', …)
it('тексты сида проходят проверку 14+', …) // findKidsPositioning по shortDescription всех новых
```

- [ ] **Step 2: Run to verify they fail**

Run: `TEST_DATABASE_URL=… npm run test -w api -- src/seeds/_lib/new-year-catalog.test.ts`
Expected: FAIL — модуля нет.

- [ ] **Step 3: Implement the lib, the CLI wrapper, the npm script and the CARD-SEEDS section**

- [ ] **Step 4: Run to verify they pass** — та же команда; `npm run build -w api` (скомпилированный `dist/seeds/apply-new-year-catalog.js` существует). Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/src/seeds/ api/package.json deploy/CARD-SEEDS.md
git commit -m "feat(catalog): сид новогоднего каталога — проволока, раствор, мини-комплекты, открытка, упаковка

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 10: Блок «Сделать подарком» в корзине

**Files:**

- Create: `web/lib/giftAddons.ts`, `web/lib/giftAddons.test.ts`
- Modify: `web/lib/api.ts:~115` (`getGiftAddons`)
- Create: `web/components/cart/GiftAddonsBlock.tsx`, `web/components/cart/GiftAddonsBlock.test.tsx`
- Modify: `web/components/CartDrawer.tsx:219,235,238`, `web/app/[locale]/(public)/cart/page.tsx:92-107`
- Test: `web/components/CartDrawer.test.tsx`, `web/app/[locale]/(public)/cart/page.test.tsx`

**Interfaces:**

- Consumes: `GiftAddon`, `GIFT_CARD_SLUG`, `GIFT_WRAP_SLUG`, `GIFT_MESSAGE_MAX` (Task 1); `GET /api/public/gift-addons` (Task 3).
- Produces:
  - `getGiftAddons(): Promise<GiftAddon[]>`
  - `interface GiftAddonsState { card: boolean; wrap: boolean; message: string }`, `EMPTY_GIFT_ADDONS`
  - `saveGiftAddons(state: GiftAddonsState | null): void`, `useGiftAddons(): [GiftAddonsState, (s: GiftAddonsState | null) => void]` — ключ `ximi4ka-shop-gift-addons`, событие и `useSyncExternalStore` как в `web/lib/gift.ts`
  - `useAvailableGiftAddons(): GiftAddon[] | null` — один запрос на страницу (промис в модуле), ошибка → `[]`
  - `selectedGiftAddons(state: GiftAddonsState, available: readonly GiftAddon[] | null): GiftAddon[]`
  - `useSelectedGiftAddons(): { selected: GiftAddon[]; addonsRub: number; giftMessage: string | undefined }` — `giftMessage` только при выбранной и доступной открытке и непустом `trim()`
  - `GiftAddonsBlock(): JSX.Element | null` — заголовок «Сделать подарком», галочки «Открытка с вашим текстом · 50 ₽» и «Подарочная упаковка · 200 ₽» (цены из ответа api), под открыткой `textarea` (`maxLength={GIFT_MESSAGE_MAX}`, счётчик `N/300`, подпись «Напечатаем и вложим в посылку. Можно оставить пустым»); стиль — токены `--color-lj-*`, `font-lj-*`. «Итого» в drawer и на странице корзины = `totals.totalRub + addonsRub`; полоса бесплатной доставки и `GiftBanner` — по `totals.totalRub`.

- [ ] **Step 1: Write the failing tests**

```ts
// giftAddons.test.ts
it('битый JSON в хранилище → EMPTY_GIFT_ADDONS', …)
it('selectedGiftAddons пропускает недоступные', () => {
  expect(selectedGiftAddons({ card: true, wrap: true, message: '' }, [WRAP])).toEqual([WRAP])
})
// GiftAddonsBlock.test.tsx (getGiftAddons замокан)
it('нет добавок — блока нет', …)
it('отметка открытки показывает поле с лимитом 300 и счётчиком', async () => {
  await user.click(screen.getByRole('checkbox', { name: /Открытка/ }))
  expect(screen.getByRole('textbox')).toHaveAttribute('maxLength', '300')
})
it('снятая с продажи открытка выпадает из выбора', …) // в хранилище card: true, api вернул только WRAP → галочки открытки нет, addonsRub 200
// CartDrawer.test.tsx
it('«Итого» с упаковкой: товар 1000 + 200', async () => { expect(screen.getByTestId('drawer-total')).toHaveTextContent(formatRub(1200)) })
it('полоса бесплатной доставки не учитывает упаковку', …)
```

- [ ] **Step 2: Run to verify they fail**

Run: `npm run test -w web -- lib/giftAddons.test.ts components/cart/GiftAddonsBlock.test.tsx components/CartDrawer.test.tsx "app/[locale]/(public)/cart/page.test.tsx"`
Expected: FAIL.

- [ ] **Step 3: Implement lib, api client, block; mount it under `GiftBanner` in drawer and cart page**

- [ ] **Step 4: Run to verify they pass** — та же команда + `lib/kidsPositioning.guard.test.ts`. Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add web/lib/giftAddons.ts web/lib/giftAddons.test.ts web/lib/api.ts web/components/ "web/app/[locale]/(public)/cart/"
git commit -m "feat(cart): блок «Сделать подарком» — открытка и подарочная упаковка

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 11: Чекаут: строки добавок, итог и запрос

**Files:**

- Modify: `web/app/[locale]/(public)/checkout/page.tsx:81-84` (хук), `:224-234` (суммы), `:285-290` (payload), `:323-324` (сброс), `:~600-660` (строки состава и итога)
- Test: `web/app/[locale]/(public)/checkout/page.test.tsx`

**Interfaces:**

- Consumes: `useSelectedGiftAddons`, `saveGiftAddons` (Task 10); `CheckoutRequest.giftMessage` (Task 2).
- Produces: `items` запроса = позиции корзины + `{ productId: addon.id, quantity: 1 }` на каждую выбранную добавку; `giftMessage` — когда он есть; `quoteShipping` добавки **не** получает. `surchargeRub = paymentSurchargeRub(totals.totalRub − promoRub + shippingRub + addonsRub, …)`, `totalRub = totals.totalRub − promoRub + shippingRub + addonsRub + surchargeRub`; кэшбек и промокод — по `totals.totalRub`. В составе заказа — строки «Открытка × 1 · 50 ₽» (под ней текст курсивом, если есть) и «Подарочная упаковка × 1 · 200 ₽»; в сводке — строка `data-testid="summary-addons"` «Открытка и упаковка» с суммой. После успешного оформления — `saveGiftAddons(null)` рядом с `saveGiftChoice(null)`.

- [ ] **Step 1: Write the failing tests**

```ts
it('шлёт добавки позициями и текст открытки', async () => {
  saveGiftAddons({ card: true, wrap: false, message: ' С Новым годом! ' })
  // … оформить
  expect(submitCheckout).toHaveBeenCalledWith(expect.objectContaining({
    items: [{ productId: P.id, quantity: 1 }, { productId: CARD.id, quantity: 1 }],
    giftMessage: 'С Новым годом!',
  }), expect.anything())
})
it('без открытки giftMessage не уходит', …)
it('итог: товары 3000, промокод −150, упаковка 200, доставка 0 → 3050', …) // summary-total
it('расчёт доставки без добавок', () => { expect(quoteShipping).toHaveBeenCalledWith({ items: [{ productId: P.id, quantity: 1 }] }) })
it('после оформления выбор добавок сброшен', …)
```

Сигнатуру мока `submitCheckout` взять из существующих тестов файла.

- [ ] **Step 2: Run to verify they fail**

Run: `npm run test -w web -- "app/[locale]/(public)/checkout/page.test.tsx"`
Expected: FAIL.

- [ ] **Step 3: Implement**

- [ ] **Step 4: Run to verify they pass** — та же команда. Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add "web/app/[locale]/(public)/checkout/"
git commit -m "feat(checkout): открытка и упаковка в составе и итоге заказа

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 12: Проверка ветки и PR

**Files:** — (только проверки и описание PR)

- [ ] **Step 1: Полный прогон**

Run (корень):

```bash
npm run lint && npm run typecheck
npm run test -w shared && npm run test -w web
TEST_DATABASE_URL=postgres://…/ximi4ka_pr1_<ник> npm run test -w api
npx prettier --check .
```

Expected: всё зелёное, `prettier` без файлов в выводе.

- [ ] **Step 2: Dev-сервер** (`worktree-local-preview-setup`: свой `.env`, копия базы + `migration:run`, затем `npm run apply:new-year-catalog -w api -- --publish` на локальной базе). Открыть `/cart`, `/checkout`, `/product/otkrytka` (ожидаем 404), `/product/mini-nabor`, `/sitemap.xml` (нет `otkrytka`), `/admin/orders/<id>` заказа с открыткой. Ожидаем: страницы открываются без «Module not found» (правило shared), блок добавок работает, итог совпадает с `totalRub` созданного заказа. Скриншоты — в скретчпад, не в репозиторий.

- [ ] **Step 3: Независимое ревью** (WORKFLOW 6.1, п. 6): code-reviewer и security-reviewer отдельными проходами по диффу — чекаут, чек, заказ, пользовательский текст.

- [ ] **Step 4: PR** — тело: Что / Зачем / Как проверено / Что не вошло (рулетка — PR 2; SEO-тексты карточек; состав «Трёх кислот») / Что сделать владельцу после мёржа: колонки миграции заранее (раздел в `deploy/README.md`), сид по `deploy/CARD-SEEDS.md` с `--publish`, фото товаров в админке, сверить вес и места (таблица из Global Constraints), решить про опт на комплектах. Последняя строка — атрибуция Claude Code. Не мёржить без команды владельца.

## Что не вошло

- **SEO-тексты новых карточек (6.3).** Контракт `api/data/seo-product-texts.json` требует, чтобы слаг был в `tilda-catalog.json` и `name` совпадал (`import-seo-product-texts.test.ts:112-121`), — новых товаров там нет. Нужен отдельный файл черновиков или расширение контракта; до этого карточки живут с коротким составом (спека это допускает).
- Раскрытие состава «Трёх кислот» в Telegram — когда владелец даст состав.
- Рулетка (раздел 3 спеки) — отдельный план; она берёт `MINI_KITS`, `MINI_KIT_SLUGS`, `MINI_KIT_COMPOSITIONS`, `REAGENT_COMBO_SLUGS` из `@ximi4ka-shop/shared/types/miniKits` (план PR 2 ждёт подпуть `types/kits` — привести к `types/miniKits`).
