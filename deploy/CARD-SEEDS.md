# Данные карточек товаров: одноразовые `apply-*` скрипты

Состав, характеристики и описания некоторых карточек вносятся в БД не миграциями и не при
деплое, а отдельными одноразовыми скриптами. **Мёрж в `main` выкатывает только код: данные
в прод-БД появятся лишь после запуска скрипта на сервере.** Так «Состав» мини-химички и
электрохимички оказался в `main`, но на витрине был пуст, пока скрипты не запустили (11.10.2026).

Общий ранбук сервера — [`README.md`](README.md); запуск сидов в контейнере описан в
[`SEO-LAUNCH.md`](SEO-LAUNCH.md), раздел «Как запускать в контейнере». Ходить на прод-сервер и
в прод-БД — только по явной команде владельца в чате.

## Скрипты

| npm-скрипт (ноутбук)            | Команда в контейнере                                      | Карточка (slug)                                  | Что пишет                                                                                                   |
| ------------------------------- | --------------------------------------------------------- | ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| `apply:mini-himichka-card`      | `node api/dist/seeds/apply-mini-himichka-card.js`         | `mini-himichka`                                  | блоки «Состав» и «Характеристики»                                                                           |
| `apply:electro-card`            | `node api/dist/seeds/apply-electro-card.js`               | `elektrohimichka`                                | блоки «Состав» и «Характеристики»                                                                           |
| `apply:himichka-30-composition` | `node api/dist/seeds/apply-himichka-30-composition.js`    | `himichka-30`                                    | блоки «Состав» и «Характеристики»                                                                           |
| `apply:oge-card`                | `node api/dist/seeds/apply-oge-card.js`                   | `bolshoi-nabor-dlya-oge`                         | **фото** (`product_images`), короткое и мета-описание, подробное описание, FAQ                              |
| `apply:reagent-concentrations`  | `node api/dist/seeds/apply-reagent-concentrations.js`     | все товары, статьи, страницы, категории          | проценты растворов в текстах — по этикеткам                                                                 |
| `apply:reagent-renders`         | `node api/dist/seeds/apply-reagent-renders.js`            | 25 реактивов, список в `_lib/reagent-renders.ts` | **главное фото** (`product_images`) — новые рендеры флаконов                                                |
| `apply:heo-combo`               | `node api/dist/seeds/apply-heo-combo.js --publish`        | `himichka-elektro-oge` (новый товар)             | **создаёт** комбо «Химичка 3.0 + Электро + ОГЭ» в «Комбо»: цена, фото, тексты, FAQ; существующий не трогает |
| `apply:after-black-friday`      | `node api/dist/seeds/apply-after-black-friday.js`         | 4 набора, 4 комбо наборов, 2 комбо реактивов     | **цены** без зачёркнутых и **главное фото** наборов и комбо — откат «Чёрной пятницы» 30.11.2026             |
| `apply:new-year-catalog`        | `node api/dist/seeds/apply-new-year-catalog.js --publish` | 7 новых товаров + `tri-kisloti`                  | **создаёт** проволоку, раствор иодата, три мини-комплекта, открытку и упаковку; `tri-kisloti` → 555 ₽       |
| `apply:image-transparency`      | `node api/dist/seeds/apply-image-transparency.js`         | все фото товаров (`product_images`)              | **помечает фото без фона** — карточка ставит их «как набор»; после выкатки и после сидов, меняющих фото     |

Исходники — `api/src/seeds/apply-*.ts`, данные наборов — `api/src/seeds/_lib/*-card.ts`.
Что нового в составе набора — правится там, затем мёрж, затем повторный запуск скрипта.

Свойства всех скриптов:

- **Идемпотентны.** Прежние блоки «Состав» и «Характеристики» вырезаются и заменяются свежими,
  дублей нет. Остальное описание, цена, SEO-поля не трогаются (`apply:oge-card` дополнительно
  заменяет фото, короткое и мета-описание, смотрите «Осторожно» ниже).
- **`--dry-run`** читает БД, печатает значение «до» и ничего не пишет.
- **В боевом режиме тоже печатают значение «до»** (JSON в логе): сохраните вывод, по нему
  делается откат.
- Нет карточки с таким slug — скрипт падает с ошибкой «Товар … не найден в БД», запись
  откатывается (всё в одной транзакции).
- Точка входа — `main()` на верхнем уровне файла, `tsx` и `api/data` в контейнере не нужны.

## Запуск на проде

```bash
cd /opt/ximishop/app
C="docker compose --env-file deploy/web.env -f deploy/docker-compose.yml"

# 1. Dry-run: карточка найдена, что лежит сейчас (вывод сохранить для отката)
$C exec -T ximishop-api node api/dist/seeds/apply-electro-card.js --dry-run 2>&1 | tee -a /root/backups/card-seeds.log

# 2. Запись
$C exec -T ximishop-api node api/dist/seeds/apply-electro-card.js 2>&1 | tee -a /root/backups/card-seeds.log

# 3. Проверка в БД: блоки на месте (ожидаем t)
docker exec -i supabase-db psql -U supabase_admin -d ximi4ka_shop -At \
  -c "SELECT slug, jsonb_array_length(long_description_blocks),
             long_description_blocks::text LIKE '%Состав%'
         AND long_description_blocks::text LIKE '%Характеристики%'
        FROM products WHERE slug = 'elektrohimichka';"
```

Для другой карточки меняется только имя файла в `node api/dist/seeds/apply-….js`
(slug — в таблице выше). Скрипт запускается после автодеплоя: пока контейнер не пересоздан,
нового файла в `api/dist/seeds/` ещё нет (`ls api/dist/seeds | grep card`).

### Проверка на витрине

Страницы кешируются на минуту (`s-maxage=60`, ISR), так что обновление видно со следующего
запроса:

```bash
curl -s https://ximi4ka.ru/product/elektrohimichka | grep -o 'Размер коробки\|Реактивов в наборе' | sort | uniq -c
```

Адрес карточки — `/product/<slug>` (не `/catalog/<slug>`: там 404).

## Комбо «Химичка 3.0 + Электро + ОГЭ» (`apply:heo-combo`)

Не похож на остальные скрипты: **создаёт** товар `himichka-elektro-oge` один раз и больше его не трогает (повторный
запуск печатает `action: "exists"`); дальнейшие правки — в админке. Публикация сразу (`--publish`) — по команде
владельца от 29.11.2026; без флага товар создаётся черновиком. Статус наличия копируется у наборов один раз при
создании, дальше ведётся вручную.

```bash
# 1. Dry-run: проверить цену, зачёркнутую цену, вес (ожидаем ~3600), коробки, статус и число фото (3)
$C exec -T ximishop-api node api/dist/seeds/apply-heo-combo.js --dry-run --publish 2>&1 | tee -a /root/backups/card-seeds.log
# 2. Создание
$C exec -T ximishop-api node api/dist/seeds/apply-heo-combo.js --publish 2>&1 | tee -a /root/backups/card-seeds.log
# 3. Методички комбо в «Моих материалах» (идемпотентно, порядок — deploy/MATERIALS.md)
$C exec -T ximishop-api node api/dist/seeds/apply-materials-methodichki.js 2>&1 | tee -a /root/backups/card-seeds.log
```

Откат: удалить товар в админке.

## Концентрации растворов по этикеткам (`apply:reagent-concentrations`)

29.11.2026 владелец подтвердил: актуальны проценты на этикетках новых флаконов, на сайте они устарели. Скрипт правит
процент, стоящий вплотную к названию реактива, во всех текстах БД: товары (название, короткое и мета-описание,
мета-заголовок, блоки, переводы), статьи вместе с черновиками, CMS-страницы, категории. В карточке самого реактива
правятся ещё «концентрация раствора — N%» и «разбавлен до N%». Проценты больше 20 (чистота вещества) не трогаются.
Таблица «реактив → процент этикетки» — `api/src/seeds/_lib/reagent-concentrations.ts`.

По публичным данным прода на 29.11.2026 ожидается **99 правок**: 8 карточек реактивов (BaCl₂ 3→5%, Al₂(SO₄)₃,
FeSO₄, FeCl₃, (NH₄)₂CO₃, CoSO₄ 5→7%, NaOH и H₂SO₄ 7→10%) плюс K₃PO₄ (в описании 3% при названии 5%); упоминания этих
растворов в карточке перманганата; составы «Химичка 3.0», «Мини-Химичка», «Химичка ОГЭ», «Запас всех реактивов»,
«Запас реактивов по 1 шт»; 7 статей блога. Данные репозитория (`api/data/seo-*.json`, составы в
`_lib/*-card.ts`) исправлены тем же правилом, так что повторный импорт или `apply:*-card` старые цифры не вернёт.

Файлы данных не нужны, скрипт запускается сразу после автодеплоя:

```bash
cd /opt/ximishop/app
C="docker compose --env-file deploy/web.env -f deploy/docker-compose.yml"

# 1. Dry-run: каждая правка с контекстом (ожидаем около 99), вывод сохранить — в нём прежние значения
$C exec -T ximishop-api node api/dist/seeds/apply-reagent-concentrations.js --dry-run 2>&1 | tee -a /root/backups/card-seeds.log

# 2. Запись (одна транзакция)
$C exec -T ximishop-api node api/dist/seeds/apply-reagent-concentrations.js 2>&1 | tee -a /root/backups/card-seeds.log

# 3. Повтор ничего не находит: ждём "rows":0
$C exec -T ximishop-api node api/dist/seeds/apply-reagent-concentrations.js --dry-run 2>&1 | grep -o '"rows":[0-9]*'
curl -s https://ximi4ka.ru/product/sernaya-kislota | grep -o 'Серная кислота 10%, 65 мл' | head -1
```

Откат — по полю `before` в логе (прежние значения изменённых полей каждой строки), вручную через `psql`.
Заказы хранят название товара на момент покупки, их скрипт не трогает.

## Рендеры реактивов (`apply:reagent-renders`)

Меняет первое по `sort_order` фото у 25 реактивов на рендеры флаконов. Файлы — `api/data/reagent-renders/<slug>.webp`
(в гите, 1200×1200), скрипт копирует их в том uploads (`/app/api/uploads/reagents/<slug>-<хеш>.webp`) и меняет только
`url`; alt, порядок и остальные фото не трогаются. Нет хоть одной карточки или файла — падает до записи. Флаги:
`--dry-run`, `--only=slug1,slug2` (только перечисленные карточки). Повторный запуск ничего не меняет.

Каталога `api/data` в контейнере нет: файлы копируются вручную после автодеплоя (каталог живёт в слое контейнера и
пропадает при следующем деплое, это не страшно — скрипт нужен один раз).

```bash
cd /opt/ximishop/app
C="docker compose --env-file deploy/web.env -f deploy/docker-compose.yml"

# пользователь node не может создать /app/api/data — каталог создаётся от root (проверено 29.11.2026)
docker exec -u 0 ximishop-api sh -c "mkdir -p /app/api/data && chown node:node /app/api/data"
docker cp api/data/reagent-renders ximishop-api:/app/api/data/reagent-renders

# 1. Dry-run: все 25 карточек найдены, прежние адреса фото (вывод сохранить — по нему откат)
$C exec -T ximishop-api node api/dist/seeds/apply-reagent-renders.js --dry-run 2>&1 | tee -a /root/backups/card-seeds.log

# 2. Запись (все 25 или часть: --only=nitrat-serebra,iodid-kaliya)
$C exec -T ximishop-api node api/dist/seeds/apply-reagent-renders.js 2>&1 | tee -a /root/backups/card-seeds.log

# 3. Проверка: ожидаем 25
docker exec -i supabase-db psql -U supabase_admin -d ximi4ka_shop -At \
  -c "SELECT count(*) FROM product_images WHERE url LIKE '/uploads/reagents/%';"
curl -s https://ximi4ka.ru/product/nitrat-serebra | grep -o '/uploads/reagents/[a-z0-9-]*\.webp' | head -1
```

Если запись падает с `EACCES` на `/app/api/uploads/reagents` — права тома, как в шаге 3 `SEO-LAUNCH.md`
(**не проверено на сервере**): `docker exec -u 0 ximishop-api chown -R node:node /app/api/uploads`.

Откат одной карточки — прежний адрес из поля `before.url` в логе:

```bash
docker exec -i supabase-db psql -U supabase_admin -d ximi4ka_shop -c "UPDATE product_images SET url = '<before.url>' WHERE url = '<after из лога>';"
```

Старые файлы `uploads/tilda/*` скрипт не удаляет, так что откат возвращает картинку сразу.

## После «Чёрной пятницы» (`apply:after-black-friday`)

Решение владельца от 30.11.2026. Одна транзакция, данные — `api/src/seeds/_lib/after-black-friday.ts`:

- цены: Химичка 3.0 — 3299, Электрохимичка — 3199, Мини — 1699, ОГЭ — 3690, Химичка + Электро — 5990, все три — 6990,
  Химичка + Электро + ОГЭ — 8400, все четыре (`all-4-kits`) — 9990, все реактивы по 1 шт (`zapas-reaktivov-1`) — 4400,
  все реактивы по 2 шт (`zapas-vseh-reaktivov`) — 8400; **зачёркнутая цена обнуляется у всех десяти** (сравнение
  остаётся только с WB, `web/lib/wbPrices.ts`);
- главное фото семи наборов и комбо — новые фото коробок из `api/data/kit-covers/<slug>.webp` (в гите, 1200×1200),
  копируются в том uploads (`/app/api/uploads/kits/<slug>-<хеш>.webp`); у комбо `himichka-elektro-oge` три фото
  наборов меняются на их новые обложки, `og_image` — вслед за фото. Остальные фото, alt и порядок не трогаются,
  у реактивов фото не меняется.

Нет хоть одного товара или файла — падает до записи. Повторный запуск ничего не меняет. Скрипт запускается после
автодеплоя PR (новый файл в `api/dist/seeds/`).

```bash
cd /opt/ximishop/app
C="docker compose --env-file deploy/web.env -f deploy/docker-compose.yml"

# 0. Бэкап базы
docker exec supabase-db pg_dump -U supabase_admin -Fc ximi4ka_shop > /root/backups/ximi4ka_shop.before-after-bf-2026-11-30.dump

# 1. Файлы обложек в контейнер (каталога api/data там нет)
docker exec -u 0 ximishop-api sh -c "mkdir -p /app/api/data && chown node:node /app/api/data"
docker cp api/data/kit-covers ximishop-api:/app/api/data/kit-covers

# 2. Dry-run: все десять товаров найдены; from/compareAtFrom и before — прежние значения (вывод сохранить — по нему откат)
$C exec -T ximishop-api node api/dist/seeds/apply-after-black-friday.js --dry-run 2>&1 | tee -a /root/backups/card-seeds.log

# 3. Запись
$C exec -T ximishop-api node api/dist/seeds/apply-after-black-friday.js 2>&1 | tee -a /root/backups/card-seeds.log

# 4. Проверка: цены, зачёркнутых нет, обложки на месте
docker exec -i supabase-db psql -U supabase_admin -d ximi4ka_shop -At \
  -c "SELECT p.slug, p.price_rub, p.compare_at_price_rub, i.url
        FROM products p
        LEFT JOIN LATERAL (SELECT url FROM product_images WHERE product_id = p.id ORDER BY sort_order LIMIT 1) i ON true
       WHERE p.slug IN ('himichka-30','elektrohimichka','mini-himichka','bolshoi-nabor-dlya-oge',
                        'himichka-i-elektrohimichka','vse-tri-nabora','himichka-elektro-oge','all-4-kits',
                        'zapas-reaktivov-1','zapas-vseh-reaktivov') ORDER BY p.slug;"
curl -s https://ximi4ka.ru/api/public/products/himichka-30 | grep -o '"priceRub":[0-9]*,"compareAtPriceRub":[a-z0-9]*'
```

Если запись падает с `EACCES` на `/app/api/uploads/kits` — `docker exec -u 0 ximishop-api chown -R node:node /app/api/uploads`.

Откат цен — значения `from`/`compareAtFrom` из лога (`UPDATE products SET price_rub = …, compare_at_price_rub = … WHERE
slug = '…'`), фото — как у рендеров реактивов выше (`before.url` вместо `after`). Старые файлы скрипт не удаляет.

## Новогодний каталог (`apply:new-year-catalog`)

PR «Новогодний каталог и добавки к заказу». Одна транзакция, данные — `api/src/seeds/_lib/new-year-catalog.ts` и
`shared/src/types/miniKits.ts`. **Создаёт** семь товаров, если их нет: `mednaya-provoloka` (69 ₽), `rastvor-iodata-kaliya`
(209 ₽), `mini-nabor` (555 ₽), `ovr-nabor` (666 ₽), `cvetnye-reaktivy` (777 ₽) — в категории «Реактивы»; `otkrytka`
(50 ₽, 20 г) и `podarochnaya-upakovka` (250 ₽, 150 г) — без категории, с `is_addon = true`. Вес проволоки и раствора —
как у `gidrosulfat-natriya` и `gidroksid-natriya`, вес и места комплектов — сумма их состава (из БД на момент запуска).
Существующим товарам трогает только цену: `tri-kisloti` → 555 ₽ (зачёркнутая цена обнуляется), у открытки и упаковки
ещё флаг `is_addon`; всё, что правили в админке, остаётся. Без `--publish` новые товары — черновики (тексты сессии
публикуются после вычитки владельцем, WORKFLOW, правило 8).

Нет компонента комплекта, аналога (`gidrosulfat-natriya`, `gidroksid-natriya`), `tri-kisloti`, категории `reagents`
или слаг мягко удалён — скрипт падает до записи. Скрипт запускается после автодеплоя PR (миграция `is_addon` к этому
моменту уже применена).

```bash
cd /opt/ximishop/app
C="docker compose --env-file deploy/web.env -f deploy/docker-compose.yml"

# 0. Бэкап базы
docker exec supabase-db pg_dump -U supabase_admin -Fc ximi4ka_shop > /root/backups/ximi4ka_shop.before-new-year-catalog-2026-12.dump

# 1. Dry-run: 7 строк «товар создан» (веса: mini-nabor — сумма состава), одна смена цены tri-kisloti (from/compareAtFrom — для отката)
$C exec -T ximishop-api node api/dist/seeds/apply-new-year-catalog.js --dry-run --publish 2>&1 | tee -a /root/backups/card-seeds.log

# 2. Запись
$C exec -T ximishop-api node api/dist/seeds/apply-new-year-catalog.js --publish 2>&1 | tee -a /root/backups/card-seeds.log

# 3. Проверка: семь слагов, цены, флаги, цена tri-kisloti
docker exec -i supabase-db psql -U supabase_admin -d ximi4ka_shop -At \
  -c "SELECT slug, sku, price_rub, compare_at_price_rub, is_addon, is_published, weight_g, loose_units
        FROM products
       WHERE slug IN ('mednaya-provoloka','rastvor-iodata-kaliya','mini-nabor','ovr-nabor','cvetnye-reaktivy',
                      'otkrytka','podarochnaya-upakovka','tri-kisloti') ORDER BY slug;"
```

Ожидаем 8 строк: семь новых (`is_addon = t` только у `otkrytka` и `podarochnaya-upakovka`) и `tri-kisloti` с `555` и пустой
зачёркнутой ценой.

Повторный запуск не создаёт дублей, но **не безвреден**: у товаров, которыми владеет сид (четыре комплекта включая
`tri-kisloti`, проволока, раствор и две добавки), он возвращает цены к значениям из спеки, а при смене цены очищает
`compareAtPriceRub`; существующий товар со слагом `otkrytka` или `podarochnaya-upakovka` переводит в `is_addon = true`.
Цены, которые владелец правил в админке на этих товарах, повторный запуск перезапишет. Перед любым повторным запуском —
сначала `--dry-run` и прочитать его вывод.

Откат: **без `DELETE`**. `product_category_links.product_id` — `ON DELETE NO ACTION` (миграция `AddProducts`), а удаление
открытки или упаковки после первых заказов оставило бы в `order_items` ссылки на несуществующий товар. Поэтому: снять с
публикации семь товаров (в админке или `UPDATE products SET is_published = false WHERE slug IN ('mednaya-provoloka',
'rastvor-iodata-kaliya','mini-nabor','ovr-nabor','cvetnye-reaktivy','otkrytka','podarochnaya-upakovka');`) и вернуть цену
`tri-kisloti` из `from`/`compareAtFrom` в отчёте dry-run/запуска:
`UPDATE products SET price_rub = …, compare_at_price_rub = … WHERE slug = 'tri-kisloti';`.

## Откат

В логе боевого запуска (и dry-run) есть поле `before.longDescriptionBlocks` — прежнее значение
колонки `products.long_description_blocks`. Вернуть его:

```bash
$P -c "UPDATE products SET long_description_blocks = '<JSON из лога>'::jsonb WHERE slug = '<slug>';"
```

где `P="docker exec -i supabase-db psql -U supabase_admin -d ximi4ka_shop"`. Для
`apply:oge-card` в логе дополнительно — прежние фото, короткое и мета-описание; их возврат вручную из лога.

## Состояние на проде

| Карточка                       | Состояние                                                                                                                                                                                                                                 |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mini-himichka`                | скрипт выполнен 11.10.2026, блоки в БД проверены                                                                                                                                                                                          |
| `elektrohimichka`              | скрипт выполнен 11.10.2026, блоки в БД и на витрине проверены                                                                                                                                                                             |
| `himichka-30`                  | **не проверялось** — при сомнении сначала `--dry-run`                                                                                                                                                                                     |
| `bolshoi-nabor-dlya-oge`       | **не проверялось**                                                                                                                                                                                                                        |
| 25 реактивов (рендеры)         | выполнен 29.11.2026: 25 фото в `uploads/reagents`, в БД и на витрине проверено                                                                                                                                                            |
| концентрации по этикеткам      | выполнен 29.11.2026: 99 правок в 21 записи, повтор — 0; бэкап таблиц `/root/backups/before-reagents-2026-11-29.dump`                                                                                                                      |
| `himichka-elektro-oge` (комбо) | создан 29.11.2026 опубликованным, витрина и `/categories/combo` проверены; бэкап `/root/backups/ximi4ka_shop.before-heo-combo-2026-11-29.dump`; методички не привязаны — PDF на проде ещё нет                                             |
| `apply:after-black-friday`     | выполнен 30.11.2026: 10 цен без зачёркнутых, 7 обложек в `uploads/kits`, у комбо ОГЭ 3 фото и `og_image`; в БД, API и на витрине проверено; бэкап `/root/backups/ximi4ka_shop.before-after-bf-2026-11-30.dump`, «до» — в `card-seeds.log` |

Обновляйте таблицу, когда запускаете скрипт или проверяете состояние.

## Осторожно

- `apply:oge-card` заменяет фото в `product_images`, короткое и мета-описание, а не только блоки. Перед боевым
  запуском — dry-run и сверка, что новые фото действительно нужны.
- После правки данных в `_lib/*-card.ts` и мёржа **не забыть повторный запуск**: код на
  проде обновится, значения в БД — нет.
- Правка вручную в админке той же карточки при повторном запуске скрипта перезапишет только
  блоки «Состав» и «Характеристики» (определяются по заголовкам `<h3>Состав</h3>` и
  `<h3>Характеристики</h3>` в начале абзаца); остальные блоки сохраняются.
