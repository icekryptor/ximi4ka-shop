# Новогодняя рулетка, версия 2 — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** рулетку крутит любой посетитель витрины (окно и значок 🎁), приз живёт 7 дней и ложится в заказ вошедшего
покупателя от 3000 ₽ строкой подарка за 0 ₽; спин после оплаты, удержание СДЭК и автоспин версии 1 уходят.

**Architecture:** спин хранится в `roulette_spins` (вместо `order_spins`), ключ браузера — sha256 токена из httpOnly-cookie
`roulette_vid`; к аккаунту спин привязывается сразу (если покупатель вошёл) или при входе (`startCustomerSession`).
Выбор приза — прежние `pick.ts`/`pools.ts`. Чекаут вошедшего покупателя под рекомендательной блокировкой по телефону и
`FOR UPDATE` строки спина добавляет строку приза и помечает спин `claimed_order_id` в той же транзакции. Витрина: окно
и значок монтируются в публичном layout (выключатель — из публичных настроек layout, состояние — `GET /roulette/me` на
клиенте), строка приза — в корзине и drawer.

**Tech Stack:** Express + TypeORM + Postgres, Vitest + supertest на своей БД (api); Next 16 / React 19 / Tailwind 4,
framer-motion через `LazyMotion strict` (`m.*`), Vitest + jsdom (web); `shared` — типы и константы; `design-tokens` —
CSS-токены и проверка контраста.

**Spec:** `docs/superpowers/specs/2026-11-30-new-year-roulette-design.md`, раздел «3. Рулетка — версия 2» (обязателен,
утверждён владельцем 02.12.2026); «версия 1» ниже — история: из неё остаются только шансы, пулы, выбор приза, лента,
строка приза и её показ в карточке, таблице, админке и кабинете. План v1 —
`docs/superpowers/plans/2026-11-30-new-year-pr2-roulette.md`.

## Global Constraints

- Порог — `GIFT_THRESHOLD_RUB = 3000` (`api/src/lib/gift.ts`, зеркало `web/lib/giftThreshold.ts`). База — товары после
  оптовых скидок, без подарков и добавок, до промокода: в чекауте это `subtotalRub − discountRub`, в корзине —
  `totals.totalRub`.
- Приз живёт **7 дней** с момента спина: `expires_at = created_at + 7 days`, `timestamptz`, сравнение только в SQL
  (`expires_at > now()`).
- Ограничения: **1 спин на браузер** (cookie `roulette_vid`: httpOnly, 30 дней, `SameSite=Lax`, `Secure` на проде,
  `Path=/`); **не больше 3 спинов в сутки с одного IP** (хеш IP), сверх — 429 с понятным текстом; **1 приз на аккаунт**
  за всю акцию; **1 приз на номер телефона**.
- Шансы 600/250/100/45/5 из 1000, пулы, замена пустой редкости, `crypto.randomInt`, лента 50 карточек с выигрышем на
  индексе 44 — без изменений (`api/src/lib/roulette/pick.ts`, `pools.ts`, `shared/src/types/roulette.ts`).
- Строка приза: `is_gift = true`, 0 ₽, `gift_source = 'roulette'`, `productSnapshot.rouletteTier`; чек 54-ФЗ её уже
  отбрасывает (`receipt.ts`). Показ в Telegram, таблице, админке, кабинете — существующий (`format.ts`, `giftLabel.ts`).
- Приз применяется только вошедшему покупателю (`findCustomerSession`), не по совпадению почты. Гость и YCP приза не
  получают. Приз — только если спин не истёк и не использован, база ≥ 3000 ₽, товар опубликован и `in_stock`.
- Выключатель `site_settings.roulette_enabled`: выключен — `POST /api/public/roulette/spin` отдаёт 404, окна и значка
  нет; выпавшие призы применяются и показываются в корзине до конца своих 7 дней.
- Ответы рулетки — без цен, SKU и id товаров. `GET /api/public/roulette/me` — `Cache-Control: no-store`.
- Окно: ~6 с после первого захода на витринную страницу, кроме чекаута, страницы заказа, кабинета, админки и
  `/ruletka-pravila`; факт показа — `localStorage` (недоступен — окно просто покажется ещё раз); `prefers-reduced-motion`
  — лента без прокрутки.
- Тексты (черновик спеки, дословно): окно до спина — «Новогодняя рулетка» / «Крутите — что выпадет, то положим в
  посылку бесплатно к заказу от 3000 ₽»; после спина без входа — «Выпало: X · редкость. Приз ваш, если до {дата}
  оформите заказ от 3000 ₽. Войдите или зарегистрируйтесь, чтобы закрепить приз» + кнопка «Войти и забрать»; после
  спина со входом — «Приз закреплён за вами до {дата}. Оформите заказ от 3000 ₽ — и он поедет с посылкой». Корзина —
  «🎰 Ваш приз: X — добавьте ещё N ₽», «🎰 Приз X будет в заказе», «Войдите, чтобы забрать приз», «Приз истёк»;
  товар кончился — «Приз закончился на складе — напишите нам». Позиционирование 14+ (сторож
  `web/lib/kidsPositioning.guard.test.ts` сканирует `web/app`, `web/components`, `web/lib`).
- Новый UI — дизайн-система 2026 (`design-tokens/DESIGN-SYSTEM.md`, бриф рестайла): окно — `bg-[var(--x-night)]
text-[var(--x-on-night)]`, `x-fluid x-fluid-plasma x-fluid-night x-fluid-calm`, текст на `x-glass x-glass-night`;
  радиусы только ролями (`--x-radius-tag/field/card/panel/section`, `rounded-full`); карточки ленты — роль `card` без
  стекла; карточка выигрыша — роль `panel`; рамки редкости — новые токены `--x-tier-common/uncommon/rare/epic/legendary`
  (только рамки и свечение, текст редкости — `--x-on-night`); «Крутить» — `x-btn x-btn-counter`. В новом и
  переписанном коде нет hex-цветов, `rounded-[<число>]`, `z-[<число>]`, `lj-*` и `--color-lj-*`, `font-[900]`, курсива.
- Страница правил — юридический текст: черновик, `noindex`, вне меню и `sitemap.xml`; **вычитка владельцем** до
  включения (WORKFLOW 1, правила 4, 5, 8; 6.3). Реквизиты не выдумывать, ИНН не класть (правило 10).
- Миграция `AddRoulette1790910000000` на проде не запускалась — переписывается **на месте** (тот же файл и метка):
  `roulette_spins` вместо `order_spins`; `order_items.gift_source` (+ бэкфилл `threshold`) и
  `site_settings.roulette_enabled` остаются. WORKFLOW 6.2: только новые таблицы и колонки, `IF NOT EXISTS`, тест up/down.
- `shared`: без runtime-импортов `./x.js` (Turbopack), только `import type`. web: перед кодом Next — `web/AGENTS.md`
  (документация в `web/node_modules/next/dist/docs/`), `m.*` из `framer-motion/m` внутри `MotionRoot`.
- Перед PR: `npm run lint`, `npm run typecheck`, `npm run test -w shared`, `npm run test -w web`,
  `npm test -w design-tokens`, `TEST_DATABASE_URL=<своя одноразовая БД> npm run test -w api`, `npx prettier --check .`.
- Мёрж в `main` = прод — только по команде владельца; рулетка выходит выключенной. Не пушить и не открывать PR без
  команды. Коммиты — по-русски в стиле `git log`, каждый:
  `git commit -m "<заголовок>" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"`.

## Review Focus

- **Двойной клик «Оформить» / две вкладки чекаута** у вошедшего покупателя со спином: ровно одна строка приза на все
  заказы, спин помечен одним `claimed_order_id`. Тест — Task 7, шаг 1 (`две параллельные оплаты — приз в одном заказе`).
- **Телефон в разной записи** («+7 (999) 123-45-67», «89991234567», «+79991234567») — это один номер для правила «1 приз
  на телефон». Тест — Task 7, шаг 1 (`phoneKey` и `тот же телефон в другой записи — phone_used`).
- **Двойной клик «Крутить» / две вкладки** с одной cookie: одна строка `roulette_spins`, оба ответа одинаковы. Тест —
  Task 4, шаг 1 (`параллельные спины одной cookie — одна строка`).
- **Слияние аккаунтов** (привязка почты, занятой другим аккаунтом) при спинах у обоих: слияние не падает на уникальном
  `customer_id`, у оставшегося аккаунта один приз. Тест — Task 6, шаг 1.
- **Значок 🎁 на мобильной карточке товара** не закрывает нижнюю панель «В корзину» (`MobileBuyBarLJ`, `z-50`,
  `bottom-0`). Тест — Task 10, шаг 1 (`на /product/* значок поднят над панелью покупки`).

## Решения плана (спека молчит; владелец может поправить — вынести в PR)

1. Приз помечается использованным при **создании** заказа (буква спеки); неоплаченный заказ, который не оплатился
   (`failed`) или отменён (`cancelled`), приз возвращает в пределах его 7 дней (V1, R1–R2); оплаченный и потом отменённый —
   никогда. Поздняя оплата такого заказа забирает приз снова или зовёт менеджера и придерживает СДЭК (R3, M3).
2. Выключатель выключен — `POST /spin` отдаёт 404 даже тому, у кого спин уже есть; `GET /me` и чекаут продолжают
   работать с выпавшими призами.
3. Вошедший покупатель Б в браузере, чей спин привязан к аккаунту А, — 409 `roulette_browser_used`; анониму в том же
   браузере `/me` показывает спин браузера.
4. «3 в сутки» — скользящие 24 часа; IPv6 считается по /64; хеш IP — HMAC-SHA256 с секретом `ROULETTE_IP_PEPPER`
   (нет — `ADMIN_SESSION_SECRET`, нет и его — случайный на запуск api; security review L2).
5. Все пулы пусты — 503 `roulette_unavailable`, строка спина не пишется (браузер сможет крутить позже).
6. Окна нет и на страницах заказа в широком смысле: `/success`, `/fail`, `/orders/track`. Значок виден на всех прочих
   витринных страницах, пока рулетка включена (и до 6 с, и после спина).
7. Сверх формы ответа из спеки: `available` в `RouletteSpinView` (для «приз закончился на складе» в корзине) и исход
   `claimed` в `RouletteCheckoutOutcome` (гонка двух чекаутов).
8. Привязка при входе — в обработчиках почты и Telegram; её сбой не ломает вход. Слияние аккаунтов переносит спин
   удаляемого, если у оставшегося спина нет.
9. Телефон для правила «1 приз на номер» (`phoneKey` и `phoneKeySql`, одинаково в TS и SQL; security review M1):
   добавочный («доб», «ext», «#» и всё после) отбрасывается, остаются цифры, ведущие `00` снимаются, у 11 цифр ведущая
   8 → 7, 10 цифр с 9 в начале получают 7.
10. Миграция `down` дополнительно удаляет `order_spins` (след v1 на локальных базах); шкала слоёв `--x-z-*` заведена
    по DESIGN-SYSTEM 6.1 №4; `giftThresholdBaseRub` удалена, `packOrderItems` оставлена.

---

### Task 1: API — снять жизненный цикл версии 1

**Files:**

- Delete: `api/src/lib/roulette/spins.ts`, `api/src/lib/roulette/autoSpin.ts`, `api/src/lib/roulette/spin.test.ts`,
  `api/src/lib/roulette/lifecycle.test.ts`, `api/src/lib/roulette/autoSpin.test.ts`,
  `api/src/routes/public/orderSpin.test.ts`, `api/src/entities/OrderSpin.ts`
- Modify: `api/src/lib/notifications/outbox.ts` (удержание `heldForSpin`, `'roulette:stuck'` в
  `MANAGER_ALERT_EVENTS`, комментарии), `api/src/index.ts:14,66-67` (старт автоспина),
  `api/src/routes/public/orders.ts` (`publicSpinFor`, `POST /:number/spin`, поле `spin` в статусе),
  `api/src/routes/admin/orders.ts:179-190,276-282` (оба 409 `spin_pending`), `api/src/lib/notifications/format.ts`
  (ветка `roulette:stuck` и импорт `ROULETTE_STUCK_FALLBACK_MS`; строка приза и состав — **оставить**),
  `api/src/lib/gift.ts` (удалить `giftThresholdBaseRub` — нужна была только v1), `api/src/config/dataSource.ts`
  (убрать `OrderSpin`)
- Test: `api/src/lib/notifications/outbox.test.ts`, `api/src/routes/admin-orders.test.ts` (удалить кейсы строк 237 и
  558), `api/src/lib/notifications/managerAlerts.test.ts` (удалить кейс `roulette:stuck`, строки 76–90),
  `api/src/routes/public/orderPaymentLink.test.ts`

**KEEP:** `pick.ts`, `pools.ts` и их тесты; `packOrderItems` в `api/src/lib/cdek/orderInput.ts` (им пользуется
`loadShipmentInput`); `OrderItem.giftSource`, `productSnapshot.rouletteTier`; `SiteSettings.rouletteEnabled` и его поле
в публичных/админских настройках; строка «🎰 приз рулетки (редкость)» в `format.ts`.

**Interfaces:**

- Consumes: ничего нового.
- Produces: `writeOrderStatusEvent` без рулетки — при первой оплате всегда ставит `status:paid`, задачу СДЭК, метрику и
  материалы (как в `main`). Типы `PublicOrderSpin`, `SpinStatus`, `SpunBy`, ключ `'roulette:stuck'` в `shared` пока
  остаются (их снимает Task 2 вместе с web).

- [ ] **Step 1: Написать регрессионные тесты**

```ts
// outbox.test.ts
it('оплата заказа от 3000 ₽ при включённой рулетке сразу ставит status:paid и задачу СДЭК', async () => {
  await AppDataSource.query(`UPDATE site_settings SET roulette_enabled = true WHERE id = 'default'`)
  // заказ cdek_pvz, строка товара 3000 ₽, pending → paid через saveOrderWithStatusEvent
  expect(await eventKeys(order.id)).toContain('status:paid')
  expect(await AppDataSource.getRepository(CdekShipment).countBy({ orderId: order.id })).toBe(1)
  // afterEach: roulette_enabled = false
})
// orderPaymentLink.test.ts
it('статус заказа с секретом не отдаёт поле spin', async () => {
  expect(res.body.data).not.toHaveProperty('spin')
})
it('POST /:number/spin больше нет — 404', async () => {
  expect((await request(app).post(`/api/public/orders/${n}/spin?t=${t}`)).status).toBe(404)
})
```

- [ ] **Step 2: Запустить — падают**

Run: `TEST_DATABASE_URL=… npm run test -w api -- src/lib/notifications/outbox.test.ts src/routes/public/orderPaymentLink.test.ts`
Expected: FAIL — `status:paid` и СДЭК придержаны, `spin` в ответе есть, спин отвечает 200/404 `spin_not_found`.

- [ ] **Step 3: Удалить файлы и правки из списка Files**

В `writeOrderStatusEvent` вернуть до вида `main`: `if (key) await enqueueOrderEvent(...)` и в ветке
`order.status === 'paid' && previousStatus !== 'paid'` — `enqueueCdekShipment` без условия.

- [ ] **Step 4: Прогнать весь api**

Run: `TEST_DATABASE_URL=… npm run test -w api && npm run typecheck -w api`
Expected: PASS; `grep -rn "OrderSpin\|spin_pending\|roulette:stuck\|giftThresholdBaseRub\|autoSpin" api/src` — пусто.

- [ ] **Step 5: Commit**

```bash
git add -A api/src
git commit -m "refactor(roulette): снять спин после оплаты, удержание СДЭК, автоспин и 409 spin_pending" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Web — снять ленту со страницы заказа и spin_pending из админки, вынести ленту в компонент

**Files:**

- Create: `web/components/roulette/RouletteReel.tsx`, `web/components/roulette/RouletteReel.test.tsx`
- Delete: `web/app/[locale]/(public)/order/[number]/_components/RouletteBlock.tsx`, `RouletteBlock.test.tsx`
- Modify: `web/app/[locale]/(public)/order/[number]/_components/OrderStatusView.tsx` (импорт, `refreshAfterSpin`, блок
  строк 252–260), `web/lib/api.ts` (`spinOrder`, импорт `PublicOrderSpin`),
  `web/app/admin/(authed)/orders/orderUi.ts` (`SPIN_PENDING_MESSAGE`),
  `web/app/admin/(authed)/orders/[id]/CdekShipmentPanel.tsx`, `OrderStatusActions.tsx` (ветки `spin_pending`),
  `web/app/admin/(authed)/orders/[id]/OrderNotifications.tsx:26` (`'roulette:stuck'`),
  `shared/src/types/roulette.ts` (удалить `SpinStatus`, `SpunBy`, `PublicOrderSpin`),
  `shared/src/types/order.ts` (поле `spin` и импорт), `shared/src/types/notifications.ts:21` (`'roulette:stuck'`)
- Test: `OrderStatusView.test.tsx` (удалить кейсы 628–690 про спин), `web/lib/api.test.ts` (кейс 594),
  `CdekShipmentPanel.test.tsx` (кейс 73), `OrderStatusActions.test.tsx` (кейс 43)

**KEEP:** `web/lib/giftLabel.ts` и показ «🎰 приз рулетки» в `OrderDetails` (кабинет) и админке заказа;
`web/lib/roulette.ts` (`reelTargetX`, `formatOddsPercent`, `RULES_PATH`, `ROULETTE_SPIN_DURATION_S`,
`ROULETTE_TIER_FRAME`); переключатель в `SettingsForm`.

**Interfaces:**

- Consumes: `RouletteReelCard`, `RouletteTier`, `ROULETTE_TIER_LABELS` из `@ximi4ka-shop/shared/types/roulette`.
- Produces (перенос из `RouletteBlock` без смены вида — перекраска в Task 8):
  - `RouletteReel(props: { won: { reel: RouletteReelCard[]; winIndex: number } | null; animating: boolean; onDone: () => void }): JSX.Element`
    — лента целиком: замер ширины (`ResizeObserver`), 3/5 карточек в кадре, указатель и тени краёв, `aria-hidden`,
    `data-testid="roulette-reel"`; `won = null` — заглушки `PLACEHOLDER_TIERS` с нейтральной по центру; `animating` —
    прокрутка `ROULETTE_SPIN_DURATION_S` от карточки 2 до `winIndex`, затем `onDone()` (по `onAnimationComplete` или
    запасному таймеру `ROULETTE_SPIN_DURATION_S * 1000 + 300`); без `animating` — сразу на `winIndex`.
  - `WinCard(props: { prize: RouletteReelCard; children?: ReactNode }): JSX.Element` — картинка/коллаж/колба, метка
    редкости, название; под ними `children` (текст состояния задаёт окно, Task 10).

- [ ] **Step 1: Перенести тесты ленты в `RouletteReel.test.tsx`**

Перенести из `RouletteBlock.test.tsx` кейсы 83, 92, 271, 290 (лента `aria-hidden`; нейтральная заглушка по центру;
коллаж состава; колба без картинки) и добавить:

```tsx
it('animating: onDone вызывается после прокрутки (запасной таймер)', () => {
  vi.useFakeTimers()
  const onDone = vi.fn()
  render(<RouletteReel won={{ reel, winIndex: 44 }} animating onDone={onDone} />)
  vi.advanceTimersByTime(ROULETTE_SPIN_DURATION_S * 1000 + 300)
  expect(onDone).toHaveBeenCalledTimes(1)
})
it('без animating — onDone не вызывается, карточка 44 под указателем', () => { … })
```

- [ ] **Step 2: Запустить — падают**

Run: `npm run test -w web -- components/roulette/RouletteReel.test.tsx`
Expected: FAIL — модуль не найден.

- [ ] **Step 3: Создать `RouletteReel.tsx` переносом кода из `RouletteBlock.tsx`, удалить остальное из списка Files**

Состояние спина (`Local`, `handleSpin`, `resolveView`) не переносить — его пишет окно в Task 10.

- [ ] **Step 4: Прогнать web и shared**

Run: `npm run test -w shared && npm run test -w web && npm run typecheck`
Expected: PASS; `grep -rn "spinOrder\|RouletteBlock\|spin_pending\|PublicOrderSpin\|roulette:stuck" web shared api/src` — пусто.

- [ ] **Step 5: Commit**

```bash
git add -A web shared
git commit -m "refactor(roulette): лента — в components/roulette, со страницы заказа и из админки убрана" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Миграция `roulette_spins` и сущность `RouletteSpin`

**Files:**

- Modify: `api/src/migrations/1790910000000-AddRoulette.ts` (переписать на месте), `api/src/config/dataSource.ts`
- Create: `api/src/entities/RouletteSpin.ts`
- Test: `api/src/entities/RouletteMigration.test.ts`

**Interfaces:**

- Consumes: `RouletteReelCard`, `RouletteTier` (shared).
- Produces: таблица и сущность.

```sql
CREATE TABLE IF NOT EXISTS "roulette_spins" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid(),
  "visitor_token_hash" varchar(64) NOT NULL,
  "customer_id" uuid,
  "ip_hash" varchar(64) NOT NULL,
  "tier" varchar(16) NOT NULL,
  "prize_product_id" uuid,
  "reel" jsonb NOT NULL,
  "win_index" smallint NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "expires_at" timestamptz NOT NULL,
  "claimed_order_id" uuid,
  "claimed_at" timestamptz,
  CONSTRAINT "PK_roulette_spins" PRIMARY KEY ("id"),
  CONSTRAINT "UQ_roulette_spins_visitor" UNIQUE ("visitor_token_hash"),
  CONSTRAINT "CHK_roulette_spins_tier" CHECK ("tier" IN ('common','uncommon','rare','epic','legendary')),
  CONSTRAINT "FK_roulette_spins_customer" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE SET NULL,
  CONSTRAINT "FK_roulette_spins_prize_product" FOREIGN KEY ("prize_product_id") REFERENCES "products"("id") ON DELETE SET NULL,
  CONSTRAINT "FK_roulette_spins_claimed_order" FOREIGN KEY ("claimed_order_id") REFERENCES "orders"("id") ON DELETE SET NULL
);
-- UQ_roulette_spins_customer: UNIQUE (customer_id) WHERE customer_id IS NOT NULL
-- UQ_roulette_spins_claimed_order: UNIQUE (claimed_order_id) WHERE claimed_order_id IS NOT NULL
-- IDX_roulette_spins_ip_created: (ip_hash, created_at); IDX_roulette_spins_customer: (customer_id)
```

`gift_source` + бэкфилл и `roulette_enabled` — как сейчас. `down`: `DROP TABLE IF EXISTS "roulette_spins"`,
**`DROP TABLE IF EXISTS "order_spins"`** (след версии 1 на локальных базах), затем колонки.
`RouletteSpin` (`@Entity('roulette_spins')`): `id`, `visitorTokenHash`, `customerId: string | null`, `ipHash`,
`tier: RouletteTier`, `prizeProductId: string | null`, `reel: RouletteReelCard[]`, `winIndex: number`, `createdAt`,
`expiresAt: Date`, `claimedOrderId: string | null`, `claimedAt: Date | null`.

- [ ] **Step 1: Переписать `RouletteMigration.test.ts`**

`assertSchema(present)` проверяет `roulette_spins`, `gift_source`, `roulette_enabled`; кейсы:

```ts
it('нет order_spins после up; down убирает и roulette_spins, и order_spins', …)
it('up идемпотентна, down затем up возвращает схему', …) // как сейчас
it('visitor_token_hash уникален', …) // второй INSERT с тем же хешем → rejects
it('один спин на аккаунт: второй с тем же customer_id → ошибка, два NULL — можно', …)
it('один заказ — один спин: второй с тем же claimed_order_id → ошибка', …)
it('CHECK tier: bogus → ошибка', …)
it('удаление товара обнуляет prize_product_id, удаление покупателя — customer_id', …)
it('бэкфилл gift_source', …) // как сейчас
```

- [ ] **Step 2: Сбросить след v1 в тестовой базе и запустить — падает**

```bash
psql "$TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -c 'DROP TABLE IF EXISTS order_spins' \
  -c "DELETE FROM migrations WHERE name = 'AddRoulette1790910000000'"
TEST_DATABASE_URL=… npm run test -w api -- src/entities/RouletteMigration.test.ts
```

Expected: FAIL — нет `roulette_spins` (глобальный setup накатил старую версию миграции).

- [ ] **Step 3: Переписать миграцию, создать `RouletteSpin`, зарегистрировать в `dataSource.ts`**

Шапку миграции переписать: версия 2, один спин на браузер/аккаунт, приз забирается заказом. То же для локальной
dev-базы: те же две команды с `DATABASE_URL`, затем `npm run migration:run -w api`.

- [ ] **Step 4: Запустить — проходит**

Run: (сброс из шага 2) `&& TEST_DATABASE_URL=… npm run test -w api -- src/entities/RouletteMigration.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/src/migrations/1790910000000-AddRoulette.ts api/src/entities/RouletteSpin.ts api/src/entities/RouletteMigration.test.ts api/src/config/dataSource.ts
git commit -m "feat(roulette): таблица roulette_spins вместо order_spins — спин браузера, приз забирает заказ" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Контракт версии 2 и спин посетителя

**Files:**

- Modify: `shared/src/types/roulette.ts`, `shared/src/types/roulette.test.ts`
- Create: `api/src/lib/roulette/visitor.ts`, `api/src/lib/roulette/visitorSpins.ts`,
  `api/src/lib/roulette/visitor.test.ts`, `api/src/lib/roulette/visitorSpins.test.ts`

**Interfaces:**

- Consumes: `RouletteSpin` (Task 3); `pickPrize`, `cryptoRng`, `Rng` (`pick.ts`); `loadRoulettePools` (`pools.ts`);
  `cookieBase()` (`api/src/lib/account/session.ts`).
- Produces (shared, `roulette.ts`; шапку файла обновить: «к заказу от 3000 ₽, спин при посещении»):

```ts
export const ROULETTE_PRIZE_TTL_DAYS = 7
export const ROULETTE_IP_DAILY_LIMIT = 3
export interface RouletteSpinView {
  reel: RouletteReelCard[]
  winIndex: number
  prize: RouletteReelCard // = reel[winIndex]: slug, name, imageUrl, tier (+ collage)
  expiresAt: string // ISO
  claimed: boolean
  attachedToAccount: boolean // спин привязан к аккаунту того, кто спрашивает
  available: boolean // товар приза опубликован и in_stock
}
export interface RouletteMe {
  rouletteEnabled: boolean
  spin: RouletteSpinView | null
}
```

- Produces (api, `visitor.ts`):
  - `ROULETTE_VISITOR_COOKIE = 'roulette_vid'`, `ROULETTE_VISITOR_COOKIE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000`
  - `newVisitorToken(): string` (32 байта base64url), `hashVisitorToken(raw: string): string` (sha256 hex)
  - `readVisitorTokenHash(req: Request): string | null`; `setVisitorCookie(res: Response, raw: string): void` —
    `{ ...cookieBase(), httpOnly: true, maxAge: ROULETTE_VISITOR_COOKIE_MAX_AGE_MS }`
  - `rouletteIpHash(ip: string | undefined): string` — sha256 hex от `'roulette:' + ключ`; ключ: снять `::ffff:`,
    IPv6 — первые 4 группы (/64), пусто — `'unknown'`
- Produces (api, `visitorSpins.ts`):

```ts
export interface Viewer {
  tokenHash: string | null
  customerId: string | null
}
export type SpinForVisitorResult =
  | { kind: 'ok'; spin: RouletteSpin }
  | { kind: 'ip_limit' }
  | { kind: 'empty_pools' }
  | { kind: 'browser_used' } // спин этой cookie привязан к другому аккаунту
export function spinForVisitor(
  viewer: Viewer & { tokenHash: string; ipHash: string },
  rng?: Rng,
): Promise<SpinForVisitorResult>
export function findViewerSpin(viewer: Viewer): Promise<RouletteSpin | null>
export function toSpinView(
  spin: RouletteSpin,
  viewerCustomerId: string | null,
): Promise<RouletteSpinView>
export function attachVisitorSpin(
  em: EntityManager,
  tokenHash: string,
  customerId: string,
): Promise<RouletteSpin | null>
```

Порядок `spinForVisitor` (одна транзакция): спин аккаунта → вернуть; спин cookie: без аккаунта у спина и вошедший
покупатель → привязать и вернуть, чужой аккаунт → `browser_used`, иначе вернуть; `pg_advisory_xact_lock(hashtext('roulette-ip:' || ipHash))`;
спинов с этим `ip_hash` за `created_at > now() - interval '24 hours'` ≥ `ROULETTE_IP_DAILY_LIMIT` → `ip_limit`;
`pickPrize(await loadRoulettePools(em), rng)` → `null` → `empty_pools`; `INSERT … ON CONFLICT DO NOTHING RETURNING *`
с `expires_at = now() + make_interval(days => 7)`; ничего не вставилось (гонка) → перечитать по токену/аккаунту.
`findViewerSpin`: спин аккаунта; иначе спин cookie, если он без аккаунта или аккаунта нет у спрашивающего.
`attachVisitorSpin`: у аккаунта есть спин → вернуть его; иначе `UPDATE … SET customer_id WHERE visitor_token_hash = $1
AND customer_id IS NULL`, нарушение уникальности — не ошибка; вернуть спин аккаунта или `null`.

- [ ] **Step 1: Написать тесты**

```ts
// visitor.test.ts
expect(rouletteIpHash('::ffff:1.2.3.4')).toBe(rouletteIpHash('1.2.3.4'))
expect(rouletteIpHash('2a00:1:2:3:aa::1')).toBe(rouletteIpHash('2a00:1:2:3:bb::9'))
expect(rouletteIpHash('2a00:1:2:3::1')).not.toBe(rouletteIpHash('2a00:1:2:4::1'))
expect(rouletteIpHash('1.2.3.4')).toMatch(/^[0-9a-f]{64}$/)
expect(hashVisitorToken('abc')).toBe(hashVisitorToken('abc'))
// visitorSpins.test.ts (своя БД, пулы — реактив в категории reagents)
it('первый спин: строка с tier, reel из 50, winIndex 44, expires_at = created_at + 7 дней', …)
it('повтор с той же cookie — тот же спин, строк 1', …)
it('параллельные спины одной cookie — одна строка, одинаковый id', async () => {
  const [a, b] = await Promise.all([spinForVisitor(v), spinForVisitor(v)])
  expect(a).toMatchObject({ kind: 'ok' }); expect(b).toMatchObject({ kind: 'ok' })
  expect((a as Ok).spin.id).toBe((b as Ok).spin.id)
  expect(await count()).toBe(1)
})
it('4-й новый браузер с того же IP за сутки — ip_limit; спины 25 часов назад не считаются', …)
it('вошедший: спин сразу с customer_id; второй браузер того же аккаунта — тот же спин, лимит IP не трогается', …)
it('cookie со спином другого аккаунта у вошедшего — browser_used', …)
it('все пулы пусты — empty_pools, строк нет', …)
it('toSpinView: без цен, SKU и id (в JSON нет priceRub, sku, id товара); available=false у снятого с публикации', …)
it('attachVisitorSpin: анонимный спин привязывается; у аккаунта уже есть — возвращает его, анонимный не трогает', …)
```

`roulette.test.ts`: `ROULETTE_PRIZE_TTL_DAYS === 7`, `ROULETTE_IP_DAILY_LIMIT === 3`.

- [ ] **Step 2: Запустить — падают**

Run: `npm run test -w shared && TEST_DATABASE_URL=… npm run test -w api -- src/lib/roulette/visitor`
Expected: FAIL — модулей и констант нет.

- [ ] **Step 3: Реализовать `shared`-контракт, `visitor.ts`, `visitorSpins.ts` по сигнатурам выше**

- [ ] **Step 4: Запустить — проходят**

Run: та же команда. Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add shared/src/types/roulette.ts shared/src/types/roulette.test.ts api/src/lib/roulette/visitor*.ts
git commit -m "feat(roulette): спин посетителя — cookie браузера, 3 в сутки с IP, один на аккаунт" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Эндпоинты `/api/public/roulette/*` и `/api/account/roulette/attach`

**Files:**

- Create: `api/src/routes/public/roulette.ts`, `api/src/routes/account/roulette.ts`,
  `api/src/routes/public/roulette.test.ts`
- Modify: `api/src/app.ts` (`app.use('/api/public/roulette', publicRouletteRouter)` рядом с `/api/public/orders`),
  `api/src/routes/account/index.ts` (`router.use(createAccountRouletteRouter())` после `createAccountLinkRouter()`)

**Interfaces:**

- Consumes: Task 4 целиком; `findCustomerSession(req)`; `SiteSettings.rouletteEnabled`; `requireCustomerAuth`,
  `requireCustomerCsrf`; `rateLimit`; `notFound`, `ApiError`.
- Produces:
  - `POST /api/public/roulette/spin` (`rateLimit({ limit: 20, windowMs: 60_000 })`, `Cache-Control: no-store`):
    выключатель выключен → 404 `roulette_disabled`; нет cookie → `newVisitorToken()` + `setVisitorCookie`;
    `ok` → 200 `{ data: RouletteSpinView }`; `ip_limit` → 429 `roulette_ip_limit` «С этого адреса сегодня уже
    крутили рулетку трижды — попробуйте завтра»; `browser_used` → 409 `roulette_browser_used` «В этом браузере
    рулетку уже крутили»; `empty_pools` → 503 `roulette_unavailable` «Призы закончились — загляните позже».
  - `GET /api/public/roulette/me` (`rateLimit({ limit: 120, windowMs: 60_000 })`, `no-store`, cookie не ставит) →
    `{ data: RouletteMe }` — работает и при выключенной рулетке.
  - `POST /api/account/roulette/attach` (auth + CSRF) → `{ data: RouletteSpinView | null }` — спин аккаунта после
    попытки привязать спин cookie.

- [ ] **Step 1: Написать `roulette.test.ts`**

```ts
it('первый спин ставит roulette_vid: HttpOnly, SameSite=Lax, Path=/, Max-Age=2592000', async () => {
  const set = [].concat(res.headers['set-cookie'])
  expect(set.find((c) => c.startsWith('roulette_vid='))).toMatch(/HttpOnly/)
  // …SameSite=Lax, Path=/, Max-Age=2592000; без Secure вне production
})
it('в production cookie Secure', …) // vi.stubEnv('NODE_ENV', 'production')
it('ответ: ключи reel, winIndex, prize, expiresAt, claimed, attachedToAccount, available; без priceRub, sku и id товара', …)
it('повтор с cookie — тот же ответ, Set-Cookie нет, строк 1', …)
it('с 4-го браузера за сутки — 429 roulette_ip_limit', …)
it('выключатель выключен — POST 404 roulette_disabled; GET /me — rouletteEnabled false и уже выпавший спин', …)
it('GET /me: Cache-Control no-store; без cookie — spin null', …)
it('вошедший крутит — attachedToAccount true', …)
it('чужой аккаунт в браузере со спином — 409 roulette_browser_used', …)
it('пулы пусты — 503 roulette_unavailable', …)
it('attach: без сессии 401, без X-CSRF-Token 403, с ними — спин привязан', …)
```

- [ ] **Step 2: Запустить — падают**

Run: `TEST_DATABASE_URL=… npm run test -w api -- src/routes/public/roulette.test.ts`
Expected: FAIL — 404 на все маршруты.

- [ ] **Step 3: Реализовать роутеры и подключить их**

- [ ] **Step 4: Запустить — проходят**

Run: та же команда. Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/src/routes/public/roulette*.ts api/src/routes/account/roulette.ts api/src/routes/account/index.ts api/src/app.ts
git commit -m "feat(roulette): POST /api/public/roulette/spin, GET /me и привязка спина к аккаунту" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: Привязка спина при входе и при слиянии аккаунтов

**Files:**

- Modify: `api/src/routes/account/auth.ts:205,275` (после обоих `startCustomerSession`),
  `api/src/lib/account/customers.ts` (`mergeCustomers`), `api/src/routes/testUtils.ts` (`loginAsCustomer` — опция
  лишней cookie)
- Test: `api/src/routes/account-roulette.test.ts` (создать), `api/src/routes/account-link.test.ts`

**Interfaces:**

- Consumes: `attachVisitorSpin`, `readVisitorTokenHash` (Task 4).
- Produces:
  - `attachSpinOnLogin(req: Request, customerId: string): Promise<void>` в `visitorSpins.ts` — никогда не бросает
    (ошибка — `console.error('roulette: attach on login failed', err)`); вызывается в обработчиках входа по почте
    (`/email/verify`) и Telegram (`/telegram/status`, ветка входа, не привязки) сразу после `startCustomerSession`.
    Не внутри `session.ts`: `visitor.ts` берёт `cookieBase()` из `session.ts`, вызов оттуда замкнул бы импорт в кольцо.
  - `mergeCustomers`: до `repo.delete({ id: dropId })` —
    `UPDATE roulette_spins SET customer_id = keep WHERE customer_id = drop AND NOT EXISTS (SELECT 1 FROM roulette_spins WHERE customer_id = keep)`;
    если у keep уже есть спин, спин drop обнуляет FK (`ON DELETE SET NULL`).
  - `loginAsCustomer(app, email?, mailer?, opts?: { cookie?: string })` — `opts.cookie` уходит заголовком `Cookie` в
    `/email/verify`.

- [ ] **Step 1: Написать тесты**

```ts
// account-roulette.test.ts
it('вход по почте из браузера с анонимным спином — спин привязан к аккаунту', async () => {
  const spinRes = await request(app).post('/api/public/roulette/spin')
  const vid = cookieFrom(spinRes, 'roulette_vid')
  const auth = await loginAsCustomer(app, 'a@test.local', mailer, { cookie: vid })
  const me = await request(app).get('/api/public/roulette/me').set('Cookie', `${vid}; ${auth.cookie}`)
  expect(me.body.data.spin.attachedToAccount).toBe(true)
})
it('у аккаунта уже есть приз — второй браузер при входе не привязывается, /me отдаёт приз аккаунта', …)
it('вход через Telegram (подтверждённый запрос) из браузера со спином — спин привязан', …) // как в account-telegram.test.ts
it('сбой привязки не ломает вход (attachVisitorSpin бросает) — 200 и cookie сессии', …) // vi.spyOn
// account-link.test.ts
it('слияние: спин удаляемого переезжает к оставшемуся, если у того нет', …)
it('слияние: спины у обоих — у оставшегося свой, спин удаляемого без customer_id, слияние не падает', …)
```

- [ ] **Step 2: Запустить — падают**

Run: `TEST_DATABASE_URL=… npm run test -w api -- src/routes/account-roulette.test.ts src/routes/account-link.test.ts`
Expected: FAIL — спин не привязан; второй кейс слияния — успех или отсутствие переезда в первом.

- [ ] **Step 3: Реализовать `attachSpinOnLogin`, два вызова в `auth.ts`, правку `mergeCustomers`, опцию теста**

- [ ] **Step 4: Запустить — проходят, плюс все тесты кабинета**

Run: `TEST_DATABASE_URL=… npm run test -w api -- src/routes/account`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/src/lib/account/customers.ts api/src/routes/account/auth.ts api/src/lib/roulette/visitorSpins.ts api/src/routes/testUtils.ts api/src/routes/account-roulette.test.ts api/src/routes/account-link.test.ts
git commit -m "feat(roulette): спин браузера привязывается при входе; слияние аккаунтов сохраняет один приз" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: Приз на чекауте (порог 3000 ₽, 7 дней, один на телефон)

**Files:**

- Create: `api/src/lib/roulette/claim.ts`, `api/src/routes/checkout-roulette.test.ts`
- Modify: `api/src/routes/checkout.ts`, `shared/src/types/order.ts` (`CheckoutResponse`), `shared/src/types/roulette.ts`

**Interfaces:**

- Consumes: `RouletteSpin`; `GIFT_THRESHOLD_RUB`; `withGiftUnit`, `packCart`, `findCustomerSession` в `checkout.ts`.
- Produces:

```ts
// shared/src/types/roulette.ts
export type RouletteCheckoutOutcome =
  | 'applied' | 'below_threshold' | 'out_of_stock' | 'phone_used' | 'expired' | 'claimed'
// shared/src/types/order.ts — CheckoutResponse
roulette?: RouletteCheckoutOutcome // только если у вошедшего покупателя есть неиспользованный спин
// api/src/lib/roulette/claim.ts
export function phoneKey(phone: string): string // только цифры; 11 цифр с ведущей 8 → 7
export type RoulettePrizeCandidate =
  | { kind: 'apply'; spinId: string; tier: RouletteTier; product: Product }
  | { kind: 'skip'; outcome: Exclude<RouletteCheckoutOutcome, 'applied' | 'claimed'> }
export function findRoulettePrizeForCheckout(customerId: string, goodsRub: number, phone: string): Promise<RoulettePrizeCandidate | null>
export function reserveRoulettePrize(em: EntityManager, spinId: string, phone: string): Promise<'applied' | 'claimed' | 'expired' | 'phone_used'>
export function markRoulettePrizeClaimed(em: EntityManager, spinId: string, orderId: string): Promise<void>
```

`findRoulettePrizeForCheckout`: спин аккаунта с `claimed_order_id IS NULL`, нет → `null`; по порядку: `expires_at <=
now()` → `expired`; `goodsRub < GIFT_THRESHOLD_RUB` → `below_threshold`; товар удалён/снят/не `in_stock`/`is_addon` →
`out_of_stock`; есть заказ со строкой `gift_source = 'roulette'` на тот же `phoneKey` (в SQL — то же правило:
`regexp_replace(customer_phone, '\D', '', 'g')` и замена ведущей 8 у 11 цифр) → `phone_used`; иначе `apply`.
`reserveRoulettePrize` (в транзакции чекаута, до сохранения заказа): `pg_advisory_xact_lock(hashtext('roulette-phone:'
|| phoneKey))`, `SELECT … FOR UPDATE` строки спина, перепроверка `claimed_order_id IS NULL`, `expires_at > now()` и
телефона. В `checkout.ts`: `findCustomerSession` поднять выше расчёта мест; посчитать `packages` в двух вариантах —
с призом (`withGiftUnit` поверх подарка) и без; цену доставки по-прежнему считать по `quotePackages` (без подарка и
приза); при `applied` — строка `{ isGift: true, giftSource: 'roulette', unitPriceRub: 0, lineTotalRub: 0, quantity: 1,
productSnapshot: { name, sku, priceRub, rouletteTier } }` после строки подарка и `markRoulettePrizeClaimed`
(`claimed_order_id`, `claimed_at = now()`); `roulette` — в ответ 201.

- [ ] **Step 1: Написать `checkout-roulette.test.ts`**

```ts
it('phoneKey: «+7 (999) 123-45-67», «89991234567», «+79991234567» → 79991234567', …)
it('вошедший, спин активен, товары 3000 ₽ — строка приза 0 ₽ с rouletteTier, спин claimed этим заказом, roulette=applied', async () => {
  expect(prizeLine).toMatchObject({ isGift: true, giftSource: 'roulette', unitPriceRub: 0, quantity: 1 })
  expect(prizeLine.productSnapshot.rouletteTier).toBe(spin.tier)
  expect(spinAfter.claimedOrderId).toBe(order.id)
  expect(order.deliveryAddress.packages!.flatMap((p) => p.items)).toContainEqual({ productId: prize.id, quantity: 1 })
})
it('приз не меняет сумму заказа и доставку (totalRub и shippingRub как без спина)', …)
it('товары 2999 ₽ — без приза, below_threshold, спин не использован', …)
it('порог считается после оптовой скидки и без добавок', …)
it('гость с почтой аккаунта — без приза и без поля roulette', …)
it('спин истёк (expires_at = now() - 1 мин) — expired', …)
it('товар приза снят с наличия — out_of_stock, спин не использован', …)
it('тот же телефон в другой записи уже получал приз — phone_used, спин не использован', …)
it('второй заказ после применённого — приза нет, поля roulette нет', …)
it('две параллельные оплаты — приз в одном заказе', async () => {
  const [a, b] = await Promise.all([checkout(auth), checkout(auth)]) // без Idempotency-Key
  expect(await prizeLinesCount()).toBe(1)
})
it('чек Т-Кассы сходится с суммой заказа при строке приза', …)
```

- [ ] **Step 2: Запустить — падают**

Run: `TEST_DATABASE_URL=… npm run test -w api -- src/routes/checkout-roulette.test.ts`
Expected: FAIL — `claim.ts` нет, строки приза нет.

- [ ] **Step 3: Реализовать `claim.ts`, правку `checkout.ts`, типы `shared`**

- [ ] **Step 4: Запустить — проходят, плюс весь чекаут**

Run: `TEST_DATABASE_URL=… npm run test -w api -- src/routes/checkout && npm run test -w shared`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add api/src/lib/roulette/claim.ts api/src/routes/checkout.ts api/src/routes/checkout-roulette.test.ts shared/src/types
git commit -m "feat(roulette): приз в заказе вошедшего покупателя от 3000 ₽ — 7 дней, один на телефон" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 8: Токены редкостей и перекраска ленты в новую систему

**Files:**

- Modify: `design-tokens/tokens.css`, `design-tokens/check-contrast.mjs`, `design-tokens/DESIGN-SYSTEM.md`
  (раздел 2.1 — строка про `--x-tier-*`; 6.1 №4 — шкала слоёв заведена), `web/lib/roulette.ts`
  (`ROULETTE_TIER_FRAME`), `web/components/roulette/RouletteReel.tsx`
- Test: `web/lib/roulette.test.ts`, `web/components/roulette/RouletteReel.test.tsx`

**Interfaces:**

- Produces (в `:root` `tokens.css`):
  - `--x-tier-common`, `--x-tier-uncommon`, `--x-tier-rare`, `--x-tier-epic`, `--x-tier-legendary` — непрозрачные
    `oklch()`: серый, зелёный, синий, фиолетовый, золотой; каждый с контрастом ≥ 3 к `--x-night` (не текст — рамка).
  - шкала слоёв из DESIGN-SYSTEM 6.1 №4: `--x-z-raised: 1`, `--x-z-sticky: 40`, `--x-z-dropdown: 50`,
    `--x-z-drawer: 60`, `--x-z-modal: 70`, `--x-z-toast: 80` (окну и значку в Task 10 нужны `modal` и `sticky`).
  - `ROULETTE_TIER_FRAME[tier] = 'border-[var(--x-tier-<tier>)] [--tier:var(--x-tier-<tier>)]'`; у `legendary` —
    свечение `shadow-[0_0_24px_-4px_var(--x-tier-legendary)]`.
  - `RouletteReel`/`WinCard`: карточки ленты — `rounded-[var(--x-radius-card)]`, без стекла, фон `--x-night-2`;
    подпись — Onest, `--x-on-night`; метка редкости — `--x-text-micro`, `--x-tracking-caps`, `--x-on-night`;
    указатель — `--x-lime`; тени краёв — от `--x-night`; `WinCard` — роль `panel`, миниатюра — роль `card`.

- [ ] **Step 1: Обновить тесты**

```ts
// check-contrast.mjs: пары с порогом — ['--x-tier-common', '--x-night', 3] … ['--x-tier-legendary', '--x-night', 3]
// web/lib/roulette.test.ts
it('рамки редкостей — токены --x-tier-*, без hex', () => {
  for (const t of ROULETTE_TIERS) {
    expect(ROULETTE_TIER_FRAME[t]).toContain(`var(--x-tier-${t})`)
    expect(ROULETTE_TIER_FRAME[t]).not.toMatch(/#[0-9a-f]{3,8}/i)
  }
})
// RouletteReel.test.tsx
it('в разметке ленты нет lj-классов, hex и числовых скруглений', () => {
  const html = container.innerHTML
  expect(html).not.toMatch(/lj-|#[0-9a-f]{3,8}\b|rounded-\[\d/i)
})
```

- [ ] **Step 2: Запустить — падают**

Run: `npm test -w design-tokens; npm run test -w web -- lib/roulette.test.ts components/roulette`
Expected: FAIL — `Нет токена --x-tier-common`, рамки на hex, в ленте `lj-*`.

- [ ] **Step 3: Добавить токены, расширить `pairs` третьим элементом (порог), перекрасить**

- [ ] **Step 4: Запустить — проходят**

Run: та же команда. Expected: PASS, `Все пары проходят AA.`

- [ ] **Step 5: Commit**

```bash
git add design-tokens web/lib/roulette.ts web/lib/roulette.test.ts web/components/roulette
git commit -m "style(roulette): токены --x-tier-* и шкала слоёв, лента в новой дизайн-системе" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 9: Web — клиент API и хук `useRouletteMe`

**Files:**

- Modify: `web/lib/api.ts`, `web/lib/accountApi.ts`, `web/lib/roulette.ts`
- Create: `web/lib/useRouletteMe.ts`, `web/lib/useRouletteMe.test.tsx`
- Test: `web/lib/api.test.ts`, `web/lib/accountApi.test.ts`, `web/lib/roulette.test.ts`

**Interfaces:**

- Consumes: `RouletteMe`, `RouletteSpinView` (Task 4); `hasSignedInCookie()`; `OPEN_CART_EVENT` (`web/lib/cart.ts`).
- Produces:
  - `getRouletteMe(): Promise<RouletteMe>` — GET, `credentials: 'include'`, `cache: 'no-store'`;
    `spinRoulette(): Promise<RouletteSpinView>` — POST, то же; ошибки — `ApiError` (`status`, `code`, `message`).
  - `attachRoulette(): Promise<RouletteSpinView | null>` в `accountApi.ts` (через `post`, с `X-CSRF-Token`).
  - `web/lib/roulette.ts`: `ROULETTE_AUTO_OPEN_DELAY_MS = 6000`, `ROULETTE_SHOWN_STORAGE_KEY = 'ximi4ka_roulette_shown'`,
    `isRouletteHiddenPath(pathname: string): boolean` (после снятия `/ru|/en`: `/checkout`, `/order`, `/orders`,
    `/success`, `/fail`, `/account`, `/ruletka-pravila` и их подпути), `formatPrizeDeadline(iso: string): string`
    («9 декабря», `ru-RU`, `timeZone: 'Europe/Moscow'`).
  - `useRouletteMe(opts?: { refreshOnMount?: boolean }): { me: RouletteMe | null; setSpin(spin: RouletteSpinView): void; refresh(): Promise<void> }`
    — общий кеш на вкладку (один запрос на всех потребителей); перезапрос по `OPEN_CART_EVENT` и при монтировании с
    `refreshOnMount` (корзина после входа: layout при клиентском переходе не перемонтируется, кеш устарел); после
    каждого ответа: `spin` есть, `!spin.attachedToAccount` и `hasSignedInCookie()` → `attachRoulette()`, не больше
    одного раза на одно значение `spin.expiresAt + prize.slug`, ответ заменяет спин; ошибки сети — `me = null`, без
    исключений. `resetRouletteMeCache()` — для тестов.

- [ ] **Step 1: Написать тесты**

```ts
it('getRouletteMe/spinRoulette — /api/public/roulette/me|spin, credentials include, no-store, разворачивают data', …)
it('attachRoulette — POST /api/account/roulette/attach с X-CSRF-Token', …)
it('isRouletteHiddenPath', () => {
  for (const p of ['/checkout', '/ru/order/XM-1', '/orders/track', '/success', '/fail', '/account/login', '/ruletka-pravila'])
    expect(isRouletteHiddenPath(p)).toBe(true)
  for (const p of ['/', '/catalog', '/product/himichka-30', '/cart', '/ordering-guide']) expect(isRouletteHiddenPath(p)).toBe(false)
})
it('formatPrizeDeadline: 2026-12-09T20:59Z → «9 декабря», 21:30Z → «10 декабря»', …)
it('useRouletteMe: два потребителя — один запрос', …)
it('useRouletteMe: OPEN_CART_EVENT перечитывает /me', …)
it('useRouletteMe: вошёл и спин не привязан — attach один раз, спин заменён', …)
it('useRouletteMe: refreshOnMount перечитывает /me при уже заполненном кеше (вход после сборки корзины)', …)
it('useRouletteMe: api недоступен — me null, без исключения', …)
```

- [ ] **Step 2: Запустить — падают**

Run: `npm run test -w web -- lib/api.test.ts lib/accountApi.test.ts lib/roulette.test.ts lib/useRouletteMe.test.tsx`
Expected: FAIL — функций нет.

- [ ] **Step 3: Реализовать по сигнатурам**

- [ ] **Step 4: Запустить — проходят**

Run: та же команда. Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add web/lib/api.ts web/lib/accountApi.ts web/lib/roulette.ts web/lib/useRouletteMe.ts web/lib/*.test.ts*
git commit -m "feat(roulette): клиент рулетки на витрине — /me, спин, привязка после входа" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 10: Окно «Новогодняя рулетка» и значок 🎁 на всей витрине

**Files:**

- Create: `web/components/roulette/RouletteModal.tsx`, `web/components/roulette/RouletteLauncher.tsx`,
  `web/components/roulette/RouletteModal.test.tsx`, `web/components/roulette/RouletteLauncher.test.tsx`
- Modify: `web/app/[locale]/(public)/layout.tsx` (`<RouletteLauncher enabled={settings?.rouletteEnabled === true} />`
  после `<CartDrawer />`), `web/components/admin/SettingsForm.tsx:459-461` (подсказка: «Окно рулетки для всех
  посетителей витрины. Выключение прячет окно и запрещает новые спины; выпавшие призы можно забрать 7 дней.»)

**Interfaces:**

- Consumes: `RouletteReel`, `WinCard` (Task 2, 8); `useRouletteMe`, `spinRoulette`, `isRouletteHiddenPath`,
  `formatPrizeDeadline`, `ROULETTE_AUTO_OPEN_DELAY_MS`, `ROULETTE_SHOWN_STORAGE_KEY`, `RULES_PATH` (Task 9);
  `GIFT_THRESHOLD_RUB` (`web/lib/giftThreshold.ts`); `hasSignedInCookie()`; `MotionRoot`; `useReducedMotion`.
- Produces:
  - `RouletteLauncher(props: { enabled: boolean }): JSX.Element | null` — `'use client'`; `!enabled` или
    `isRouletteHiddenPath(usePathname())` → `null` и ни одного запроса; иначе значок 🎁 (`button`,
    `aria-label="Новогодняя рулетка"`, `fixed right-4 bottom-4`, слой `z-[var(--x-z-sticky)]`, на `/product/*` ниже
    `md` — поднят над панелью покупки) и автопоказ: нет ключа `ROULETTE_SHOWN_STORAGE_KEY` → через
    `ROULETTE_AUTO_OPEN_DELAY_MS` открыть и записать ключ (`try/catch` вокруг `localStorage`). Окно грузится лениво
    (`next/dynamic` — сверить с `web/node_modules/next/dist/docs/`), только при первом открытии.
  - `RouletteModal(props: { onClose: () => void }): JSX.Element` — `createPortal` в `document.body`, `role="dialog"`,
    `aria-modal`, `aria-labelledby`, ловушка фокуса и Escape как в `DeliveryCityDialog`, после закрытия фокус — на
    значок; слой `z-[var(--x-z-modal)]`; рецепт тёмной секции из Global Constraints; радиус `--x-radius-panel`.
    Состояния: `me.spin` нет → заголовок, текст до спина, `RouletteReel won={null}`, «Крутить»
    (`x-btn x-btn-counter`), ссылка «Правила акции» → `RULES_PATH`; клик → один `spinRoulette()`, кнопка заблокирована,
    лента `animating` (при `prefers-reduced-motion` — без прокрутки), после `onDone` — `WinCard` с текстом по
    состоянию и `setSpin(view)`; `me.spin` есть → сразу `WinCard` без кнопки и без запроса. Текст после спина:
    `attachedToAccount` → «Приз закреплён за вами до {formatPrizeDeadline}…»; иначе «Выпало: {name} · {метка
    редкости}. Приз ваш, если до {дата} оформите заказ от 3000 ₽…» и ссылка-кнопка «Войти и забрать» →
    `/account/login?next=<encodeURIComponent(текущий путь)>`. Ошибки: 429/409/503 — `message` сервера; прочее —
    «Не получилось — попробуйте ещё раз», кнопка снова активна. Результат — в `aria-live="polite"`.

- [ ] **Step 1: Написать тесты** (кейсы 69, 106, 141, 154, 168, 253 из удалённого `RouletteBlock.test.tsx` — в новой
      форме)

```tsx
// RouletteLauncher.test.tsx
it('enabled=false — ничего не рендерит и не ходит в api', …)
it('на /checkout, /ru/order/X, /account, /ruletka-pravila, /success — ничего', …)
it('первый заход: окно через 6 с, ключ показа записан; второй монтаж с ключом — только значок', …)
it('localStorage бросает — окно всё равно открывается', …)
it('клик по значку открывает окно; Escape закрывает и возвращает фокус на значок', …)
it('на /product/* значок поднят над панелью покупки', () => {
  expect(screen.getByRole('button', { name: 'Новогодняя рулетка' }).className).toMatch(/max-md:bottom-24/)
})
// RouletteModal.test.tsx
it('до спина: «Новогодняя рулетка», текст про 3000 ₽, «Крутить», «Правила акции» → /ruletka-pravila', …)
it('клик: один запрос спина, кнопка заблокирована, приз — только после остановки ленты', …)
it('результат объявляется в aria-live', …)
it('prefers-reduced-motion: приз сразу после ответа', …)
it('спин уже был — сразу выигрыш, без кнопки и запроса', …)
it('не вошёл: «Выпало: … · редкий», дата «до 9 декабря», «Войти и забрать» → /account/login?next=%2Fcatalog', …)
it('вошёл: «Приз закреплён за вами до 9 декабря»', …)
it('429 — текст сервера; сетевая ошибка — «Не получилось…», повтор работает', …)
it('в разметке окна нет lj-, hex, rounded-[число], z-[число]', …)
```

- [ ] **Step 2: Запустить — падают**

Run: `npm run test -w web -- components/roulette`
Expected: FAIL — компонентов нет.

- [ ] **Step 3: Реализовать компоненты, подключить в layout, поправить подсказку в `SettingsForm`**

- [ ] **Step 4: Запустить — проходят, плюс сторож 14+ и границы клиента**

Run: `npm run test -w web -- components/roulette lib/kidsPositioning.guard.test.ts lib/clientBoundary.guard.test.ts components/admin/SettingsForm.test.tsx && npm run typecheck -w web && npm run lint -w web`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add web/components/roulette web/app/[locale]/(public)/layout.tsx web/components/admin/SettingsForm.tsx
git commit -m "feat(roulette): окно рулетки и значок 🎁 на витрине — спин до покупки" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 11: Строка приза в корзине и drawer

**Files:**

- Create: `web/components/cart/RoulettePrizeRow.tsx`, `web/components/cart/RoulettePrizeRow.test.tsx`
- Modify: `web/components/CartDrawer.tsx:225` и `web/app/[locale]/(public)/cart/page.tsx:96` — после `<GiftBanner …/>`
  вставить `<RoulettePrizeRow totalRub={totals.totalRub} />`
- Test: `web/components/CartDrawer.test.tsx`, `web/app/[locale]/(public)/cart/page.test.tsx` (наличие
  `data-testid="roulette-prize-row"` при моке `useRouletteMe`)

**Interfaces:**

- Consumes: `useRouletteMe` (Task 9), `hasSignedInCookie()`, `GIFT_THRESHOLD_RUB`, `formatRub`, `usePathname`.
- Produces:

```ts
export type PrizeRowState =
  | { kind: 'none' }
  | { kind: 'login' }
  | { kind: 'add'; remainingRub: number }
  | { kind: 'ready' }
  | { kind: 'expired' }
  | { kind: 'out_of_stock' }
export function prizeRowState(
  spin: RouletteSpinView | null,
  totalRub: number,
  signedIn: boolean,
  nowMs: number,
): PrizeRowState
export function RoulettePrizeRow(props: { totalRub: number }): JSX.Element | null // useRouletteMe({ refreshOnMount: true })
```

Порядок: нет спина или `claimed` → `none`; `expiresAt <= now` → `expired`; `!available` → `out_of_stock`; не вошёл →
`login` (ссылка `/account/login?next=<текущий путь>`); `totalRub < 3000` → `add`; иначе `ready`. Выключатель не
смотрим — приз действует свои 7 дней. Вид — строка в новой системе (Onest, `--x-ink`/`--x-ink-2`, роль `field`, без
`lj-*`), «напишите нам» — ссылка `SUPPORT_URL` из `web/lib/contacts.ts`.

- [ ] **Step 1: Написать тесты**

```ts
expect(prizeRowState(null, 5000, true, now)).toEqual({ kind: 'none' })
expect(prizeRowState({ ...spin, claimed: true }, 5000, true, now)).toEqual({ kind: 'none' })
expect(prizeRowState(spin, 5000, false, now)).toEqual({ kind: 'login' })
expect(prizeRowState(spin, 2500, true, now)).toEqual({ kind: 'add', remainingRub: 500 })
expect(prizeRowState(spin, 3000, true, now)).toEqual({ kind: 'ready' })
expect(prizeRowState({ ...spin, expiresAt: past }, 5000, true, now)).toEqual({ kind: 'expired' })
expect(prizeRowState({ ...spin, available: false }, 5000, true, now)).toEqual({ kind: 'out_of_stock' })
it('тексты: «🎰 Ваш приз: X — добавьте ещё 500 ₽», «🎰 Приз X будет в заказе», «Войдите, чтобы забрать приз» → /account/login?next=%2Fcart, «Приз истёк», «Приз закончился на складе — напишите нам»', …)
it('рулетка выключена, приз активен — строка есть', …)
```

- [ ] **Step 2: Запустить — падают**

Run: `npm run test -w web -- components/cart/RoulettePrizeRow.test.tsx components/CartDrawer.test.tsx "app/[locale]/(public)/cart"`
Expected: FAIL.

- [ ] **Step 3: Реализовать и подключить**

- [ ] **Step 4: Запустить — проходят**

Run: та же команда. Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add web/components/cart/RoulettePrizeRow* web/components/CartDrawer* "web/app/[locale]/(public)/cart"
git commit -m "feat(roulette): строка приза в корзине — сколько добавить, вход, истёк, закончился" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 12: Страница правил под версию 2 (черновик на вычитку)

**Files:**

- Modify: `web/app/[locale]/(public)/ruletka-pravila/page.tsx`, `page.test.tsx`; `shared/src/types/roulette.ts` и
  `roulette.test.ts` (удалить `ROULETTE_AUTOSPIN_AFTER_MS`, `ROULETTE_STUCK_FALLBACK_MS`)

**Interfaces:**

- Consumes: `ROULETTE_TIERS`, `ROULETTE_TIER_LABELS`, `ROULETTE_TIER_WEIGHTS`, `ROULETTE_WEIGHT_TOTAL`,
  `ROULETTE_POOL_RULES`, `ROULETTE_GREY_MAX_PRICE_RUB`, `ROULETTE_PRIZE_TTL_DAYS`, `ROULETTE_IP_DAILY_LIMIT`,
  `AGE_FORMULA`, `GIFT_THRESHOLD_RUB` (из `web/lib/giftThreshold.ts`, не из `'use client'`-модуля), `formatOddsPercent`.
- Produces: разделы — «Организатор» (как сейчас: ИП и ссылка на оферту, без ИНН); «Сроки» (до `31 января 2027 года`,
  дата уточняется; выключение запрещает новые спины, выпавшие призы забираются в свои 7 дней); «Кто участвует»
  (любой посетитель сайта, спин бесплатный и без покупки); «Как получить приз» (войти или зарегистрироваться в личном
  кабинете и оформить на сайте заказ от 3000 ₽ — правило суммы как у подарка — в течение 7 дней со спина; приз
  добавляется к заказу вошедшего покупателя сам; гостевой заказ и «Купить в 1 клик» — без приза); «Ограничения»
  (один спин на браузер, не больше трёх спинов в сутки с одного IP-адреса, один приз на аккаунт за акцию, один приз на
  номер телефона); «Шансы и призы» (таблица как сейчас; пусто во всех редкостях — спин временно недоступен);
  «Выдача приза» (товаром в той же посылке, доставка за счёт магазина, денежной замены нет; товар кончился — приз не
  применяется, напишите нам; если неоплаченный заказ отменён или оплата не прошла, приз можно использовать снова в
  пределах 7 дней, отмена оплаченного заказа приз не возвращает); «Возраст» — `AGE_FORMULA`. Вёрстка — новая система
  (`--x-font-display` 700/600, Onest, `--x-ink*`, таблица без радиусов строк), без `lj-*` и `font-[900]`; `noindex`,
  `revalidate = 60`, без чтения настроек — как сейчас. В шапке файла — пометка «ЧЕРНОВИК: юридический текст, вычитка
  владельцем до включения».

- [ ] **Step 1: Переписать `page.test.tsx`**

Оставить кейсы 29, 33, 39, 43, 48, 60, 94, 119; заменить 54, 69, 76, 85, 105 на:

```ts
it('нет автоспина и «оплаченного заказа»: участвует любой посетитель, спин без покупки', …)
it('приз: вход в кабинет, заказ от 3000 ₽, 7 дней со спина; гость и «Купить в 1 клик» — без приза', …)
it('ограничения: один спин на браузер, три в сутки с IP, один приз на аккаунт, один на телефон', …)
it('товар закончился — «напишите нам»; неоплаченный заказ отменён — приз снова доступен 7 дней, оплаченный — нет', …)
it('вёрстка без lj-классов и font-[900]', …)
```

- [ ] **Step 2: Запустить — падают**

Run: `npm run test -w web -- "app/[locale]/(public)/ruletka-pravila"`
Expected: FAIL — текст версии 1.

- [ ] **Step 3: Переписать страницу, удалить константы v1 из `shared`**

- [ ] **Step 4: Запустить — проходят, плюс сторож 14+ и `sitemap`**

Run: `npm run test -w shared && npm run test -w web -- "app/[locale]/(public)/ruletka-pravila" lib/kidsPositioning.guard.test.ts app/sitemap.test.ts`
Expected: PASS; `grep -rn "AUTOSPIN\|STUCK_FALLBACK" shared web api/src` — пусто.

- [ ] **Step 5: Commit**

```bash
git add "web/app/[locale]/(public)/ruletka-pravila" shared/src/types/roulette*.ts
git commit -m "docs(roulette): правила акции под версию 2 — черновик на вычитку владельцу" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 13: Раздел рулетки в `deploy/README.md`

**Files:**

- Modify: `deploy/README.md` (раздел «Новогодняя рулетка: миграция `AddRoulette1790910000000`», строки ~902–1060 —
  переписать целиком)

**Interfaces:**

- Consumes: SQL таблицы из Task 3 (копия один в один, включая имена ограничений и индексов).
- Produces: раздел по образцу текущего: что создаёт миграция; почему шаги до мёржа обязательны (`up -d` раньше
  `migrate.js`); все `psql` с `-v ON_ERROR_STOP=1`; шаг 1 — владельцы `orders`, `products`, `customers`,
  `order_items`, `site_settings`, `migrations`; шаг 2 — `ALTER … OWNER TO ximishop_user` для них; шаг 3 — колонки и
  бэкфилл (как сейчас); шаг 4 — heredoc одной транзакцией `BEGIN; SET ROLE ximishop_user; DO $$ … $$; DROP TABLE IF
EXISTS order_spins; CREATE TABLE IF NOT EXISTS roulette_spins …; индексы; RESET ROLE; COMMIT;` (`DO` падает с RAISE
  EXCEPTION, если `order_spins` есть и не пуста, — до удаления; `DROP` — на случай, если пустую `order_spins` уже
  создали по инструкции v1);
  шаг 5 — проверка владельца `roulette_spins`; проверка после деплоя. Чек-лист владельца перед включением: вычитать
  `/ruletka-pravila`; выключить рулетку вручную в дату окончания; окно видят все посетители; приз применяется только к
  заказу вошедшего покупателя; неоплаченный заказ, который не оплатился или отменён, приз возвращает сам (V1/R2),
  ручной возврат (`UPDATE roulette_spins SET claimed_order_id = NULL, claimed_at = NULL WHERE claimed_order_id = '<id
  заказа>'`) — только для неоплаченных `failed`/`cancelled`. Откат: выключить рулетку;
  старый код (`main`) таблицу игнорирует, выданные и ещё не использованные призы им не применяются — сказать
  покупателям вручную при обращении; при необходимости `DROP TABLE roulette_spins` и колонки от `supabase_admin`.
  Блоки про `pending`-спины, автоспин и выпуск придержанных заказов — удалить.

- [ ] **Step 1: Проверка-«тест» текста**

Run: `sed -n '/^## Новогодняя рулетка/,/^## Товар: полный заголовок/p' deploy/README.md | grep -n "order_spins\|автоспин\|pending\|roulette_spins"`
Expected сейчас: строки v1 (`order_spins`, `автоспин`, `pending`), `roulette_spins` нет — это «падение».

- [ ] **Step 2: Сверить SQL раздела с миграцией** — `diff` списка колонок/ограничений README и
      `1790910000000-AddRoulette.ts` глазами: имена совпадают.

- [ ] **Step 3: Переписать раздел**

- [ ] **Step 4: Проверить**

Run: команда шага 1 и `npx prettier --check deploy/README.md`
Expected: `roulette_spins` есть, `автоспин` и `pending` нет, `order_spins` — только в `DROP TABLE IF EXISTS order_spins`;
prettier OK.

- [ ] **Step 5: Commit**

```bash
git add deploy/README.md
git commit -m "docs(deploy): рулетка v2 — roulette_spins до мёржа, чек-лист и откат" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 14: Полная проверка, ревью, текст PR

**Files:**

- Create: `/private/tmp/…/scratchpad/pr-roulette-v2.md` (текст PR, не в репозитории)

- [ ] **Step 1: Остатки v1 и заглушки**

Run: `grep -rn "order_spins\|OrderSpin\|spin_pending\|autoSpin\|AUTOSPIN\|roulette:stuck\|PublicOrderSpin\|RouletteBlock" api/src web shared --exclude-dir=node_modules`
`grep -rnE "TODO|test\.(skip|only)|it\.(skip|only)" <изменённые файлы>`
Expected: пусто (кроме `DROP TABLE IF EXISTS "order_spins"` в `down` миграции).

- [ ] **Step 2: Все проверки CI**

Run: `npm run lint && npm run typecheck && npm run test -w shared && npm run test -w web && npm test -w design-tokens && TEST_DATABASE_URL=… npm run test -w api && npx prettier --check .`
Expected: всё PASS, вывод приложить к PR.

- [ ] **Step 3: Проверка в браузере (контроллер)** — сброс `web/.next/dev`, витрина при включённой рулетке в
      локальной базе, 1440 и 375: окно через 6 с на главной, нет на `/checkout`; спин; значок 🎁 на карточке товара над
      панелью покупки; вход → строка приза в drawer; чекаут от 3000 ₽ → строка приза в заказе (админка). Скриншоты
      1440 и 375 — владельцу сразу.

- [ ] **Step 4: Ревью** — `superpowers:requesting-code-review` по всей ветке относительно `main`, затем
      `/security-review` (анонимный эндпоинт, cookie, хеш IP, блокировки чекаута); найденное — исправить отдельными
      коммитами, повторить шаг 2.

- [ ] **Step 5: Текст PR** — цель и ссылка на спеку; что ушло из v1; **до мёржа владелец выполняет шаги раздела
      `deploy/README.md`**; рулетка выходит выключенной; чек-лист владельца (вычитка `/ruletka-pravila`, дата
      окончания); раздел «Решения плана» ниже — владельцу на сверку; проверки с выводом; скриншоты; последняя строка —
      `🤖 Generated with [Claude Code](https://claude.com/claude-code)`. Пуш и PR — только по команде владельца.
