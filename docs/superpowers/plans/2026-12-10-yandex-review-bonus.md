# 500 химикоинов за отзыв в Яндексе — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** покупатель с оплаченным заказом подаёт в кабинете заявку «оставил отзыв в Яндексе», админ подтверждает её в
очереди, на баланс один раз падает 500 химикоинов, покупателю уходит письмо.

**Architecture:** новая таблица `review_bonus_claims` + модуль `api/src/lib/reviewBonus/claims.ts` (вся логика
статусов и начисления), тонкие роуты кабинета и админки поверх него; начисление только через `applyCoinTransaction`.
На витрине — клиентская карточка в кабинете, в админке — серверная страница очереди с клиентскими кнопками и счётчик в
меню. Фича за флагом `review_bonus_enabled` (по умолчанию выключена).

**Tech Stack:** Express + TypeORM (raw SQL) + Postgres, zod, vitest + supertest; Next.js (App Router), React,
testing-library.

**Spec:** `docs/superpowers/specs/2026-12-09-yandex-review-bonus-design.md`

## Global Constraints

- Сумма: `REVIEW_BONUS_COINS = 500`. Вид операции журнала: `'review_bonus'`. Ключ идемпотентности:
  `review_bonus:yandex:<customerId>`. Площадка: `'yandex'`.
- Настройки по умолчанию: `review_bonus_enabled = false`, `review_bonus_yandex_url = 'https://reviews.yandex.ru/shop/ximi4ka.ru'`.
  Ссылка — только `https://` на `yandex.ru` или его поддомене.
- Публично бонус виден, только если `coins_enabled && review_bonus_enabled && url !== ''`.
- Право подать заявку: есть заказ со статусом из `PAID_ORDER_STATUSES` (`paid`, `shipped`, `delivered`) и
  `deleted_at IS NULL`.
- `proof`: после `trim()` 2–300 символов; `reason` отклонения: необязательна, после `trim()` до 300 символов.
- Тексты витрины не просят положительный отзыв: нет слов «звёзд», «оценк», «положительн», «5». Нет «для детей».
- Баланс меняется только `applyCoinTransaction(em, …)` внутри `AppDataSource.transaction`.
- Миграция: `1790950000000-AddReviewBonusClaims` (номер `1790940000000` занят невлитой веткой кэшбека).
- Перед PR: `npm run lint`, `npm run typecheck`, тесты `api` и `web`, `npx prettier --check .` в корне.
- Мёржить в `main` только по команде владельца.

## Review Focus

1. Двойной клик / два параллельных «Подтвердить» по одной заявке — ровно одна запись журнала и одно письмо (Task 3).
2. `proof` вида `javascript:alert(1)` или с HTML — в админке не кликабельная ссылка, в письме экранирован (Task 3, 6).
3. Флаг выключили, а у покупателя открыта страница со старыми настройками — `POST` даёт 404, карточка показывает
   «Бонус сейчас недоступен» и не падает (Task 2, 5).
4. Слияние аккаунтов, у обоих заявки (в том числе обе `approved`) — удаление аккаунта не падает, второго начисления
   нет (Task 4).
5. Покупатель только с `pending`/`cancelled`/`failed` заказами или с удалённым оплаченным заказом — не допускается
   (Task 2).

---

### Task 1: Данные — типы, миграция, сущность, настройки

**Files:**

- Modify: `shared/src/types/coins.ts` (типы ниже; файл остаётся без импортов)
- Create: `api/src/migrations/1790950000000-AddReviewBonusClaims.ts`
- Create: `api/src/entities/ReviewBonusClaim.ts`
- Modify: `api/src/config/dataSource.ts` (добавить сущность в `entities`)
- Modify: `api/src/entities/SiteSettings.ts`, `api/src/routes/admin/settings.ts`, `api/src/routes/public/settings.ts`
- Test: `api/src/entities/ReviewBonusMigration.test.ts`, `api/src/routes/settings.test.ts`

**Interfaces — Produces (в `shared/src/types/coins.ts`):**

```ts
export const REVIEW_BONUS_COINS = 500
export type CoinTransactionKind =
  | 'order_cashback'
  | 'order_cashback_revoke'
  | 'admin_adjust'
  | 'review_bonus'
export type ReviewBonusStatus = 'pending' | 'approved' | 'rejected'
export interface PublicReviewBonus {
  yandexUrl: string
  coins: number
}
export interface AccountReviewBonus {
  status: ReviewBonusStatus | 'none'
  eligible: boolean // есть оплаченный заказ
  proof: string | null
  rejectReason: string | null
  coins: number // REVIEW_BONUS_COINS
}
export interface AdminReviewBonusClaim {
  id: string
  customerId: string
  customerEmail: string | null
  customerTelegram: string | null
  customerName: string | null
  hasPaidOrder: boolean
  proof: string
  status: ReviewBonusStatus
  rejectReason: string | null
  reviewedAt: string | null
  createdAt: string
  updatedAt: string
}
export interface AdminReviewBonusPage {
  items: AdminReviewBonusClaim[]
  total: number
  page: number
  pageSize: number
}
```

Сущность `ReviewBonusClaim` (`review_bonus_claims`): поля по таблице спеки (`id`, `customerId`, `platform`, `proof`,
`status`, `rejectReason`, `reviewedBy`, `reviewedAt`, `coinTransactionId`, `createdAt`, `updatedAt`). Настройки:
`reviewBonusEnabled: boolean`, `reviewBonusYandexUrl: string` (имена свойств = ключи zod в админском роуте). Публичный
ответ получает `reviewBonus: PublicReviewBonus | null`.

Миграция: `CREATE TABLE IF NOT EXISTS`, `FK_review_bonus_claims_customer` на `customers(id)` **без каскада**,
`FK_…_coin_transaction` на `coin_transactions(id)`, `UQ_review_bonus_claims_customer_platform (customer_id, platform)`,
`CHK_review_bonus_claims_status`, `CHK_review_bonus_claims_platform` (`= 'yandex'`),
`IDX_review_bonus_claims_status_updated (status, updated_at)`; две колонки `site_settings` с `ADD COLUMN IF NOT EXISTS`.
`down` — в обратном порядке.

- [ ] **Step 1: Тесты.** `ReviewBonusMigration.test.ts` (по образцу `RouletteMigration.test.ts`): таблица есть; вставка
      второй строки с тем же `(customer_id, 'yandex')` падает с `23505`; `status = 'foo'` падает с `23514`; `DELETE` покупателя
      с заявкой падает с `23503`. В `settings.test.ts` (по образцу теста рулетки, строка ~372):
      `reviewBonusEnabled` по умолчанию `false`, `reviewBonusYandexUrl` по умолчанию
      `'https://reviews.yandex.ru/shop/ximi4ka.ru'`; публично `reviewBonus === null`, пока выключен флаг **или**
      `coins_enabled`; при обоих включённых — `{ yandexUrl, coins: 500 }`; PATCH `reviewBonusYandexUrl:
'https://evil.example/x'` → 400, `'http://yandex.ru/x'` → 400, `'https://reviews.yandex.ru/shop/x'` → 200, `''` → 200 и
      публично `null`; редактор → 403. Восстановить настройки в `afterEach`.
- [ ] **Step 2:** `npm test -w api -- src/entities/ReviewBonusMigration.test.ts src/routes/settings.test.ts` — FAIL.
- [ ] **Step 3:** реализовать типы, миграцию, сущность, регистрацию, колонки, zod (`z.string().trim().refine(isYandexHttpsUrlOrEmpty)`,
      функция `isYandexHttpsUrlOrEmpty(value: string): boolean` рядом в `admin/settings.ts`: пусто, либо `new URL`, протокол
      `https:`, `hostname === 'yandex.ru' || hostname.endsWith('.yandex.ru')`), публичное поле.
- [ ] **Step 4:** тот же прогон — PASS; `npm run typecheck -w api -w shared` — чисто.
- [ ] **Step 5:** commit `feat(coins): таблица заявок и настройки бонуса за отзыв в Яндексе`.

### Task 2: Логика заявок и роут кабинета

**Files:**

- Create: `api/src/lib/reviewBonus/claims.ts`
- Create: `api/src/routes/account/reviewBonus.ts`; Modify: `api/src/routes/account/index.ts`
- Test: `api/src/lib/reviewBonus/claims.test.ts`, `api/src/routes/account-review-bonus.test.ts`

**Interfaces — Produces (`claims.ts`):**

```ts
export const REVIEW_BONUS_PLATFORM = 'yandex'
export function reviewBonusKey(customerId: string): string // `review_bonus:yandex:${customerId}`
export async function isReviewBonusOpen(): Promise<{ open: boolean; yandexUrl: string }> // по getSettings()
export async function hasPaidOrder(em: EntityManager, customerId: string): Promise<boolean>
export async function getAccountReviewBonus(
  em: EntityManager,
  customerId: string,
): Promise<AccountReviewBonus>
export async function submitReviewBonusClaim(
  em: EntityManager,
  customerId: string,
  proof: string,
): Promise<AccountReviewBonus>
```

`submitReviewBonusClaim` (в транзакции, строка заявки `FOR UPDATE`): нет оплаченного заказа → `forbidden('no_paid_order', …)`;
заявка `approved` → `conflict('already_approved', …)`; `pending` → обновить `proof`, `updated_at`; `rejected` или нет
строки → `INSERT … ON CONFLICT (customer_id, platform) DO UPDATE` в `pending` со сбросом `reject_reason`, `reviewed_by`,
`reviewed_at`.

Роут: `GET /review-bonus`, `POST /review-bonus` `{ proof }` (zod `z.string().trim().min(2).max(300)`),
`rateLimit({ limit: 20, windowMs: 60_000 })` на POST, `Cache-Control: no-store`. Выключено (`!isReviewBonusOpen().open`)
→ `notFound('review_bonus_disabled', 'Бонус за отзыв сейчас недоступен')` для обоих методов.

- [ ] **Step 1: Тесты** (`loginAsCustomer`, `customerHeaders`, `seedOrder`, `setCoinsProgram`; флаг бонуса —
      `UPDATE site_settings` в `beforeEach`, возврат в `afterEach`):
  - GET без заказов → `{ status: 'none', eligible: false, proof: null, rejectReason: null, coins: 500 }`;
  - POST без оплаченного заказа → 403 `no_paid_order`; с заказами `pending`, `cancelled`, `failed` и с `paid`, у которого
    `deleted_at` задан, → тоже 403; с `delivered` → 200 и `status: 'pending'`;
  - POST `proof: ' a '` → 400; 301 символ → 400; без сессии → 401; без CSRF → 403;
  - повторный POST в `pending` меняет `proof`, строк в таблице одна;
  - заявка `rejected` (выставить SQL) → POST возвращает `pending`, `rejectReason: null`;
  - заявка `approved` → POST 409 `already_approved`;
  - флаг выключен → GET и POST 404 `review_bonus_disabled`; `coins_enabled = false` → тоже 404;
  - чужая заявка не видна: покупатель B получает `status: 'none'`.
- [ ] **Step 2:** `npm test -w api -- src/routes/account-review-bonus.test.ts` — FAIL.
- [ ] **Step 3:** реализовать `claims.ts` (часть Task 2) и роут.
- [ ] **Step 4:** PASS.
- [ ] **Step 5:** commit `feat(account): заявка на бонус за отзыв в Яндексе`.

### Task 3: Админка api — очередь, подтверждение, отклонение, письма

**Files:**

- Modify: `api/src/lib/reviewBonus/claims.ts`
- Create: `api/src/lib/mail/reviewBonusEmail.ts`
- Create: `api/src/routes/admin/reviewBonus.ts`; Modify: `api/src/app.ts` (`app.use('/api/admin/review-bonus', adminReviewBonusRouter)`)
- Test: `api/src/routes/admin-review-bonus.test.ts`, `api/src/lib/mail/reviewBonusEmail.test.ts`

**Interfaces:**

- Consumes: Task 1 типы, Task 2 `reviewBonusKey`, `REVIEW_BONUS_PLATFORM`.
- Produces:

```ts
// claims.ts
export interface ReviewDecision {
  claim: AdminReviewBonusClaim
  changed: boolean
  balance: number | null
}
export async function listReviewBonusClaims(
  em: EntityManager,
  opts: { status: ReviewBonusStatus; page: number },
): Promise<AdminReviewBonusPage> // pageSize 50, ORDER BY updated_at DESC, id DESC
export async function countPendingReviewBonusClaims(em: EntityManager): Promise<number>
export async function approveReviewBonusClaim(
  em: EntityManager,
  claimId: string,
  adminUserId: string,
): Promise<ReviewDecision>
export async function rejectReviewBonusClaim(
  em: EntityManager,
  claimId: string,
  adminUserId: string,
  reason: string | null,
): Promise<ReviewDecision>
// reviewBonusEmail.ts
export function reviewBonusApprovedEmail(input: {
  to: string
  webOrigin: string
  coins: number
  balance: number
}): MailMessage
export function reviewBonusRejectedEmail(input: {
  to: string
  webOrigin: string
  reason: string | null
}): MailMessage
```

`approveReviewBonusClaim` (в транзакции, заявка `FOR UPDATE`): нет → `notFound`; `approved` → `changed: false`;
`rejected` → `conflict('not_pending', …)`; если у покупателя уже есть операция `kind = 'review_bonus'` (любой ключ —
перенесённая слиянием) → `approved` с её id, `changed: false`; иначе `applyCoinTransaction({ amount: REVIEW_BONUS_COINS,
kind: 'review_bonus', idempotencyKey: reviewBonusKey(customerId), adminUserId, comment: 'Отзыв в Яндексе' })`, статус
`approved`, `reviewed_*`, `coin_transaction_id`, `changed: applied`. `rejectReviewBonusClaim`: только из `pending`, иначе
`conflict('already_approved' | 'not_pending', …)`.

Роут (`requireAdminAuth`, `requireCsrfToken`, `requireRole('admin')`): `GET /?status=&page=` → `{ data: AdminReviewBonusPage }`;
`GET /count` → `{ data: { pending } }`; `POST /:id/approve`; `POST /:id/reject` `{ reason? }`. После коммита, если
`changed` и у покупателя есть email, — `getMailer()?.send(...)` (`webOrigin = process.env.WEB_ORIGIN ?? ''`); ошибка
отправки ловится, `console.error('review-bonus: письмо', maskEmail(to), mailErrorCode)`, ответ всё равно 200.

Письма (тексты фиксированы):

- подтверждение: тема `500 химикоинов за отзыв начислены`; текст: «Спасибо за отзыв о Химичке в Яндексе! Мы
  начислили {coins} химикоинов, на балансе сейчас {balance}. Химикоины можно потратить на наборы и реактивы: {webOrigin}/catalog»;
- отклонение: тема `Не нашли ваш отзыв в Яндексе`; текст: «Мы не нашли ваш отзыв о Химичке в Яндексе, поэтому пока не
  начислили химикоины.» + `Причина: {reason}` (если есть) + «Если отзыв уже опубликован, поправьте заявку в личном
  кабинете: {webOrigin}/account». HTML через `escapeHtml` из `lib/notifications/format.ts`.

- [ ] **Step 1: Тесты:**
  - список по умолчанию — только `pending`, новые сверху, с `hasPaidOrder` и контактами; `?status=approved` работает;
  - `count` = число `pending`;
  - approve: баланс +500, одна запись `coin_transactions` с `kind: 'review_bonus'` и ключом
    `review_bonus:yandex:<customerId>`, `MemoryMailer.sent` — одно письмо с темой выше;
  - два параллельных approve (`Promise.all`) → оба 200, одна запись журнала, одно письмо;
  - повторный approve → 200, `changed: false`, писем не прибавилось;
  - approve отклонённой → 409 `not_pending`; reject подтверждённой → 409 `already_approved`;
  - reject с `reason` → статус `rejected`, письмо с причиной; `reason` 301 символ → 400;
  - покупатель без email (только Telegram) → approve 200, писем 0;
  - mailer бросает ошибку → approve всё равно 200 и начисление есть;
  - редактор → 403 на все маршруты; неизвестный id → 404; не-uuid → 400.
  - `reviewBonusEmail.test.ts`: `reason: '<b>x</b>'` в `html` экранирован; в тексте нет «звёзд/оценк/положительн».
- [ ] **Step 2:** `npm test -w api -- src/routes/admin-review-bonus.test.ts src/lib/mail/reviewBonusEmail.test.ts` — FAIL.
- [ ] **Step 3:** реализовать.
- [ ] **Step 4:** PASS.
- [ ] **Step 5:** commit `feat(admin): очередь заявок на бонус за отзыв`.

### Task 4: Слияние аккаунтов

**Files:**

- Modify: `api/src/lib/reviewBonus/claims.ts`, `api/src/lib/account/customers.ts` (вызов рядом с `mergeRouletteSpins`, до `repo.delete`)
- Test: `api/src/lib/reviewBonus/merge.test.ts`

**Interfaces — Produces:** `export async function mergeReviewBonusClaims(em: EntityManager, keepId: string, dropId: string): Promise<void>`
— правило из раздела «Слияние аккаунтов» спеки: у одного — перенос; у обоих — остаётся строка с лучшим статусом
(`approved` > `pending` > `rejected`), при равенстве — у `keep`; выжившая строка получает `customer_id = keepId`;
если выжил `pending` у `keep`, а у `drop` был `approved` — выжившая становится `approved` с `coin_transaction_id` от `drop`.

- [ ] **Step 1: Тесты** (вызывать `mergeCustomers` в `AppDataSource.transaction`): заявка только у drop → у keep;
      pending(keep)+approved(drop) → одна строка `approved` у keep, затем `approveReviewBonusClaim` даёт `changed: false` и
      записей `review_bonus` у keep ровно одна; approved+approved → одна строка, баланс keep = сумма (ничего не снято);
      rejected(keep)+pending(drop) → pending у keep; без заявок — слияние как раньше.
- [ ] **Step 2:** `npm test -w api -- src/lib/reviewBonus/merge.test.ts` — FAIL (удаление drop падает на FK).
- [ ] **Step 3:** реализовать, вставить вызов.
- [ ] **Step 4:** PASS; плюс прогон существующих тестов слияния `npm test -w api -- src/lib/account` — PASS.
- [ ] **Step 5:** commit `feat(account): перенос заявки на бонус при слиянии аккаунтов`.

### Task 5: Витрина — карточка в кабинете

**Files:**

- Modify: `web/lib/api.ts` (`PublicSettings.reviewBonus?: PublicReviewBonus | null`), `web/lib/accountApi.ts`, `web/lib/coins.ts`
- Create: `web/app/[locale]/(public)/account/_components/ReviewBonusCard.tsx`
- Modify: `web/app/[locale]/(public)/account/(authed)/page.tsx`
- Test: `web/app/[locale]/(public)/account/_components/ReviewBonusCard.test.tsx`, `web/lib/coins.test.ts` (если есть, иначе рядом)

**Interfaces:**

- Produces: `getReviewBonus = () => call<AccountReviewBonus>('/api/account/review-bonus')`,
  `submitReviewBonus = (proof: string) => post<AccountReviewBonus>('/api/account/review-bonus', { proof })`;
  `ReviewBonusCard({ bonus }: { bonus: PublicReviewBonus })`; `coinOperationLabel('review_bonus', null) === 'Отзыв в Яндексе'`.
- Страница кабинета: одно чтение `getPublicSettings()`, `reviewBonus` передаётся в карточку; при `null` карточки нет.
  Место — под рядом `CoinsCard`/`LearnBanner`, перед `MaterialsLink`.

Тексты (фиксированы):

- заголовок: «500 химикоинов за отзыв в Яндексе» (число из `bonus.coins`);
- не допущен (`eligible: false`): «Станет доступно после первого оплаченного заказа.» — без кнопки и формы;
- `none`/`rejected`: «Расскажите честно, как вам наборы, — подойдёт любой отзыв. После проверки начислим {coins}
  химикоинов.»; кнопка-ссылка «Написать отзыв в Яндексе» (`href = bonus.yandexUrl`, `target="_blank"`,
  `rel="noopener noreferrer"`); поле с подписью «Имя, под которым вы оставили отзыв, или ссылка на него»; кнопка
  «Отправить на проверку»; при `rejected` над формой «Не нашли отзыв.» + причина, если есть;
- `pending`: «Проверяем отзыв. Яндекс публикует отзывы после модерации, обычно это несколько дней.» + «Вы указали:
  {proof}» + ссылка-кнопка «Поправить» (раскрывает форму с текущим `proof`);
- `approved`: одна строка «Спасибо за отзыв! {coins} химикоинов начислены.»;
- ответ 404 `review_bonus_disabled` → «Бонус за отзыв сейчас недоступен.»; другая ошибка загрузки → «Не удалось
  загрузить» + «Повторить» (как в `CoinsCard`); ошибка отправки → текст ошибки `role="alert"`, ввод сохраняется.

- [ ] **Step 1: Тесты** (mock `@/lib/accountApi` как в `CoinsCard.test.tsx`): каждое состояние выше по тексту;
      ссылка ведёт на `bonus.yandexUrl` с `target="_blank"`; отправка вызывает `submitReviewBonus('Иван П.')` и
      показывает состояние `pending`; кнопка отправки неактивна, пока `proof.trim().length < 2`; 404 → «сейчас недоступен»;
      во всём отрендеренном тексте всех состояний нет `/звёзд|оценк|положительн/i`; `coinOperationLabel('review_bonus', null)`.
- [ ] **Step 2:** `npm test -w web -- "app/[locale]/(public)/account/_components/ReviewBonusCard.test.tsx"` — FAIL.
- [ ] **Step 3:** реализовать (стили — как `CoinsCard`: `CARD_CLASS`, `Button`, `ERROR_CLASS`).
- [ ] **Step 4:** PASS; `npm run typecheck -w web` — чисто.
- [ ] **Step 5:** commit `feat(account): карточка бонуса за отзыв в кабинете`.

### Task 6: Админка web — настройки, очередь, счётчик

**Files:**

- Modify: `web/lib/adminApi.ts` (`SiteSettings` + 2 поля; функции ниже), `web/components/admin/SettingsForm.tsx`,
  `web/components/admin/AdminShell.tsx`, `web/app/admin/(authed)/adminOnlyPages.test.tsx`
- Create: `web/app/admin/(authed)/review-bonus/page.tsx`, `web/app/admin/(authed)/review-bonus/ReviewBonusActions.tsx`,
  `web/app/admin/(authed)/review-bonus/proofLink.ts`
- Test: `web/components/admin/SettingsForm.test.tsx`, `web/app/admin/(authed)/review-bonus/ReviewBonusActions.test.tsx`,
  `web/app/admin/(authed)/review-bonus/proofLink.test.ts`, `web/components/admin/AdminShell.test.tsx` (создать, если нет)

**Interfaces — Produces:**

```ts
// adminApi.ts
adminReviewBonusCount(): Promise<{ pending: number }>
adminApproveReviewBonus(id: string): Promise<AdminReviewBonusClaim>
adminRejectReviewBonus(id: string, reason: string | null): Promise<AdminReviewBonusClaim>
// proofLink.ts — ссылка только для http(s), иначе null
export function proofHref(proof: string): string | null
```

- Настройки: в секции «Химикоины» чекбокс `id="review-bonus-enabled"` «Бонус за отзыв в Яндексе (500 химикоинов)» и
  поле «Ссылка на отзывы в Яндексе» (`id="review-bonus-url"`); клиентская проверка той же логикой, что в api (https +
  yandex.ru), ошибка через `setFormError`.
- Страница `/admin/review-bonus`: обёртка `<AdminOnly>` без своих запросов (как `customers/page.tsx`); вкладки
  «Ждут проверки / Подтверждены / Отклонены» ссылками `?status=`; сверху ссылка «Открыть отзывы в Яндексе»
  (`reviewBonusYandexUrl` из админских настроек, `target="_blank"`); таблица: дата подачи, покупатель (ссылка на
  `/admin/customers/[id]`, email или @telegram или имя), пометка «нет оплаченных заказов», что прислал (`proofHref` →
  ссылка `rel="noopener noreferrer"`, иначе текст), действия (`ReviewBonusActions` только для `pending`, причина для
  `rejected`). Пагинация по образцу покупателей.
- `ReviewBonusActions({ id })`: «Подтвердить»; «Отклонить» раскрывает поле «Причина (увидит покупатель)» и кнопку
  «Отклонить заявку»; на время запроса кнопки неактивны; после успеха `router.refresh()`; ошибка — `role="alert"`.
- `AdminShell`: пункт `{ href: '/admin/review-bonus', label: 'Отзывы за химикоины', adminOnly: true }`; у пункта число
  ожидающих (если > 0) из `adminReviewBonusCount()`, запрос в `useEffect` только при `admin.role === 'admin'`,
  ошибка запроса — числа просто нет.

- [ ] **Step 1: Тесты:** `proofHref('https://reviews.yandex.ru/x')` → тот же URL; `'javascript:alert(1)'`,
      `'Иван П.'`, `'<img src=x>'` → `null`; `ReviewBonusActions` — подтверждение вызывает API и `refresh`, отклонение
      передаёт обрезанную причину или `null`, двойной клик — один вызов; `SettingsForm` — патч содержит
      `reviewBonusEnabled` и `reviewBonusYandexUrl`, `https://evil.example` → ошибка формы и `adminUpdateSettings` не
      вызван (добавить поля в `baseSettings`); `adminOnlyPages.test.tsx` — новая страница обёрнута `AdminOnly`, `fetch` не
      вызывался; `AdminShell` — редактор не видит пункт и запрос `count` не уходит, админ видит «Отзывы за химикоины» и
      число 3 при `{ pending: 3 }`.
- [ ] **Step 2:** прогон этих файлов — FAIL.
- [ ] **Step 3:** реализовать.
- [ ] **Step 4:** PASS; `npm run typecheck -w web`, `npm run lint -w web` — чисто.
- [ ] **Step 5:** commit `feat(admin): раздел «Отзывы за химикоины» и настройки бонуса`.

### Task 7: Проверка целиком

- [ ] **Step 1:** в корне `npm run lint`, `npm run typecheck`, `npm test -w api`, `npm test -w shared --if-present`,
      `npm test -w web`, `npx prettier --check .` — всё зелёное.
- [ ] **Step 2:** локальный сайт из worktree (память `worktree-local-preview-setup`: свой `.env`, `migration:run` на
      dev-базе), включить химикоины и бонус в админке, пройти путь: кабинет без заказа → «станет доступно»; с оплаченным
      заказом → заявка → `/admin/review-bonus` → подтвердить → баланс +500, строка «Отзыв в Яндексе» в истории, письмо в
      логе MemoryMailer. Скриншоты кабинета 1440 и 375 и страницы админки отправить владельцу (`SendUserFile`).
- [ ] **Step 3:** проверить в браузере, ведёт ли `https://reviews.yandex.ru/shop/ximi4ka.ru` сразу к форме отзыва;
      результат — в описание PR (вопрос из спеки).
- [ ] **Step 4:** ревью всей ветки свежим ревьюером + `/security-review` (деньги-эквивалент и пользовательский ввод).
- [ ] **Step 5:** PR в `main` с описанием: что включить владельцу (флаг в настройках), что фича выходит выключенной.
      Не мёржить без команды владельца.
