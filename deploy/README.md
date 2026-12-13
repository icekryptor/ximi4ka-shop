# Витрина ximi4ka на своём VPS — ранбук

**Зачем:** Railway-сервис `ximi4ka-shop-api-production` удалён («Application not
found»), из-за чего витрина на Vercel живая, но пустая: каталог 0 товаров,
`/categories/kits` и `/product/himichka-30` — 404. Переезжаем на тот же VPS, где
уже живут ERP и XimiLearn (переезд ERP описан в
`../ximi4ka/docs/VPS-MIGRATION.md`).

## Целевая схема

```
new.ximi4ka.ru → supabase-caddy (80/443, TLS сам)
                   ├ /api/*, /uploads/* → ximishop-api  (Express, :3001)
                   │                        └→ supabase-db (сеть supabase_default,
                   │                           alias db) — БД ximi4ka_shop
                   └ всё остальное      → ximishop-web  (Next.js standalone, :3000)
```

- Код на сервере: `/opt/ximishop/app` (клон `icekryptor/ximi4ka-shop`).
- Секреты: `deploy/app.env` (рантайм api) и `deploy/web.env` (сборка витрины) —
  оба не в гите, шаблоны рядом: `*.env.example`.
- Деплой: автоматически после зелёного CI на `main` (см. «Автодеплой»);
  руками — `cd /opt/ximishop/app && bash deploy/deploy.sh`.
- Аплоады админки — docker-том `ximishop-uploads` (на Railway они умирали при
  каждом редеплое); фото товаров и статей переносятся со static.tildacdn.com в
  тот же том скриптом (см. «Перенос картинок с Tilda»).

## Порядок переезда

### 1. База в контейнере supabase-db

Роль `postgres` в supabase-db не суперюзер: `CREATE DATABASE ... OWNER` падает с
«must be able to SET ROLE». Всё, что про создание, делается от `supabase_admin`.

```bash
mkdir -p /opt/ximishop
PASS=$(openssl rand -hex 24); echo "$PASS" > /opt/ximishop/.db-pass; chmod 600 /opt/ximishop/.db-pass
docker exec -i supabase-db psql -U supabase_admin <<SQL
CREATE USER ximishop_user WITH PASSWORD '$PASS';
CREATE DATABASE ximi4ka_shop OWNER ximishop_user;
SQL
# uuid_generate_v4() — дефолт у всех первичных ключей, без расширения restore упадёт
docker exec -i supabase-db psql -U supabase_admin -d ximi4ka_shop -c 'CREATE EXTENSION IF NOT EXISTS "uuid-ossp";'
```

### 2. Данные

Каталог вытащен с Tilda и живёт в локальном Postgres разработчика
(`ximi4ka_shop`: 70 товаров, 5 категорий, 4 статьи, 84 редиректа, настройки
сайта с включённым noindex). Переносим дампом — он точнее, чем повторный импорт:

```bash
# с ноутбука
pg_dump --format=custom --no-owner --no-acl -d ximi4ka_shop -f ximi4ka_shop.dump
scp ximi4ka_shop.dump root@201.34.149.163:/root/backups/
# на сервере
docker cp /root/backups/ximi4ka_shop.dump supabase-db:/tmp/shop.dump
docker exec supabase-db pg_restore -U supabase_admin -d ximi4ka_shop --no-owner /tmp/shop.dump
docker exec -i supabase-db psql -U supabase_admin -d ximi4ka_shop \
  -c 'GRANT ALL ON SCHEMA public TO ximishop_user;' \
  -c 'GRANT ALL ON ALL TABLES IN SCHEMA public TO ximishop_user;' \
  -c 'GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO ximishop_user;'
```

Альтернатива с нуля (если дампа нет): `npm run migration:run -w api`, затем
`seed`, `import:tilda-catalog -- --replace-dev-seed`, `import:tilda-articles`,
`import:tilda-redirects`, `import:cms-pages` — исходники лежат в гите, в `api/data/`.

⚠️ **Закрыть от индексации сразу после restore.** В дампе с машины разработчика
`site_settings.robots_txt` разрешает обход (`Allow: /`), а апекс всё ещё на
Tilda — без этого шага каталог задублируется в индексе против основного сайта:

```bash
docker exec -i supabase-db psql -U supabase_admin -d ximi4ka_shop \
  -c $'UPDATE site_settings SET robots_txt = \'User-agent: *\nDisallow: /\';'
```

Снять — только при переключении апекса (админка → Настройки → robots.txt),
готовый текст — в разделе «Открытие для индексации» ниже.

### 3. Код и секреты

Отдельный deploy key не нужен: `/root/.ssh/id_ed25519_github` уже открывает
приватные репозитории владельца (проверяется `git ls-remote`).

```bash
mkdir -p /opt/ximishop && cd /opt/ximishop
git clone git@github.com:icekryptor/ximi4ka-shop.git app
cd app
cp deploy/app.env.example deploy/app.env   # DATABASE_URL с паролем из /opt/ximishop/.db-pass,
cp deploy/web.env.example deploy/web.env   # ADMIN_SESSION_SECRET=$(openssl rand -hex 32)
```

### 4. Деплой

```bash
bash deploy/deploy.sh
```

Скрипт собирает оба образа, поднимает контейнеры, ждёт healthy api, накатывает
миграции (`api/dist/scripts/migrate.js`), печатает число товаров в каталоге и
прогревает главные страницы.

Про прогрев: шаги сборки docker не видят docker-сеть (ни `build.network` с
внешней сетью, ни билдер с `--driver-opt network=...` — второе проверено,
имена контейнеров внутри шагов не резолвятся), поэтому страницы и фиды с
данными намеренно не пререндерятся: они рендерятся по первому запросу и дальше
живут в ISR-кеше. Этот первый запрос делает deploy.sh, чтобы он не достался
живому посетителю.

### 5. Caddy

Блок из `deploy/Caddyfile.snippet` добавляется в
`/opt/supabase-src/docker/volumes/proxy/caddy/Caddyfile` (рядом с `learn.`,
`erp.`, `aics-93.`) — **после** переключения DNS, иначе Caddy будет впустую
долбиться в ACME. Порядок:

```bash
cp Caddyfile Caddyfile.bak-$(date +%F)
cat /opt/ximishop/app/deploy/Caddyfile.snippet >> Caddyfile
docker exec supabase-caddy caddy validate --config /etc/caddy/Caddyfile
docker exec supabase-caddy caddy reload   --config /etc/caddy/Caddyfile
```

Пока DNS ещё смотрит на Vercel, проверять можно изнутри сети:

```bash
docker exec ximishop-web wget -qO- http://ximishop-api:3001/health
docker exec ximishop-api wget -qO- http://ximishop-web:3000/ru | head -c 300
```

### 5а. Сжатие и HSTS

**Сжатие делает Caddy, не Next.** В блоках `ximi4ka.ru` и `new.ximi4ka.ru` стоит
`encode zstd gzip`, а в `web/next.config.ts` — `compress: false`. Встроенный в Next
gzip сбрасывает поток после каждой порции HTML с `Z_FULL_FLUSH` (словарь
обнуляется): главная уходила 57 КБ gzip против 37 КБ zstd от Caddy. Пока Next
сжимал сам, Caddy пропускал уже сжатый ответ. **Не убирать `encode` из блоков**:
без него витрина пойдёт несжатой. Проверка после выкатки:

```bash
curl -s -o /dev/null -D - -H 'accept-encoding: gzip, deflate, br, zstd' https://ximi4ka.ru/ | grep -i content-encoding   # zstd
curl -s -o /dev/null -w '%{size_download}\n' -H 'accept-encoding: gzip, deflate, br, zstd' https://ximi4ka.ru/            # ~37 000, было ~57 000
```

**HSTS** (выполняет владелец). Браузер запоминает, что сайт только по https, и
перестаёт ходить на http:// с редиректом 308 (лишние круги на мобильной сети).
`includeSubDomains` и `preload` не ставим: на поддоменах живут другие сервисы.

```bash
cd /opt/supabase-src/docker/volumes/proxy/caddy
cp Caddyfile Caddyfile.bak-$(date +%F-%H%M)
sed -i 's/^ximi4ka\.ru {$/ximi4ka.ru {\n    header Strict-Transport-Security "max-age=31536000"/; s/^www\.ximi4ka\.ru {$/www.ximi4ka.ru {\n    header Strict-Transport-Security "max-age=31536000"/' Caddyfile
grep -n -A1 '^ximi4ka.ru {\|^www.ximi4ka.ru {' Caddyfile   # под каждым — строка header Strict-Transport-Security
docker exec supabase-caddy sh -c 'PROXY_AUTH_PASSWORD=$(caddy hash-password --plaintext "$PROXY_AUTH_PASSWORD") caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile'
docker exec supabase-caddy sh -c 'PROXY_AUTH_PASSWORD=$(caddy hash-password --plaintext "$PROXY_AUTH_PASSWORD") caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile'
curl -sI https://ximi4ka.ru/ | grep -i strict-transport      # max-age=31536000
curl -sI https://www.ximi4ka.ru/ | grep -i strict-transport  # то же, вместе с 301 на апекс
```

Reload Caddy — только через обёртку с `PROXY_AUTH_PASSWORD`: голый `caddy reload`
падает на чужом `basic_auth` в общем Caddyfile. Откат: вернуть
`Caddyfile.bak-…` и тот же reload. Браузеры, уже получившие заголовок, помнят его
`max-age` — это безопасно, пока сайт работает по https.

### 6. DNS-переключение

`new.ximi4ka.ru`: CNAME на `cname.vercel-dns.com` → **A на `201.34.149.163`**.
Сертификат Caddy выпустит при первом обращении. После верификации — снять домен
с Vercel-проекта.

### 7. Смоук после переключения

- `/`, `/catalog`, `/categories/kits`, `/product/himichka-30`, `/blog` — 200 и с контентом;
- `/yml.xml` — 62 оффера и 5 категорий (пустой `<offers></offers>` означает, что
  api отдаёт ошибку на дерево категорий), `/sitemap.xml` — 78 ссылок;
- `/tproduct/342501029362-mini-himichka` → 301 `/product/mini-himichka`;
- `/sitemap.xml`, `/robots.txt` (должен остаться `Disallow: /`, пока апекс на Tilda),
  `/yml.xml`, `/turbo.xml`, `/blog/rss.xml`;
- админка `/admin`: логин, черновик статьи, загрузка картинки (том переживает редеплой);
- заказ на `/checkout` при `PAYMENT_PROVIDER=manual` — создаётся, статус `pending`.

### 8. Бэкапы

Уже добавлено в `/root/backup-db.sh` (запускается из `/etc/cron.d/ximi-db-backup`
в 03:30) рядом с `ximerp` и `learn`: ночной `pg_dump -Fc`, ротация 14 дней,
отметка `ok-shop` в `/root/backups/backup.log`.

## Автодеплой

Push в `main` → workflow `CI` (`.github/workflows/ci.yml`): тесты, затем job
`deploy` по ssh вызывает на сервере `deploy/ci-deploy.sh` с SHA проверенного
коммита. Тот убеждается, что коммит есть в `origin/main`, делает fast-forward
ровно до него и запускает `deploy.sh --no-pull`, отвязав его от ssh-сессии:
обрыв связи с раннером не прерывает выкатку. Параллельные выкатки (в том числе
ручной `deploy.sh`) отсекает общий замок `/opt/ximishop/.deploy.lock`.
Неудачная сборка сайт не роняет — `deploy.sh` переключает контейнеры только
после неё.

Лог Actions у репозитория **публичный**, поэтому туда уходят только маркеры
шагов (`→ …`, `✅`, `❌`). Полный вывод, включая логи контейнеров при сбое, —
в `/opt/ximishop/deploy-logs/` на сервере (последние 30 выкаток).

Ключ CI на сервере — forced command: кроме «выкатить SHA из main» он ничего не
умеет (ни шелла, ни туннелей, ни sftp). Но код из `main` выполняется на сервере
от root, а рядом живут ERP и XimiLearn, так что **писать в `main` должны только
свои** — см. шаг 4.

### Разовая настройка

```bash
# 1. ключ только для CI — во временной папке, на ноутбуке не остаётся
K=$(mktemp -d)
ssh-keygen -q -t ed25519 -N '' -C github-actions-deploy -f "$K/key"

# 2. сервер: ключ умеет только ci-deploy.sh
echo "restrict,command=\"/opt/ximishop/app/deploy/ci-deploy.sh\" $(cat "$K/key.pub")" \
  | ssh root@201.34.149.163 'cat >> /root/.ssh/authorized_keys'

# 3. GitHub: environment production — только для защищённых веток, секреты в нём
gh api -X PUT repos/icekryptor/ximi4ka-shop/environments/production \
  -F 'deployment_branch_policy[protected_branches]=true' \
  -F 'deployment_branch_policy[custom_branch_policies]=false'
gh secret set DEPLOY_SSH_KEY --env production < "$K/key"
# known_hosts — из уже проверенного ~/.ssh/known_hosts, а не ssh-keyscan вслепую
ssh-keygen -F 201.34.149.163 | grep -v '^#' | gh secret set DEPLOY_KNOWN_HOSTS --env production
gh variable set DEPLOY_HOST --env production --body 201.34.149.163
gh variable set DEPLOY_USER --env production --body root
rm -rf "$K"
```

4. Защита `main` (Settings → Rules → Rulesets, применять и к админам): запрет
   force-push и удаления ветки; при желании обязательная проверка `ci`.
   Автомерж зависимостей не включать — каждый мерж в `main` сразу едет в прод.
5. Проверки на сервере:
   - `sshd -T | grep -iE 'acceptenv|permitrootlogin|permituserenvironment'` →
     `acceptenv LANG LC_*`, `permitrootlogin without-password` (или
     `prohibit-password`), `permituserenvironment no`;
   - ключ сервера к GitHub (`/root/.ssh/id_ed25519_github`) — deploy key
     **только на чтение** (Settings → Deploy keys), иначе взлом сервера даёт
     запись в `main`.

Проверка ключа без выкатки: `ssh root@201.34.149.163 nope` с CI-ключом →
«ожидался полный SHA коммита» и код 64.

### Эксплуатация

- Передеплой без нового коммита (правка `deploy/*.env`): Actions → CI →
  Run workflow на `main`.
- Выкатка упала: в job'е `deploy` — шаг, на котором остановилась; подробности —
  `/opt/ximishop/deploy-logs/` на сервере. Сайт остаётся на прошлой версии.
- «уже идёт другой деплой» (код 75) — параллельно идёт ручной `deploy.sh` или
  прошлая выкатка ещё не закончилась.
- Сменить ключ: шаги 1–3 заново и удалить старую строку `github-actions-deploy`
  из `/root/.ssh/authorized_keys`.

## Сразу после переключения DNS

**Сменить пароль админки.** Аккаунт `admin@ximi4ka.local` приехал из дампа с
сид-паролем `admin-password-change-me`, который лежит открытым в
`api/src/seeds/seed.ts`. Меняется в `/admin` под этим же аккаунтом.

## Открытие для индексации при переключении апекса

Пока апекс на Tilda, `site_settings.robots_txt` — `Disallow: /` (см. шаг 2), и
код `/robots.txt` в этом режиме ничего не добавляет. В момент переключения:

1. Пересобрать web с `NEXT_PUBLIC_SITE_URL=https://ximi4ka.ru`: canonical,
   sitemap и JSON-LD строятся от этой переменной, вшитой в сборку.
2. Заменить `robots.txt` в админке (Настройки → robots.txt) на текст ниже.
   Строка `Sitemap:` в БД необязательна: если её нет и сайт открыт, `/robots.txt`
   допишет `Sitemap: <NEXT_PUBLIC_SITE_URL>/sitemap.xml` сам. Если вписать свою,
   дубль не появится.

```text
User-agent: *
Allow: /
Disallow: /cart
Disallow: /checkout
Disallow: /account
Disallow: /order
Disallow: /orders
Disallow: /success
Disallow: /fail
Disallow: /admin
Disallow: /api
Disallow: /en/cart
Disallow: /en/checkout
Disallow: /en/account
Disallow: /en/order
Disallow: /en/orders
Disallow: /en/success
Disallow: /en/fail

# Только Яндекс; остальные поисковики директиву игнорируют.
# sort и page есть у /categories/<slug>, page — ещё у /blog; canonical этих
# страниц указывает на адрес без query.
Clean-param: sort&page /categories/
Clean-param: page /blog
Clean-param: sort&page /en/categories/
Clean-param: page /en/blog
Clean-param: utm_source&utm_medium&utm_campaign&utm_term&utm_content&yclid&ysclid&gclid&fbclid&_openstat

Sitemap: https://ximi4ka.ru/sitemap.xml
```

Заметки:

- `/catalog` query-параметров не читает, `/categories` тоже; поиск в шапке живёт
  без отдельной страницы.
- `Clean-param: page` склеивает для Яндекса страницы пагинации с первой. Товары и
  статьи из них всё равно лежат в sitemap; если нужно, чтобы Яндекс индексировал
  `?page=2`, строки с `page` убрать.
- `/success` и `/fail` уже отдают `noindex`, закрытие в robots — дополнительное.
- Проверка после замены: `curl -s https://ximi4ka.ru/robots.txt` (должен
  отдаваться этот текст, одна строка `Sitemap:`), затем «Анализ robots.txt» в
  Яндекс.Вебмастере и проверка `/sitemap.xml`. Откат — вернуть
  `User-agent: *\nDisallow: /`.

## Роли админки

У пользователя админки есть роль (`admin_users.role`):

| Раздел                                                                                      | `admin` | `editor`                       |
| ------------------------------------------------------------------------------------------- | ------- | ------------------------------ |
| Товары, категории, страницы, блог, медиа, редиректы, ревизии                                | да      | да                             |
| Заказы (персональные данные покупателей, ручная отметка оплаты, повторы уведомлений и СДЭК) | да      | нет, ответ API 403 `forbidden` |
| Настройки сайта (счётчики, robots.txt, YML-фид, оплата)                                     | да      | нет, ответ API 403 `forbidden` |

Роль читается из базы на каждом запросе: понижение действует на API сразу, без
перелогина (меню в открытой вкладке обновится после перезагрузки страницы).
Сравнение строгое: только `admin` даёт доступ к закрытым разделам,
`Admin` или любое другое значение — нет. В интерфейсе пункты «Заказы» и
«Настройки» редактору не показываются, а по прямой ссылке видно «Недостаточно
прав».

Колонка `role` по умолчанию `editor`, интерфейса управления пользователями
нет. Проверить и поменять роль:

```bash
docker exec -i supabase-db psql -U supabase_admin -d ximi4ka_shop \
  -c "SELECT email, role, created_at FROM admin_users ORDER BY created_at;"
docker exec -i supabase-db psql -U supabase_admin -d ximi4ka_shop \
  -c "UPDATE admin_users SET role = 'admin' WHERE email = 'owner@example.com';"
```

### Смена пароля

Свой пароль любой пользователь меняет сам: «Сменить пароль» в шапке админки,
страница `/admin/account`. Нужен текущий пароль; новый не короче 12 символов
(считаются символы, а не байты), не совпадает с текущим, с паролем по умолчанию
и с email, и не состоит из одного повторяющегося символа. Не больше 5 попыток за
15 минут с одного IP (`PASSWORD_RATE_LIMIT`). После смены **все** сессии
пользователя отзываются, включая текущую, и выдаётся новая: украденная копия
сессии дальше не работает, а на других устройствах придётся войти заново.

### Пароль по умолчанию из сида

Сид создаёт `admin@ximi4ka.local` с паролем `admin-password-change-me`, а он
лежит в репозитории, то есть публичен. На проде этот админ приехал из дампа. Что
с этим делает система:

- **При каждом старте api** проверяет хэши всех пользователей админки и пишет в
  лог предупреждение с email тех, у кого до сих пор этот пароль
  (`admin: у пользователей пароль по умолчанию из сида…`). Таких пользователей
  помечает (`must_change_password`): после входа в админке красный баннер
  «Используется пароль по умолчанию» со ссылкой на смену.
- **При входе** флаг следует за последним входом: со стандартным паролем ставится,
  со своим снимается.
- Выбрать этот пароль новым нельзя.

Поэтому после выкатки посмотрите лог api (`docker logs ximishop-api | grep
"пароль по умолчанию"`) и проверьте запросом выше **всех** пользователей: баннер
виден только тому, кто вошёл под помеченным аккаунтом, а владелец может сидеть
под другим email. Если предупреждение есть: войдите под этим аккаунтом и
сразу смените пароль или удалите аккаунт, если он не нужен.

Если доступ потерян (забыли пароль, заблокировались, нужно срочно заменить
слабый пароль), на сервере есть команда сброса: она задаёт случайный пароль,
печатает его один раз и отзывает все сессии пользователя:

```bash
docker compose exec ximishop-api node api/dist/scripts/reset-admin-password.js owner@example.com
```

Войдите с напечатанным паролем и сразу смените его на свой.

Не запускайте на проде `npm run seed`: он разрушителен (очищает товары,
страницы и пользователей админки) и годится только для локальной базы.

Миграция `EnsureOneAdminUser` подстраховывает выкатку проверок: если в таблице
нет ни одного `admin`, самый старый пользователь становится `admin` (иначе
владелец, заведённый с ролью по умолчанию, потерял бы заказы и настройки). Если
`admin` уже есть, роли не меняются. После выкатки всё равно сверьте запросом
выше, что у вас роль `admin`.

## Уведомления о заказах

Каждый заказ уходит строкой в Google Таблицу и карточкой в рабочий Telegram-чат
(дизайн — `docs/superpowers/specs/2026-09-25-order-notifications-design.md`).
Ключи — в `deploy/app.env`, после правки — `bash deploy/deploy.sh --no-pull`.
Пока ключей нет, канал выключен, записи копятся в очереди и уйдут потом.

**Бот:**

1. @BotFather → `/newbot` → токен в `TELEGRAM_BOT_TOKEN`.
2. Добавить бота в рабочую группу и написать в ней любое сообщение.
3. Открыть `https://api.telegram.org/bot<токен>/getUpdates`, взять
   `message.chat.id` (у групп отрицательный) → `TELEGRAM_CHAT_ID`.

**Таблица:**

1. Google Cloud Console → проект → включить Google Sheets API.
2. «IAM и администрирование» → «Сервисные аккаунты» → создать → «Ключи» → JSON.
3. JSON целиком, одной строкой или в base64 → `GOOGLE_SERVICE_ACCOUNT_JSON`.
4. Создать таблицу, открыть доступ «Редактор» для почты сервисного аккаунта
   (`…@….iam.gserviceaccount.com`). Кроме него — только команда: в таблице
   персональные данные покупателей.
5. id таблицы — часть адреса между `/d/` и `/edit` → `GOOGLE_SHEETS_ID`.
   Лист — `Заказы` (иначе задать `GOOGLE_SHEETS_TAB`).

**Заявки со страницы `/get_materials`** (QR-коды на наборах) дописываются в
таблицу «Покупатели набора» — тем же сервисным аккаунтом. В рабочий Telegram-чат
эти заявки не идут:

1. Дать почте сервисного аккаунта доступ «Редактор» и к этой таблице.
2. В `app.env`: `MATERIALS_SHEETS_ID` (id таблицы), `MATERIALS_SHEETS_TAB`
   (`Лист1`), `MATERIALS_SHEETS_START_ROW` (`6256` — выше эту строку не трогаем).
3. Пустой `MATERIALS_SHEETS_ID` — в таблицу не пишем, заявки остаются в базе.

Заявка сначала сохраняется в базе (`material_leads`) и только потом уходит в
таблицу; у ушедших заполнено `sheet_synced_at`. Не дошедшие (нет доступа, сбой
Google) видны запросом:

```bash
docker exec -i supabase-db psql -U supabase_admin -d ximi4ka_shop \
  -c "SELECT created_at, name, phone, telegram, source FROM material_leads WHERE sheet_synced_at IS NULL ORDER BY created_at;"
```

**Если не доходит:** карточка заказа в админке → «Уведомления»: там видна
причина. Исправить настройку → «Отправить ещё раз».

**Старые заказы при первом включении.** Всё, что накопилось без ключей, уйдёт
постепенно: не больше 18 сообщений в минуту в Telegram и 18 строк в минуту в
таблицу (иначе и чат, и таблица упрутся в лимиты). В чате это будет лента старых карточек.
Если старые карточки в чате не нужны — до того как добавить ключи Telegram,
отметить их пропущенными (таблица при этом всё равно заполнится):

```bash
docker exec -i supabase-db psql -U supabase_admin -d ximi4ka_shop \
  -c "UPDATE order_notifications SET failed_at = now(), last_error = 'пропущено при включении' WHERE channel = 'telegram' AND sent_at IS NULL AND failed_at IS NULL;"
```

**Сломалась настройка и сдалось много заказов** (например, отозвали доступ к
таблице) — после исправления вернуть в очередь все несданные разом, а не
кнопкой в каждом заказе. Пропущенные при включении остаются пропущенными:

```bash
docker exec -i supabase-db psql -U supabase_admin -d ximi4ka_shop \
  -c "UPDATE order_notifications SET failed_at = NULL, attempts = 0, last_error = NULL, next_attempt_at = now() WHERE failed_at IS NOT NULL AND last_error IS DISTINCT FROM 'пропущено при включении';"
```

**Группы партнёров.** Оплаченные заказы по партнёрскому коду тот же бот
(`TELEGRAM_BOT_TOKEN`) пишет в группу партнёра: без данных покупателя, только
состав, скидка и вознаграждение. Группы — в `api/src/lib/partners/telegram.ts`
(MarkovC и MarkovO — обе в группу Маркова). Пробное сообщение в группу после
выкатки или подключения нового кода — БД не трогает, помечено «это не заказ»:

```bash
docker compose exec ximishop-api node api/dist/scripts/partner-test-message.js MarkovO
```

## Яндекс Пэй и Сплит

Спек: `docs/superpowers/specs/2026-10-24-yandex-pay-split-design.md`. Т-Касса не меняется. Пока в `deploy/app.env`
нет `YANDEX_PAY_MERCHANT_ID` или в админке выключен «Включить Яндекс.Pay», покупатели ничего не замечают.

**Как устроено.** На чекауте три пункта: «Картой — Т-Банк» (по умолчанию), «Яндекс Пэй», «Сплит — оплата частями».
Сервер создаёт заказ в Yandex Pay API и ведёт покупателя на форму Яндекса. Статус приходит вебхуком
`POST /api/webhooks/yandex-pay/v1/webhook` (Caddy уже проксирует `/api/*` в api, на `new.ximi4ka.ru` путь
`/api/webhooks/*` исключён из редиректа); потерянный вебхук добирает сверка раз в минуту. Чек 54-ФЗ пробивает облачная
касса в кабинете Яндекса, ставка налога позиций — из `TBANK_RECEIPT_TAX` («без НДС» = код 6). При доставке в страны
ЕАЭС пунктов Яндекса нет. Плашки Сплита — на карточке товара, в корзинах и на чекауте (только в боевом режиме).

**Включение (владелец).**

1. Кабинет Яндекса: подключить облачную кассу (АТОЛ Онлайн или CloudKassir); Callback URL —
   `https://ximi4ka.ru/api/webhooks/yandex-pay` (без `/v1/webhook`, Яндекс дописывает сам); выпустить боевой ключ API.
2. `deploy/app.env`: `YANDEX_PAY_MERCHANT_ID`, `YANDEX_PAY_API_KEY`; перезапустить api.
3. Админка → «Настройки» → «Яндекс.Pay»: режим Production, включить.
4. Проверка: `curl -s https://ximi4ka.ru/api/public/settings | grep -o '"yandexPay":{[^}]*}'` — есть `split` и
   `merchantId`, ключа API нет.
5. Первый настоящий платёж на небольшую сумму: статус «Оплачен», чек, карточка в Telegram; возврат — вручную в кабинете.
6. Ключи, показанные в чате 11.10.2026, перевыпустить в кабинете и заменить в `deploy/app.env`.

**Откат.** Снять «Включить Яндекс.Pay» в админке — мгновенно (публичные настройки кешируются до 60 секунд). Созданные
заказы Яндекса досверяются, пока задан `YANDEX_PAY_MERCHANT_ID`.

**Песочница — только локально.** На проде (`NODE_ENV=production`) режим Sandbox способов не включает.

**Если что-то не так.** Заказ без ссылки на оплату — в логе api `yandex_pay: заказ … не принят: HTTP … reasonCode=…`.
Вебхук отвечает 401/400 — смотреть `reasonCode` в ответе: `UNAUTHORIZED` (подпись или не задан Merchant ID),
`TOKEN_EXPIRED`, `OTHER` (чужой `merchantId`).

## CloudPayments (карты банков стран ЕАЭС)

Спек: `docs/superpowers/specs/2026-10-17-cloudpayments-card-payments-design.md`, план:
`docs/superpowers/plans/2026-10-27-cloudpayments-integration.md`. Т-Касса и Яндекс не меняются. Пока в `deploy/app.env`
нет `CLOUDPAYMENTS_PUBLIC_ID` и `CLOUDPAYMENTS_API_SECRET` или в админке выключен рубильник CloudPayments, покупатели
ничего не замечают.

**Как устроено.** Способ виден только при доставке в Беларусь, Казахстан, Армению или Киргизию и включённом рубильнике:
на чекауте рядом с «Картой «Мир» или российской Visa / Mastercard» появляется «Visa / Mastercard банка Беларуси,
Казахстана, Армении или Киргизии» (с надбавкой — «… — +N% к заказу»). Сервер считает надбавку сам, создаёт в
CloudPayments ссылку на оплату (`POST /orders/create`) и ведёт покупателя на страницу CloudPayments. Дальше приходят
уведомления, все на `POST /api/webhooks/cloudpayments/…`:

- **Check** — до списания сверяет номер заказа, сумму в рублях и что заказ ещё ждёт оплаты; несовпадение отклоняет
  платёж.
- **Pay** — оплачивает заказ, дальше всё как у Т-Кассы: Telegram, материалы, конверсия в Метрику. `TransactionId`
  сохраняется в заказе — по нему делается возврат в кабинете CloudPayments.
- **Fail** — заказ не меняет: ссылка «Оплатить» на странице заказа остаётся рабочей, покупатель может заплатить другой
  картой. В логе api — строка `cloudpayments fail: … ReasonCode=…`.

Подпись проверяется первой, до обращения к базе, по заголовку `Content-HMAC` (HMAC-SHA256 от тела как пришло, ключ —
API Secret из env); `X-Content-HMAC` проверяется только когда `Content-HMAC` нет вовсе. На подписанные уведомления Check,
Pay и Fail api отвечает `{"code":N}` с HTTP 200. Остальные ответы: неверная подпись или ключи не заданы — 401,
неизвестный путь — 404, ошибка сервера — 500; на такие ответы CloudPayments повторяет уведомление. Pay
засчитывает только `OperationType=Payment` со статусом `Completed`. Потерянное уведомление добирает сверка: раз в минуту
api опрашивает CloudPayments (`/payments/find`) по ожидающим заказам CloudPayments не старше 8 суток. Вебхуки и сверка
работают, пока ключи заданы в env, независимо от рубильника.

**Что настроить в кабинете CloudPayments** (merchant.cloudpayments.ru → сайт → уведомления). Включить три уведомления,
у каждого метод POST, кодировка UTF-8, формат CloudPayments:

- Check — `https://ximi4ka.ru/api/webhooks/cloudpayments/check`
- Pay — `https://ximi4ka.ru/api/webhooks/cloudpayments/pay`
- Fail — `https://ximi4ka.ru/api/webhooks/cloudpayments/fail`

**Включение (владелец).**

1. `deploy/app.env`: `CLOUDPAYMENTS_PUBLIC_ID` (Public ID сайта) и `CLOUDPAYMENTS_API_SECRET` (пароль для API, он же
   ключ подписи уведомлений; никому не передавать), затем `bash deploy/deploy.sh --no-pull`.
2. Админка → «Настройки» → «CloudPayments»: режим (Тест / Боевой), надбавка 0–15% (ненулевая — только после ответа
   юриста), включить рубильник.
3. Проверка: `curl -s https://ximi4ka.ru/api/public/settings | grep -oE '"cloudPayments":(null|\{[^}]*\})'` — в боевом режиме с
   включённым рубильником там только `surchargePercent`, ключей нет; в тестовом режиме на проде — `null`.

**Тестовый терминал на проде — только для админа.** Кабинет CloudPayments принимает адреса уведомлений только на
домене сайта (проверено 27.10.2026), поэтому сквозная проверка тестовым терминалом идёт на проде. В режиме «Тест»
способ на чекауте видит только вошедший в админку (любая роль); покупателям он не показывается, публичные настройки
отдают `null`. Тестовые платежи (`TestMode=1`) засчитываются вебхуком и сверкой только в режиме «Тест» — в нём в env
лежат ключи тестового терминала; в режиме «Боевой» тестовые уведомления на проде по-прежнему отклоняются.

> **Внимание.** В режиме «Тест» сервер засчитывает `TestMode=1` по ЛЮБОМУ заказу CloudPayments, не только по
> тестовому: тестовой картой можно «оплатить» и заказ покупателя. Поэтому проверку тестовым терминалом проводить только
> ДО запуска боевого режима или в короткое окно, когда нет ожидающих боевых заказов CloudPayments. Перед началом — на
> прод-базе:
>
> ```sql
> select order_number from orders where payment_provider='cloudpayments' and status='pending' and created_at > now() - interval '60 days';
> ```
>
> Результат должен быть пустым. Пока в `deploy/app.env` тестовые ключи, настоящие оплаты покупателей через боевой
> терминал не засчитываются: их уведомления api отклоняет с 401 (подпись другим ключом). Окно держать коротким, боевые
> ключи вернуть сразу после проверки.

1. После мёржа: тестовые ключи (Public ID и пароль API тестового сайта) — в `deploy/app.env`, затем
   `bash deploy/deploy.sh --no-pull`. Админка → «Настройки» → «CloudPayments»: рубильник включён, режим «Тест».
2. Кабинет тестового сайта → уведомления Check, Pay и Fail (POST, UTF-8) на
   `https://ximi4ka.ru/api/webhooks/cloudpayments/check`, `…/pay`, `…/fail`; «Игнорировать ошибки по SSL» — выключить.
3. Убедиться, что `NEXT_PUBLIC_API_URL` витрины (`deploy/web.env`) указывает на `https://ximi4ka.ru` (апекс): иначе
   админская cookie не дойдёт до API. Войти в админку в том же браузере и открыть `https://ximi4ka.ru/checkout?cp_test=1`
   (без `cp_test=1` способ не появится). Доставка в страну ЕАЭС, способ «Visa / Mastercard банка …» — над ним пометка
   «Тестовый режим CloudPayments — видно только администратору». Тестовая карта `5205 0000 0000 3055`, срок 12/30, CVV
   123 (у тестовой Visa форма ждёт 19 цифр — брать Mastercard).
4. Проверить:
   - заказ «Оплачен» сразу (по уведомлению Pay, а не через 2 минуты сверкой), в истории заказа `by: cloudpayments`;
   - после оплаты покупатель вернулся на страницу заказа с `#t=…` в адресе, и она показала статус заказа;
   - на Check, Pay и Fail api ответил: в логе api нет 401 по `/api/webhooks/cloudpayments/…`, в кабинете нет ошибок
     доставки уведомлений;
   - новый заказ с отказной картой `5404 0000 0000 0043` ждёт оплаты, в логе api есть
     `cloudpayments fail: … ReasonCode=…`.
5. После теста: заменить ключи на боевые (или убрать) и `bash deploy/deploy.sh --no-pull`; режим «Боевой» — только по
   стоп-правилу ниже.
6. Тестовые заказы ведут себя как настоящие: уведомления в Telegram и таблицу, цель покупки в Метрике. Отменить их в
   админке.

Тестовые карты — любой будущий срок, любой CVV:

- успех — Visa `4000 0000 0000 3055`, Mastercard `5205 0000 0000 3055`, МИР `2202 0000 0000 3055`;
- недостаточно средств — Visa `4012 8888 8888 1881`, Mastercard `5404 0000 0000 0043`.

Перед проверкой сверить с разделом «Тестовые карты» на https://developers.cloudpayments.ru: в таблице на одну карту
бывает несколько сценариев.

Сквозная проверка (задача 12 плана) обязательно подтверждает, что проверка подписи `Content-HMAC` проходит на настоящих
уведомлениях CloudPayments: Check, Pay и Fail отвечают `{"code":N}`, а не 401. Если на каждое уведомление api отвечает
401 (в кабинете CloudPayments — ошибки доставки уведомлений), сообщить разработчику: значит, CloudPayments считает
подпись не так, как ожидает api, и боевой режим включать нельзя.

**Стоп-правило.** Режим `live` включается только после трёх ответов: CloudPayments подключил иностранные карты (иначе
отказ 5113), решён вопрос с чеком 54-ФЗ (B4), сквозная проверка на тестовом терминале прошла.

**Откат.** Выключить рубильник в админке — способ пропадает с чекаута сразу (публичные настройки кешируются до 60
секунд). Вебхуки и сверка продолжают засчитывать оплату по уже выданным ссылкам, пока ключи в env. Полное отключение —
убрать оба ключа из `deploy/app.env` и `bash deploy/deploy.sh --no-pull`.

**Риски.**

- Процент надбавки поменяли, пока покупатель оформлял заказ: сумма считается на сервере в момент создания заказа,
  итоговую сумму покупатель видит на форме CloudPayments перед оплатой.
- Секрет заказа после оплаты передаётся во фрагменте адреса возврата (`#t=…`) — проверить на тестовом терминале, что
  CloudPayments возвращает покупателя на страницу заказа с ним.
- Пока CloudPayments не подключил иностранные карты, карты банков не из России отклоняются с `ReasonCode=5113`.
- Чек 54-ФЗ через CloudPayments пока не передаётся.

**Если что-то не так.**

- Вебхук отвечает 401 — неверный `CLOUDPAYMENTS_API_SECRET` (или ключи не заданы) либо подпись не сошлась.
- Check отвечает `{"code":12}` — сумма не совпала с заказом; причина в логе api, строка `cloudpayments check: отклонено`.
  `{"code":10}` — заказ не найден или оплачивается не через CloudPayments, `{"code":13}` — заказ уже не ждёт оплаты или
  тестовый платёж на проде в режиме «Боевой».
- Деньги списаны, а заказ не оплачен — строка `cloudpayments pay: НЕ засчитано` в логе api; сверить сумму и заказ вручную,
  при необходимости отметить оплату в админке.
- Заказ создан без ссылки на оплату — в логе api `cloudpayments: ссылка для … не создана` (ответ CloudPayments) или
  `WEB_ORIGIN не задан`.
- `cloudpayments pay: ПОВТОРНОЕ списание по …` — похоже, покупатель заплатил за уже оплаченный заказ второй раз (другой
  `TransactionId`). Заказ не меняется. Перед возвратом убедиться в кабинете CloudPayments, что по этому номеру заказа
  (`InvoiceId`) действительно ДВА успешных платежа, и вернуть только лишний — тот, `TransactionId` которого не записан
  в заказе. Если успешный платёж один — ничего не возвращать.
- `cloudpayments pay: заказ … уже оплачен, уведомление без TransactionId` — сверить платежи по заказу в кабинете
  CloudPayments вручную.
- `cloudpayments pay: оплата пришла по заказу … в статусе cancelled` (или `failed`) — деньги пришли за отменённый заказ,
  он переведён в «оплачен». Решить вручную: собрать и отправить заказ или вернуть деньги.
- Заказы CloudPayments, которые так и не оплатили, остаются «ожидает оплаты»: сверка перестаёт их опрашивать через 8
  суток, сами они не отменяются. Такие заказы отменить вручную в админке. Ссылка на оплату (Orders API) живёт около 60
  дней — срок виден на странице оплаты CloudPayments; если покупатель заплатит позже 8 суток, заказ оплатит уведомление
  Pay.

## Конверсии оплаты в Яндекс.Метрику

Оплаченный заказ, пришедший с рекламы Директа (в заказе сохранён `yclid`, см.
блок «Источник» в карточке заказа), уходит в Метрику офлайн-конверсией. Цель
`purchase` из браузера покупателя остаётся как есть, но по ней нельзя
оптимизировать Директ: она срабатывает не по оплате. Серверная конверсия
срабатывает ровно по оплате (вебхук Т-Кассы, сверка или ручная отметка в
админке) и несёт сумму заказа.

Как это работает: оплата ставит запись в очередь `metrika_conversions`
(одна на заказ), раз в минуту обработчик захватывает накопленное и отправляет
одним CSV в `offline_conversions/upload`. Отправляется только заказ с `yclid`
из цифр не старше 21 дня к моменту оплаты (так Метрика связывает визит).
Ошибки ответа Метрики повторяются с нарастающей паузой (1 мин, 5, 15, 1 ч,
6 ч), через сутки запись сдаётся (`failed`). Состояние видно в карточке заказа,
блок «Источник», «Конверсия в Метрику».

Дубль конверсии хуже потери: в документации Метрики о дедупликации повторной
загрузки ничего нет, поэтому при **неясном исходе** (таймаут, обрыв, перезапуск
api посреди отправки) запись второй раз не уходит: через 15 минут она
становится `failed` с пометкой «исход загрузки неизвестен». Сверьте отчёт
«Офлайн-конверсии» и, если файл не дошёл, верните запись в очередь вручную
(запрос ниже). Если Метрика приняла не все строки, запись остаётся `sent`, а в
карточке видно «Внимание: …» с номером загрузки.

Включение, по шагам:

1. В Метрике, счётчик → «Цели» → «Добавить цель» → тип «JavaScript-событие»
   (в справке Метрики эту цель называют «целевое событие»; другого типа для
   офлайн-конверсий не нужно). Идентификатор цели: `order_paid` (или свой, тогда
   впишите его в `METRIKA_OFFLINE_TARGET`, не длиннее 64 знаков), условие
   «совпадает». Название любое, например «Оплата заказа (сервер)».
2. OAuth-токен с правом загрузки данных в Метрику (запись, а не только чтение
   статистики): приложение на https://oauth.yandex.ru, доступ к Метрике, токен
   получает владелец счётчика. Если прав не хватит, в карточке заказа будет
   ошибка 403.
3. В `deploy/app.env` на сервере: `METRIKA_OFFLINE_ENABLED=true`,
   `METRIKA_OAUTH_TOKEN=…`. Номер счётчика берётся из настроек сайта
   (админка → настройки → Яндекс.Метрика); если он там пуст, задайте
   `METRIKA_COUNTER_ID`.
4. Перезапустить api (`bash deploy/deploy.sh` или обычный автодеплой). В
   логе api: `metrika offline conversions worker started`.
5. Проверка: после первой оплаты с рекламы через несколько минут в карточке
   заказа «отправлена в Метрику», номер загрузки. В Метрике данные появляются
   в течение нескольких часов, отчёт: «Отчёты → Офлайн-конверсии» (там же
   причины, если конверсия не привязалась к визиту).

Что учесть:

- Включение флага не отправляет прошлые заказы: в очередь попадают только те,
  что оплачены после включения.
- «Отправлено» хранится у нас. Записи захватываются перед отправкой
  (`FOR UPDATE SKIP LOCKED`), так что случайный второй процесс api одну запись
  дважды не возьмёт.
- `DateTime` в файле — Unix-время момента оплаты (абсолютное, от часового пояса
  счётчика не зависит). Пояс влияет лишь на то, как Метрика показывает время в
  отчётах.
- Сумма в конверсии — итог заказа с доставкой (`totalRub`). Если Директ нужно
  учить на выручке по товарам, это решение владельца; тогда сумму нужно
  считать как `subtotalRub − discountRub`.
- Вне `NODE_ENV=production` отправка не запускается, даже если в окружении есть
  токен: тестовые оплаты локальной базы не должны попадать в боевой счётчик.
- Когда флаг включён, а в карточке заказа «в очереди» висит долго: проверьте
  лог api (нет токена, номера счётчика, `NODE_ENV`) и что миграции применены.

Вернуть проваленные записи в очередь (после исправления токена или цели; только
свежие, старше 21 дня Метрика всё равно не свяжет):

```sql
UPDATE metrika_conversions
   SET state = 'pending', attempts = 0, last_error = NULL, claimed_at = NULL,
       next_attempt_at = now()
 WHERE state = 'failed' AND event_at > now() - interval '21 days';
```

Перед этим убедитесь по отчёту «Офлайн-конверсии», что эти конверсии в Метрику
не дошли: иначе получится дубль.

## Статистика трафика в админке

Раздел «Трафик и рост» читает нашу базу; данные туда раз в сутки копирует воркер api из Метрики.

1. На https://oauth.yandex.ru/client/new создать приложение «Для доступа к API или отладки» с правами «Получение
   статистики, чтение параметров своих и доверенных счётчиков» (`metrika:read`), «Получение информации о сайтах»
   (`webmaster:hostinfo`) и «Добавление сайтов, получение статуса проверки прав» (`webmaster:verify`).
2. От аккаунта, у которого есть доступ к счётчику и к сайту в Вебмастере, открыть
   `https://oauth.yandex.ru/authorize?response_type=token&client_id=<ClientID приложения>` и скопировать токен.
3. В `deploy/app.env` на сервере: `YANDEX_STATS_OAUTH_TOKEN=…`. Флаг пока не включать.
4. Пробный запрос (печатает, какие имена измерений Метрика принимает, и ответы Вебмастера):
   `docker compose exec ximishop-api node api/dist/scripts/search-stats-probe.js`. Вывод прислать разработчику:
   по нему фиксируются константы в `api/src/lib/searchStats/constants.ts`.
5. После подтверждения констант: `SEARCH_STATS_SYNC_ENABLED=true`, перезапустить api. В логе:
   `search stats sync worker started`; первая синхронизация — сразу, дальше раз в сутки.
6. Токен Вебмастера живёт около 6 месяцев. Когда в разделе появится «Токен отозван или истёк», повторить шаг 2 и 3.

Откат: `SEARCH_STATS_SYNC_ENABLED=` и перезапуск api; данные в базе остаются.

## Личный кабинет: почта и бот входа

Вход в `/account` — по коду с почты или через Telegram (`docs/superpowers/plans/2026-09-28-customer-account.md`).

**1. Почта.** Ящик `noreply@ximi4ka.ru` у провайдера домена уже заведён — нужны
только SMTP-хост/порт провайдера и пароль приложения (не пароль от почты) для
`SMTP_PASS`, плюс SPF и DKIM в DNS (записи даёт тот же провайдер). Заполнить
`SMTP_*` и `MAIL_FROM` в `deploy/app.env`. Без `SMTP_HOST` в проде вход по
почте выключен (`GET /api/account/auth/config` отдаёт `email: false`), но
сайт всё равно предлагает вход через Telegram. Проверка: войти по своей
почте, письмо должно прийти не в «Спам».

**2. Бот.** Для входа в кабинет нужен отдельный, новый бот — не служебный
`@ximsite_bot`, который шлёт уведомления о заказах. В @BotFather —
`/newbot`, имя «Химичка», username вида `ximi4ka_bot`. Там же `/setuserpic`
(логотип), `/setdescription` («Вход в личный кабинет ximi4ka.ru») и
`/setabouttext`. Токен — в `TELEGRAM_LOGIN_BOT_TOKEN`, username без `@` — в
`TELEGRAM_LOGIN_BOT_USERNAME`. Секрет вебхука — `openssl rand -hex 32` — в
`TELEGRAM_LOGIN_WEBHOOK_SECRET`. Если секрет не задать, вебхук отвечает 404
и вход у покупателя зависает на «ждём подтверждения» — заполнить нужно все
три переменные сразу.

**3. Как бот получает сообщения.** На нашем VPS — **polling**: IPv4 между
сервером и Telegram закрыт в обе стороны, и вебхук Telegram доставить не
может (`getWebhookInfo` → `last_error_message: "Connection timed out"`,
`pending_update_count` растёт). В `deploy/app.env`:
`TELEGRAM_LOGIN_POLLING=1`, затем `bash deploy/deploy.sh --no-pull`. В логе
api — `telegram login bot polling started`; вебхук api снимает сам, секрет
вебхука в этом режиме не нужен. Исходящие запросы в Telegram идут по IPv6 —
для этого в образе api `NODE_OPTIONS` с `--dns-result-order=ipv6first` (см.
`api/Dockerfile`) **и вторая docker-сеть `ximishop_egress6` с IPv6** у
контейнера api (см. `docker-compose.yml`). Без неё бот молчит: у
`supabase_default` IPv6 нет, контейнер уходит в IPv4, а из IPv4-адресов
Telegram с VPS отвечает один из семи проверенных (03.10.2026 бот не отвечал
3,5 дня из-за этого; в логе — `UND_ERR_CONNECT_TIMEOUT` или `ENETUNREACH`).
Docker сам включает `net.ipv6.conf.all.forwarding=1` при создании такой сети —
на маршрут IPv6 по умолчанию (RA, systemd-networkd) это не влияет.

Как понять, что бот жив: `curl -s https://new.ximi4ka.ru/api/health/telegram` — 200,
если последний ответ `getUpdates` свежее 90 с, и 503 с `lastOkAt`, если нет
(повесить на внешний монитор; путь под `/api`, иначе Caddy отдаст его витрине). `/health` остаётся «процесс жив». При 503
`/api/account/auth/config` прячет вход через Telegram — остаётся почта. В логе
нет связи — строка `НЕТ СВЯЗИ с Telegram`, возврат — `связь … восстановлена`.
Проверка из контейнера: `docker exec ximishop-api node -e "require('https').get('https://api.telegram.org/',r=>console.log(r.statusCode))"` — 302.

Вебхук — для сервера, до которого Telegram достучится. После деплоя:

```bash
docker compose exec ximishop-api node api/dist/scripts/telegram-set-webhook.js
```

Адрес берётся из `WEB_ORIGIN`, должен быть https. Проверка:
`curl -s https://api.telegram.org/bot<TOKEN>/getWebhookInfo` показывает URL
и `pending_update_count: 0`. `getUpdates` для этого бота не вызывать: при
активном webhook Telegram вернёт ошибку.

**4. Миграция.** Накатывается автоматически при деплое — `deploy.sh` гоняет
`node api/dist/scripts/migrate.js` шагом «→ миграции» после переключения
контейнеров; отдельно запускать не нужно, только проверить этот шаг в логе
деплоя. Ручной запуск (например, если деплой прервался раньше этого шага):

```bash
docker compose exec ximishop-api node api/dist/scripts/migrate.js
```

Накатывает `AddCustomerAccounts1790700000000` и
`AddOrderPlacedSignedIn1790710000000`. Владение таблицами `public` (включая
`orders`) на проде переведено на `ximishop_user` 25.09.2026 — актуально,
только если базу восстанавливали из дампа заново под `supabase_admin` и
владелец не переносился (`prod-db-table-ownership` в памяти проекта): тогда
`ALTER TABLE orders OWNER TO ximishop_user;` от `supabase_admin`, как и для
остальных объектов `public`.

Таблицы `customer_email_codes`, `telegram_login_requests` и просроченные
строки `customer_sessions` пока не чистятся автоматически — это разовые
строки на 10 минут/60 дней жизни, но задачи на очистку ещё нет.

**5. Привязка Telegram.** Привязка телеграм-аккаунта к покупателю никогда не
сливает два разных аккаунта (защита от фишинга): если этот Telegram уже
привязан к другому аккаунту, объединить их так нельзя — покупателю нужно
войти через Telegram и уже там привязать почту кодом (привязка почты кодом
сливает аккаунты).

**6. Страница политики конфиденциальности.** На сайте её пока нет — вход и
чекаут показывают только текст согласия. Для 152-ФЗ нужно завести страницу в
CMS и проставить на неё ссылку в этих местах.

## Блог: поля автора (миграция `AddBlogPostAuthor1790730000000`)

Миграция только добавляет пять необязательных колонок `author_*` в `blog_posts`
(мгновенно, без блокировки на запись) и написана с `IF NOT EXISTS`. Новый код
api читает эти колонки, а `deploy.sh` сначала переключает контейнеры и только
потом гоняет миграции — поэтому колонки лучше добавить **до** мёржа. Если
таблицы снова окажутся у `supabase_admin` (`prod-db-table-ownership`), миграция
от `ximishop_user` упадёт с «must be owner of table blog_posts» — `IF NOT EXISTS`
от проверки владельца не спасает, владельца нужно вернуть заранее.

```bash
# 1. кто владелец (ожидаем только ximishop_user; пустой вывод второго запроса — норма)
docker exec -i supabase-db psql -U supabase_admin -d ximi4ka_shop \
  -c "SELECT tablename, tableowner FROM pg_tables WHERE schemaname='public' AND tablename IN ('blog_posts','migrations');" \
  -c "SELECT tablename, tableowner FROM pg_tables WHERE schemaname='public' AND tableowner <> 'ximishop_user';"
# 2. только если владелец другой (для остальных таблиц из вывода — то же самое):
docker exec -i supabase-db psql -U supabase_admin -d ximi4ka_shop \
  -c 'ALTER TABLE blog_posts OWNER TO ximishop_user;'
# 3. ОБЯЗАТЕЛЬНО до мёржа: колонки заранее, от superuser (идемпотентно; от владельца таблицы они не меняются)
docker exec -i supabase-db psql -U supabase_admin -d ximi4ka_shop \
  -c 'ALTER TABLE blog_posts ADD COLUMN IF NOT EXISTS author_name varchar(255), ADD COLUMN IF NOT EXISTS author_job_title varchar(255), ADD COLUMN IF NOT EXISTS author_bio text, ADD COLUMN IF NOT EXISTS author_url varchar(500), ADD COLUMN IF NOT EXISTS author_photo_url varchar(500);'
```

Дальше обычный мёрж: деплой накатит миграцию как no-op и отметит её в таблице
`migrations`. Проверка после деплоя — в логе деплоя
(`/opt/ximishop/deploy-logs/…`) строка `миграция применена:
AddBlogPostAuthor1790730000000`, и:

```bash
docker exec -i supabase-db psql -v ON_ERROR_STOP=1 -U supabase_admin -d ximi4ka_shop \
  -c "SELECT name FROM migrations ORDER BY id DESC LIMIT 1;" \
  -c "SELECT column_name, is_nullable FROM information_schema.columns WHERE table_name='blog_posts' AND column_name LIKE 'author_%' ORDER BY 1;"
curl -s 'https://new.ximi4ka.ru/api/public/blog?limit=1' | grep -o '"authorName":[^,]*'
```

Откат: старый код новые колонки игнорирует, так что откат кода безопасен без
правок схемы; сами колонки при необходимости снимаются `ALTER TABLE blog_posts
DROP COLUMN author_…` от `supabase_admin`.

## Открытка и упаковка: миграция `AddGiftAddons1790900000000`

Миграция добавляет `products.is_addon boolean NOT NULL DEFAULT false` и
`orders.gift_message text NULL` (оба `IF NOT EXISTS`, без перезаписи строк:
`DEFAULT false` в Postgres 11+ — мгновенный). Новый код api читает эти колонки, а
`deploy.sh` сначала делает `up -d` (строка «переключение контейнеров») и только
потом запускает `migrate.js`, а после него — smoke-проверку. Пока миграция не
отработала, каждый запрос к `Product` и `Order` выбирает `is_addon`/`gift_message`
и падает с 500 (каталог, чекаут, smoke). Поэтому шаг 3 ниже — **обязательный
предмёржевой**: колонки нужно добавить до мёржа, иначе витрина лежит весь промежуток
между `up -d` и миграцией. Если таблицы снова окажутся у
`supabase_admin` (`prod-db-table-ownership`), миграция от `ximishop_user` упадёт
с «must be owner of table products» — `IF NOT EXISTS` от проверки владельца не
спасает (владелец проверяется раньше), владельца нужно вернуть заранее.

```bash
# 1. кто владелец (ожидаем только ximishop_user; пустой вывод второго запроса — норма).
#    migrations тоже в списке: раннер вставляет в неё строку уже после DDL.
docker exec -i supabase-db psql -U supabase_admin -d ximi4ka_shop \
  -c "SELECT tablename, tableowner FROM pg_tables WHERE schemaname='public' AND tablename IN ('products','orders','migrations');" \
  -c "SELECT tablename, tableowner FROM pg_tables WHERE schemaname='public' AND tableowner <> 'ximishop_user';"
# 2. ОБЯЗАТЕЛЕН, если шаг 1 показал любого другого владельца (для остальных таблиц
#    из вывода — то же самое, включая migrations):
docker exec -i supabase-db psql -U supabase_admin -d ximi4ka_shop \
  -c 'ALTER TABLE products OWNER TO ximishop_user;' \
  -c 'ALTER TABLE orders OWNER TO ximishop_user;'
# 3. ОБЯЗАТЕЛЬНО до мёржа: колонки заранее, от superuser (идемпотентно; от владельца таблицы они не меняются)
docker exec -i supabase-db psql -U supabase_admin -d ximi4ka_shop \
  -c 'ALTER TABLE products ADD COLUMN IF NOT EXISTS is_addon boolean NOT NULL DEFAULT false;' \
  -c 'ALTER TABLE orders ADD COLUMN IF NOT EXISTS gift_message text;'
```

Дальше обычный мёрж: деплой накатит миграцию как no-op и отметит её в таблице
`migrations`. Проверка после деплоя — в логе деплоя
(`/opt/ximishop/deploy-logs/…`) строка `миграция применена:
AddGiftAddons1790900000000`, и:

```bash
docker exec -i supabase-db psql -U supabase_admin -d ximi4ka_shop \
  -c "SELECT name FROM migrations ORDER BY id DESC LIMIT 1;" \
  -c "SELECT table_name, column_name, data_type, is_nullable, column_default FROM information_schema.columns WHERE (table_name='products' AND column_name='is_addon') OR (table_name='orders' AND column_name='gift_message') ORDER BY 1;"
```

Откат: старый код новые колонки игнорирует, так что откат кода безопасен без
правок схемы; сами колонки при необходимости снимаются `ALTER TABLE products
DROP COLUMN is_addon` и `ALTER TABLE orders DROP COLUMN gift_message` от
`supabase_admin`.

## Новогодняя рулетка: миграция `AddRoulette1790910000000`

Миграция создаёт таблицу `roulette_spins` (один спин на браузер и на аккаунт; приз живёт 7 дней и привязывается к
заказу), добавляет `order_items.gift_source varchar(16) NULL` и `site_settings.roulette_enabled boolean NOT NULL
DEFAULT false`, а строкам с `is_gift = true` без источника ставит `gift_source = 'threshold'` (все подарки до рулетки
пороговые). Таблица: PK `PK_roulette_spins`, `UQ_roulette_spins_visitor` на `visitor_token_hash`, CHECK
`CHK_roulette_spins_tier`, внешние ключи на `customers`, `products` и `orders` (все `ON DELETE SET NULL`), индексы
`UQ_roulette_spins_customer`, `UQ_roulette_spins_claimed_order` (оба частичные), `IDX_roulette_spins_ip_created` и
`IDX_roulette_spins_customer`. Всё `IF NOT EXISTS`, `DEFAULT false` в Postgres 11+ мгновенный.

Новый код api читает `order_items.gift_source` и `site_settings.roulette_enabled` в каждом запросе к заказам и
настройкам, а `deploy.sh` делает `up -d` раньше `migrate.js`: пока миграция не отработала, каждый такой запрос
падает с 500 (чекаут, каталог, smoke). Поэтому шаги 2–4 ниже — **обязательные предмёржевые**. Таблицу
`roulette_spins` и её индексы нужно создать **от владельца** `ximishop_user` (`SET ROLE` в одном сеансе с
`supabase_admin`): созданные от `supabase_admin` они получат не того владельца, и последующие ALTER из миграций будут
падать «must be owner» (см. `prod-db-table-ownership`). `IF NOT EXISTS` проверку владельца не обходит: Postgres
проверяет владельца таблицы раньше, чем наличие индекса. Если рулетку выключить (по умолчанию так и есть), спины не
выдаются, но схема должна быть на месте до выкатки кода.

Каждый `psql` ниже запускается с `-v ON_ERROR_STOP=1`: без него ошибка в одной команде (например «must be owner»)
печатается, а следующие команды и код выхода 0 идут дальше — легко не заметить, что шаг не прошёл.

```bash
# 1. кто владелец (ожидаем только ximishop_user; пустой вывод второго запроса — норма).
docker exec -i supabase-db psql -v ON_ERROR_STOP=1 -U supabase_admin -d ximi4ka_shop \
  -c "SELECT tablename, tableowner FROM pg_tables WHERE schemaname='public' AND tablename IN ('orders','products','customers','order_items','site_settings','migrations');" \
  -c "SELECT tablename, tableowner FROM pg_tables WHERE schemaname='public' AND tableowner <> 'ximishop_user';"
# 2. ОБЯЗАТЕЛЕН, если шаг 1 показал любого другого владельца. Владельцем
#    ximishop_user должны стать ВСЕ таблицы из первого запроса шага 1: orders,
#    products и customers — на них ссылаются внешние ключи roulette_spins
#    (создающему нужно право REFERENCES, у владельца оно есть), order_items и
#    site_settings — получают колонки, migrations — в неё деплой пишет отметку.
#    ALTER OWNER на таблице, которая уже у ximishop_user, — no-op, так что строки
#    ниже можно выполнить целиком. Прочие таблицы из второго запроса — тем же
#    ALTER по списку.
docker exec -i supabase-db psql -v ON_ERROR_STOP=1 -U supabase_admin -d ximi4ka_shop \
  -c 'ALTER TABLE orders OWNER TO ximishop_user;' \
  -c 'ALTER TABLE products OWNER TO ximishop_user;' \
  -c 'ALTER TABLE customers OWNER TO ximishop_user;' \
  -c 'ALTER TABLE order_items OWNER TO ximishop_user;' \
  -c 'ALTER TABLE site_settings OWNER TO ximishop_user;' \
  -c 'ALTER TABLE migrations OWNER TO ximishop_user;'
# 3. ОБЯЗАТЕЛЬНО до мёржа: колонки заранее (идемпотентно) и бэкфилл
docker exec -i supabase-db psql -v ON_ERROR_STOP=1 -U supabase_admin -d ximi4ka_shop \
  -c 'ALTER TABLE order_items ADD COLUMN IF NOT EXISTS gift_source varchar(16);' \
  -c "UPDATE order_items SET gift_source = 'threshold' WHERE is_gift = true AND gift_source IS NULL;" \
  -c 'ALTER TABLE site_settings ADD COLUMN IF NOT EXISTS roulette_enabled boolean NOT NULL DEFAULT false;'
# 4. ОБЯЗАТЕЛЬНО до мёржа: таблица и все четыре индекса от имени ximishop_user
#    (владелец = ximishop_user), одной транзакцией. DROP — на случай, если
#    order_spins уже создали по инструкции первой версии: на прод она не
#    доезжала и должна быть пустой. Если в ней есть строки — блок падает с
#    ошибкой ДО удаления и ничего не меняет (ROLLBACK): остановитесь и
#    разберитесь, чьи это спины.
docker exec -i supabase-db psql -v ON_ERROR_STOP=1 -U supabase_admin -d ximi4ka_shop <<'SQL'
BEGIN;
SET ROLE ximishop_user;
DO $$
BEGIN
  IF to_regclass('public.order_spins') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM public.order_spins) THEN
      RAISE EXCEPTION 'order_spins не пуста — не удаляю; разберитесь со строками вручную';
    END IF;
  END IF;
END $$;
DROP TABLE IF EXISTS order_spins;
CREATE TABLE IF NOT EXISTS roulette_spins (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  visitor_token_hash varchar(64) NOT NULL,
  customer_id uuid,
  ip_hash varchar(64) NOT NULL,
  tier varchar(16) NOT NULL,
  prize_product_id uuid,
  reel jsonb NOT NULL,
  win_index smallint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  claimed_order_id uuid,
  claimed_at timestamptz,
  CONSTRAINT "PK_roulette_spins" PRIMARY KEY (id),
  CONSTRAINT "UQ_roulette_spins_visitor" UNIQUE (visitor_token_hash),
  CONSTRAINT "CHK_roulette_spins_tier" CHECK (tier IN ('common', 'uncommon', 'rare', 'epic', 'legendary')),
  CONSTRAINT "FK_roulette_spins_customer" FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL,
  CONSTRAINT "FK_roulette_spins_prize_product" FOREIGN KEY (prize_product_id) REFERENCES products(id) ON DELETE SET NULL,
  CONSTRAINT "FK_roulette_spins_claimed_order" FOREIGN KEY (claimed_order_id) REFERENCES orders(id) ON DELETE SET NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "UQ_roulette_spins_customer" ON roulette_spins (customer_id) WHERE customer_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS "UQ_roulette_spins_claimed_order" ON roulette_spins (claimed_order_id) WHERE claimed_order_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS "IDX_roulette_spins_ip_created" ON roulette_spins (ip_hash, created_at);
CREATE INDEX IF NOT EXISTS "IDX_roulette_spins_customer" ON roulette_spins (customer_id);
RESET ROLE;
COMMIT;
SQL
# 5. проверка владельца таблицы и индексов (ожидаем: у таблицы ximishop_user; индексов
#    шесть — PK, UQ_roulette_spins_visitor и четыре из шага 4)
docker exec -i supabase-db psql -v ON_ERROR_STOP=1 -U supabase_admin -d ximi4ka_shop \
  -c "SELECT tablename, tableowner FROM pg_tables WHERE tablename='roulette_spins';" \
  -c "SELECT indexname FROM pg_indexes WHERE tablename='roulette_spins' ORDER BY 1;"
```

Дальше обычный мёрж: деплой накатит миграцию как no-op и отметит её в таблице `migrations`. Проверка после деплоя —
в логе деплоя строка `миграция применена: AddRoulette1790910000000`, и:

```bash
docker exec -i supabase-db psql -v ON_ERROR_STOP=1 -U supabase_admin -d ximi4ka_shop \
  -c "SELECT name FROM migrations ORDER BY id DESC LIMIT 1;" \
  -c "SELECT table_name, column_name, data_type, is_nullable, column_default FROM information_schema.columns WHERE (table_name='order_items' AND column_name='gift_source') OR (table_name='site_settings' AND column_name='roulette_enabled') OR table_name='roulette_spins' ORDER BY 1, 2;"
```

Перед включением рулетки (чек-лист владельца):

- убедиться, что на проде `NEXT_PUBLIC_API_URL` (`deploy/web.env`) и `WEB_ORIGIN` (`deploy/app.env`) равны
  `https://ximi4ka.ru`. Окно рулетки ходит в api из браузера, а `new.ximi4ka.ru` отдаёт `/api` редиректом 301 — спин
  и привязка приза не пройдут; с другим `WEB_ORIGIN` CORS не пустит запросы с куки. Если значения менялись — нужна
  пересборка витрины (`bash deploy/deploy.sh --no-pull`): `NEXT_PUBLIC_*` вшиваются на этапе сборки;
- задать в `deploy/app.env` секрет `ROULETTE_IP_PEPPER` (`openssl rand -hex 32`) и перезапустить api: лимит «3
  спина в сутки с IP» хранит не адрес, а HMAC-SHA256 от него с этим секретом. Без него берётся `ADMIN_SESSION_SECRET`,
  а если нет и его — случайный секрет на запуск процесса (тогда лимит обнуляется при каждом перезапуске api). Секрет не
  менять во время акции: счётчик спинов за сутки начнётся заново;
- сигнал «Рулетка: второй приз» (`roulette:double_prize`) в рабочем чате значит: заказ оплачен после отказа или отмены,
  а приз уже не вернуть. Такой заказ в СДЭК сам **не уходит** — решите про приз и нажмите «Создать в СДЭК» в карточке
  заказа в админке;
- вычитать страницу `/ruletka-pravila` — это юридический текст, черновик (`noindex`, не в меню и не в sitemap); дата
  окончания там пока помечена «уточняется»; вычитать и тексты окна и корзины («Подарок к заказу», «Приз уже в вашем
  заказе.», «Приз истёк», «Написать нам» и остальные);
- только после вычитки включить рулетку в админке («Настройки»);
- окно и значок 🎁 видят все посетители витрины, не только покупатели; спин не требует входа, но приз применяется
  только к заказу **вошедшего** покупателя (гость и «Купить в 1 клик» приза не получают);
- ограничения: один спин на браузер, не больше трёх спинов в сутки с одного IP (скользящие 24 часа), один приз на
  аккаунт и один на номер телефона;
- в дату окончания акции **выключить рулетку в админке вручную**: дата на странице правил — только текст, код по ней
  ничего не выключает. Призы, выигранные до выключения, живут свои 7 дней и применяются к заказам;
- неоплаченный заказ с призом, который перешёл в `failed` или `cancelled`, возвращает приз сам (в пределах его 7
  дней). Заказ, брошенный в `pending` и так и не закрытый, приз держит: **отмените его в админке** — переход
  `pending` → `cancelled` вернёт приз кодом. Руками `pending` не освобождать: если такой заказ потом оплатят, код
  перепроверяет приз только для заказов из `failed`/`cancelled`, и посылка уйдёт с призом при свободном спине. SQL
  ниже — запасной путь для заказа, который уже `failed` или `cancelled`, ни разу не оплачивался (`paid_at IS NULL`),
  а спин всё ещё за ним числится (никогда для оплаченных: приз может лежать в посылке):

```bash
docker exec -i supabase-db psql -v ON_ERROR_STOP=1 -U supabase_admin -d ximi4ka_shop <<'SQL'
UPDATE roulette_spins s
   SET claimed_order_id = NULL, claimed_at = NULL,
       expires_at = CASE WHEN s.customer_id IS NULL THEN LEAST(s.expires_at, now()) ELSE s.expires_at END
  FROM orders o
 WHERE s.claimed_order_id = o.id
   AND o.order_number = '<номер заказа>'
   AND o.status IN ('failed', 'cancelled')
   AND o.paid_at IS NULL
RETURNING s.id, o.order_number, o.status;
SQL
```

`UPDATE 0` — заказ оплачивался, не в `failed`/`cancelled` или приз за ним не числится. Строка приза в самом заказе
остаётся; если заказ потом всё же оплатят, код сам снова закрепит приз (если он свободен) или пришлёт менеджеру сигнал
«двойной приз».

Найти спин покупателя (по почте: приз, срок, каким заказом занят):

```bash
docker exec -i supabase-db psql -v ON_ERROR_STOP=1 -U supabase_admin -d ximi4ka_shop <<'SQL'
SELECT s.id, s.tier, p.name AS prize, s.created_at, s.expires_at, s.expires_at > now() AS alive,
       o.order_number AS claimed_by, s.claimed_at
  FROM customers c
  JOIN roulette_spins s ON s.customer_id = c.id
  LEFT JOIN products p ON p.id = s.prize_product_id
  LEFT JOIN orders o ON o.id = s.claimed_order_id
 WHERE c.email = lower('<почта>');
SQL
```

### Шансы и призы с 11.12.2026

Шансы 75 / 22 / 2,5 / 0,4 / 0,1 % (`ROULETTE_TIER_WEIGHTS` в `shared/src/types/roulette.ts`). Редкий пул — «Три
кислоты», «Мини-набор» и месяц платформы learn; «ОВР-набор» и «Цветные реактивы» из призов убраны. Эпик — поровну
«Мини-Химичка» и три месяца платформы learn (`learn-platform-3-months`, SKU `LEARN3M`, не опубликован); «Мини-Химичку»
вернули 12.12.2026, шанс эпика тот же 0,4 %. Спины, выпавшие до выкатки, остаются в силе со своими призами.

После деплоя — один раз создать товар-заглушку эпика (из `/opt/ximishop/app`; месячный приз уже есть, его скрипт не
трогает). Пока товара нет, выпавший эпик отдаёт приз редкого пула:

```bash
C="docker compose --env-file deploy/web.env -f deploy/docker-compose.yml"
# 1. Dry-run: learn-platform-month — exists, learn-platform-3-months — created
$C exec -T ximishop-api node api/dist/seeds/apply-roulette-learn-prize.js --dry-run
# 2. Запись
$C exec -T ximishop-api node api/dist/seeds/apply-roulette-learn-prize.js
```

Доступ к платформе на 3 месяца менеджер выдаёт вручную, как и месячный: в Telegram-карточке заказа та же подсказка.

Откат. Порядок: выключить рулетку в админке (новые спины перестают выдаваться), затем откатить мёрж-коммит (revert) или выкатить коммит до него. Старый
код таблицу `roulette_spins` и колонку `gift_source` игнорирует, так что откат безопасен без правок схемы. Выданные и
ещё не использованные призы старый код **не применяет** — покупателям, которые обратятся, сказать об этом вручную.
Полное удаление (только если рулетка не вернётся) — от `supabase_admin`:

```bash
docker exec -i supabase-db psql -v ON_ERROR_STOP=1 -U supabase_admin -d ximi4ka_shop \
  -c 'DROP TABLE IF EXISTS roulette_spins;' \
  -c 'ALTER TABLE order_items DROP COLUMN IF EXISTS gift_source;' \
  -c 'ALTER TABLE site_settings DROP COLUMN IF EXISTS roulette_enabled;' \
  -c "DELETE FROM migrations WHERE name = 'AddRoulette1790910000000';"
```

## Товар: полный заголовок H1 (миграция `AddProductH11790890000000`)

Короткое `name` идёт в карточки каталога, корзину и заказы («Химичка 3.0»), новая
колонка `products.h1` — полный заголовок с ключом на странице товара, в AMP, Турбо,
JSON-LD и YML («Набор химика для опытов Химичка 3.0»). Пустой `h1` — везде `name`,
поэтому до заполнения поля ничего на сайте не меняется.

Новый код api читает колонку сразу, а `deploy.sh` гоняет миграции уже после
переключения контейнеров: без колонки страницы товаров упадут. Поэтому колонку
добавить **до** мёржа (мгновенно, без блокировки на запись):

```bash
# 1. владелец products (ожидаем ximishop_user; иначе — ALTER TABLE products OWNER TO ximishop_user)
docker exec -i supabase-db psql -U supabase_admin -d ximi4ka_shop \
  -c "SELECT tablename, tableowner FROM pg_tables WHERE schemaname='public' AND tablename IN ('products','migrations');"
# 2. колонка заранее, от superuser (идемпотентно)
docker exec -i supabase-db psql -U supabase_admin -d ximi4ka_shop \
  -c 'ALTER TABLE products ADD COLUMN IF NOT EXISTS h1 varchar(255);'
```

После деплоя: в логе деплоя `миграция применена: AddProductH11790890000000`, и

```bash
curl -s 'https://ximi4ka.ru/api/public/products/himichka-30' | grep -o '"h1":[^,]*'
```

отдаёт `"h1":null` (до заполнения). Заполнение — в админке товара: сначала поле
«Заголовок H1 на странице товара», потом укоротить «Название». В обратном порядке
страница товара на время останется без ключа в H1.

Откат: старый код колонку игнорирует, откат кода безопасен без отката схемы.

## Фото без фона в карточках (миграция `AddProductImageTransparency1790920000000`)

Карточка каталога ставит фото «как набор» (коробка выступает над карточкой, без белой
рамки), если первое фото товара из админки — без фона. Прозрачность api определяет по
самому файлу при сохранении товара и пишет в новую колонку `product_images.transparent`
(`null` — не проверено). Пока у первого фото не `true`, карточка как раньше: у наборов и
комбо — статичные фото из `web/public/img/kits`, у остальных — фото в белой рамке.

Как и с H1: новый код api читает колонку сразу, а `deploy.sh` гоняет миграции после
переключения контейнеров. Колонку добавить **до** мёржа (мгновенно, без блокировки):

```bash
# 1. владелец product_images (ожидаем ximishop_user; иначе — ALTER TABLE product_images OWNER TO ximishop_user)
docker exec -i supabase-db psql -U supabase_admin -d ximi4ka_shop \
  -c "SELECT tablename, tableowner FROM pg_tables WHERE schemaname='public' AND tablename='product_images';"
# 2. колонка заранее, от superuser (идемпотентно)
docker exec -i supabase-db psql -U supabase_admin -d ximi4ka_shop \
  -c 'ALTER TABLE product_images ADD COLUMN IF NOT EXISTS transparent boolean;'
```

После деплоя — один раз пометить уже загруженные фото (из `/opt/ximishop/app`):

```bash
C="docker compose --env-file deploy/web.env -f deploy/docker-compose.yml"
# 1. Dry-run: в итоговой строке cutouts ждём all-4-kits, himichka-elektro-oge, zapas-reaktivov-1
$C exec -T ximishop-api node api/dist/seeds/apply-image-transparency.js --dry-run
# 2. Запись (только фото с transparent = null; --all — пересчитать все)
$C exec -T ximishop-api node api/dist/seeds/apply-image-transparency.js
# 3. Проверка: у первого фото комбо "transparent":true
curl -s 'https://ximi4ka.ru/api/public/products/all-4-kits' | grep -o '"transparent":[a-z]*' | head -1
```

Вместо шага 2 можно открыть товар в админке и нажать «Сохранить» — сохранение тоже
проверяет фото. Новые фото помечаются сами при сохранении товара.

Откат: старый код колонку игнорирует, откат кода безопасен без отката схемы.

## ximi4ka ID: вход в XimiLearn аккаунтом магазина

Спека — `docs/superpowers/specs/2026-09-29-ximi4ka-id-sso-design.md`. Магазин
выдаёт вход, learn его принимает; пока секрет не задан, клиент выключен и
`/api/account/sso/authorize` отвечает 400.

1. Секрет: `openssl rand -hex 32`. Одно и то же значение — в
   `SSO_LEARN_CLIENT_SECRET` (`deploy/app.env`) и в
   `XIMI4KA_SSO_CLIENT_SECRET` у learn.
2. `SSO_LEARN_REDIRECT_URIS=https://learn.ximi4ka.ru/api/auth/ximi4ka/callback` —
   точное совпадение, без слэша в конце.
3. Миграция `AddSsoAuthCodes1790720000000` накатывается деплоем, как и
   остальные.
4. Проверка: на learn нажать «Войти через ximi4ka» — магазин спросит код или
   Telegram (или сразу вернёт, если вход в магазине уже был), и learn откроет
   кабинет.

Таблица `sso_auth_codes` (коды на минуту) тоже пока не чистится автоматически.

## Перенос картинок с Tilda

Фото товаров, обложки и картинки статей лежат на `static.tildacdn.com`; если
подписку Tilda не продлить, они пропадут вместе с `<picture>` в YML-фиде.
Скрипт `api/src/scripts/migrate-tilda-images.ts` находит ссылки на
`static|thb|optim.tildacdn.com` в БД (картинки товаров, `og_image`, обложки,
блоки и переводы страниц/статей/товаров/категорий, настройки сайта, снимки
правок), скачивает файлы (только GET) в `uploads/tilda/<sha256>.<ext>` и
подменяет ссылку на `/uploads/tilda/…`. Одинаковое содержимое хранится одним
файлом; карта «ссылка → путь» лежит в `uploads/tilda-image-map.json`, поэтому
повторный запуск уже перенесённое не качает. Ошибка одной картинки не
останавливает прогон: старая ссылка остаётся, ошибка печатается в отчёте и
выставляет код выхода 1.

Порядок на сервере (из `/opt/ximishop/app`):

```bash
C="docker compose --env-file deploy/web.env -f deploy/docker-compose.yml"

# 1. Dry-run (по умолчанию): план без скачивания и без записи
$C exec -T ximishop-api node api/dist/scripts/migrate-tilda-images.js

# 2. Бэкап БД перед записью
docker exec supabase-db pg_dump -U supabase_admin -Fc ximi4ka_shop \
  > /root/backups/ximi4ka_shop.before-tilda-images.dump
docker run --rm -v ximishop_ximishop-uploads:/u -v /root/backups:/b alpine \
  tar czf /b/uploads.before-tilda-images.tgz -C /u .

# 3. Запись: скачать и заменить ссылки (одна транзакция по БД)
$C exec -T ximishop-api node api/dist/scripts/migrate-tilda-images.js --apply

# 4. Проверка (витрина подхватит новые ссылки в течение ~минуты — ISR 60 с)
docker exec supabase-db psql -U supabase_admin -d ximi4ka_shop -Atc \
  "SELECT count(*) FROM product_images WHERE url LIKE '%tildacdn%'"   # ждём 0
curl -s https://new.ximi4ka.ru/yml.xml | grep -c tildacdn              # ждём 0
```

Если в отчёте есть ошибки — повторить шаг 3 позже (нерабочие ссылки так и
останутся ссылками на Tilda, остальное уже перенесено).

**Откат.** Скрипт ничего не удаляет: ссылки на Tilda живы, пока жива подписка, а
файлы в томе безвредны. Чтобы вернуть ссылки, восстановить БД из дампа шага 2
при остановленном api:

```bash
$C stop ximishop-api
docker cp /root/backups/ximi4ka_shop.before-tilda-images.dump supabase-db:/tmp/before.dump
docker exec supabase-db pg_restore -U supabase_admin -d ximi4ka_shop --clean --if-exists --no-owner /tmp/before.dump
$C start ximishop-api
```

Заказы, оформленные после дампа, при этом пропадут — откатывать в тихое время.

**Сид-импорты после переноса.** `import:tilda-catalog` / `import:tilda-articles`
каждый раз перезаписывают картинки значениями из `api/data/*.json` (там остались
ссылки на Tilda, сами JSON не правятся). Чтобы повторный импорт не вернул Tilda,
сиды подставляют перенесённые картинки по карте: по умолчанию из
`uploads/tilda-image-map.json` (так работает при запуске в контейнере), либо с
ноутбука с явным путём к карте, скопированной с сервера:

```bash
$C exec -T ximishop-api cat /app/api/uploads/tilda-image-map.json > /tmp/tilda-image-map.json
DATABASE_URL=… npm run import:tilda-catalog -w api -- --image-map /tmp/tilda-image-map.json
# --no-image-map — оставить ссылки на Tilda как в JSON
```

После переноса `images.remotePatterns` для `static.tildacdn.com` в
`web/next.config.ts` можно оставить на переходный период; убрать, когда в БД не
останется ни одной ссылки на tildacdn.

## Хвосты

- Апекс `ximi4ka.ru` остаётся на Tilda; noindex снимать только при его переключении.
- CMS-страницы 1:1 с Tilda не перенесены — список в `api/data/cms-pages-todo.md`
  (`/policy`, `/oferta`, `/faq`, `/success`, `/fail` и др.).
- Картинки товаров и статей — на static.tildacdn.com, пока не прогнан `migrate-tilda-images` (см. «Перенос картинок с Tilda»).
- `web/middleware.ts` → конвенция `proxy` (deprecation Next 16).

## Проверено локально перед выездом

Весь стек прогнан на ноутбуке в docker (postgres в контейнере с восстановленным
дампом, api, web, Caddy перед ними): `deploy.sh` отрабатывает целиком, миграции
накатываются внутри контейнера, витрина отдаёт 62 товара, категории, блог и
фиды. По дороге этим прогоном пойманы три дефекта, которые ломали и прод на
Vercel: пустая сборка при `build.network`, 500 на `/categories/*` и пустой
YML-фид.
