# Supreme Bot 3.18.0 — деплой бележки (махане на Agency, текст при покой, Redis само кеш)

Какво носи (от гледна точка на деплоя):
- **миграция `v65_agency_removal`** — трие `agencies`, `servers.agencyId` и `payment_logs.agencyId`;
  бившите места получават безплатен датиран White-label грант. **Необратима:** след нея откат на кода
  към <3.18.0 не се поддържа (раздел 4);
- **миграция `v66_compliance`** — две nullable колони и **изпразва сесиите** (`express_sessions`,
  `sessions`): всички потребители влизат наново;
- **миграция `20261223000000_v67_audit_free_text`** — само данни, схемата не се сменя: в
  `audit_logs` маха откритите `metadata.reason` (затворени тикети) и `metadata.note` (решения по
  кандидатури), оставя `hasReason`/`hasNote`. Необратима за това копие (текстът остава запечатан в
  тикета/кандидатурата и в pre-deploy дъмпа); идемпотентна;
- **`agency-sunset.mjs`** в backend entrypoint-а насрочва края на Stripe абонаментите на агенциите
  ПРЕДИ v65 и анулира (void) отворените им просрочени фактури (MO3 — не е refund и не е такса);
  никога не връща пари и не таксува;
- **контейнерният nginx записва истинското IP на клиента** (VP5: `set_real_ip_from` за мрежата на
  Docker и 127.0.0.1, `real_ip_header X-Forwarded-For`); форматът на лога е същият (`supreme_noargs`);
- **текстът на тикетите и кандидатурите се запечатва** с `ENCRYPTION_KEY` (`enc1:…`); старият текст се
  догонва от нощната задача (04:30) или ръчно (раздел 3);
- **Redis е само кеш** — без AOF и без RDB, стартира като потребител `redis`.

Пълният ред и откатът — `docs/AGENCY_REMOVAL_SPEC.md` („Ред на деплоя“, „Откат“); текстът на
известието — `docs/NOTICE_3.18.0.md`. Условията за деплой са 1.1 (гейт без клиенти)
и 1.7 (логът на хост проксито) — без чакане на известия (решение на собственика, 17.12.2026).

Всички команди се пускат **на сървъра**. Блоковете са за копиране без промени — няма места за
попълване. Нито една команда не печата стойност на ключ.

## 1. Преди деплоя — само четене

**Решение на собственика (17.12.2026):** действащи клиенти няма, затова деплоят е днес, **без чакане
на известия**; отворените въпроси са решени, както агентите предложиха в ревюто.

**1.0. Discord магазинът — не е условие** (уточнено на 22.12.2026: собственикът още няма магазин). Командата за
деплой носи `SMOKE_ALLOW_BILLING_UNCONFIGURED=1`: проверката за магазина става бележка, всичко друго остава
гейт. Когато магазинът е готов, живият сайт показва `"provider":"discord"` и `"configured":true`
(`backend/src/lib/billing.js`, `billingConfig`) и променливата вече не е нужна:

```bash
curl -fsS http://127.0.0.1:8080/api/billing/config; echo
```

При `"configured":false` виж кое липсва — печата само името и `set`/`EMPTY`, никога стойността
(трите имена са от `missingDiscordBillingConfig`; backend чете `backend/.env` по `env_file`):

```bash
sudo awk -F= '/^(DISCORD_CLIENT_ID|DISCORD_SKU_PREMIUM|DISCORD_SKU_WHITELABEL)=/{v=$2; gsub(/["\047\r ]/,"",v); print $1, (v==""?"EMPTY":"set")}' /opt/few-few/shared/SupremeDiscordBot/backend/.env
```

Очаквано: три реда, всички `set`. Ръчно в Discord Developer Portal → приложението → Monetization:
двата месечни SKU (Premium и White-label) са **публикувани** и id-тата им съвпадат с
`DISCORD_SKU_PREMIUM` / `DISCORD_SKU_WHITELABEL`. Нещо липсва → **не деплойвай**: бившите места
по агенция губят White-label след датата на гранта без начин да го купят, а `deploy/smoke.sh`
(раздел 6) ще падне на `BILLING_PROVIDER е discord, но SKU/client id липсват`.

**1.1. Гейт без клиенти** — решението „без известие“ важи **само ако няма нито един клиент**. Само
четене (`BEGIN READ ONLY`; запис в транзакцията пада). Услугата `postgres`, потребителят `"bot"` и
базата `"discordbot"` са от `docker-compose.yml` (`${POSTGRES_USER:-bot}`, `${POSTGRES_DB:-discordbot}`)
и `.env.example`; командата не чете и не печата парола. Очаквано: четири реда `име|0`.

```bash
sudo docker compose -f /opt/few-few/current/SupremeDiscordBot/docker-compose.yml exec -T postgres psql -v ON_ERROR_STOP=1 -U "bot" -d "discordbot" -Atx -c "BEGIN READ ONLY; SELECT (SELECT count(*) FROM \"servers\" WHERE \"isPremium\" OR \"planSource\" IN ('discord','stripe')) AS paid_servers, (SELECT count(*) FROM \"agencies\" WHERE \"active\" OR \"accessUntil\" > now()) AS live_agencies, (SELECT count(*) FROM \"users\" u WHERE u.\"globalRole\" = 'USER' AND (EXISTS (SELECT 1 FROM \"sessions\" s WHERE s.\"userId\" = u.\"id\") OR EXISTS (SELECT 1 FROM \"express_sessions\" e WHERE e.\"sess\"->>'userId' = u.\"id\") OR u.\"email\" IS NOT NULL OR EXISTS (SELECT 1 FROM \"api_keys\" k WHERE k.\"userId\" = u.\"id\"))) AS logged_in_users, (SELECT count(*) FROM \"servers\" WHERE \"customBotToken\" IS NOT NULL AND \"botRemovedAt\" IS NULL AND \"isPremium\" = false) AS custom_bots_without_plan; COMMIT;"
```

Четирите броя:
1. `paid_servers` — сървъри с `isPremium` = true или `planSource` IN (`discord`, `stripe`);
2. `live_agencies` — живи агенции (`agencies`: `active` или `accessUntil` в бъдещето — като в 1.2);
3. `logged_in_users` — потребители, които **някога** са влизали: `users` без екипна роля
   (`globalRole` = `USER`), за които е вярно поне едно от четирите: сесия в `sessions` (OAuth,
   `userId`); сесия в `express_sessions` (`sess.userId`, `routes/auth.js`); `email` IS NOT NULL
   (имейлът се пише само при OAuth вход — `routes/auth.js`, „Upsert user“); ключ в `api_keys`
   (`userId`; ключ създава само влязъл потребител). Изтеклите сесии се чистят, затова само сесиите не
   стигат. Поле `lastLoginAt` няма в схемата; ред в `users` сам не значи вход (`lib/ensureUser.js` го
   прави и без вход). Таблиците и колоните са сверени със схемата на живата версия (3.17.1, `main`) —
   заявката върви преди деплоя. **Броят е долна граница:** вход без потвърден имейл, чиито сесии вече
   са изчистени и без API ключ, не оставя следа (в 3.17.1 входът не пише одит). Затова гейтът се
   допълва от знанието на собственика — знаеш ли за клиент, спри, дори числото да е 0;
4. `custom_bots_without_plan` — сървъри с `customBotToken` IS NOT NULL и `botRemovedAt` IS NULL без
   право (`isPremium` = false).

**Правило: всяко число > 0 → СПРИ.** Решението „без предизвестие“ отпада: има клиент, на когото
3.18.0 сменя услугата, и важат 14/30-дневните известия (`docs/NOTICE_3.18.0.md`); решава
собственикът. Грешка на `psql` (изход ≠ 0, напр. `role "bot" does not exist` или липсваща таблица) също
е СПРИ — гейтът не е минал. Имената на живия сървър (не са тайни) — `sudo grep -E
'^POSTGRES_(USER|DB)=' /opt/few-few/shared/SupremeDiscordBot/.env`.

**1.2. Кого засяга** (заявката от `docs/NOTICE_3.18.0.md`, „Първо — провери кого засяга“; там е и
командата за CSV списъка — по желание за архив, данните изчезват с деплоя):

```bash
docker exec supremebot_postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT \"planSource\" AS source, count(*) AS agencies, count(*) FILTER (WHERE active OR \"accessUntil\" > now()) AS live, count(*) FILTER (WHERE \"stripeSubscriptionId\" IS NOT NULL) AS with_stripe FROM \"agencies\" GROUP BY \"planSource\";" -c "SELECT count(*) AS seats FROM \"servers\" WHERE \"agencyId\" IS NOT NULL;"'
```

- 0 реда и `seats` = 0 → няма засегнати; ключът на Stripe не е нужен за стъпката.
- ред със `source` = `discord` → спри (Discord абонамент не се спира от кода).
- `with_stripe` > 0 → нужен е живият `STRIPE_SECRET_KEY` (1.3).

**1.3. Класът на `STRIPE_SECRET_KEY`** — печата само `live` / `restricted-live` / `TEST` / `EMPTY` /
`OTHER`, никога ключа:

```bash
sudo awk -F= '/^STRIPE_SECRET_KEY=/{v=$2; gsub(/["\047\r ]/,"",v); print (v~/^sk_live_/?"live":v~/^rk_live_/?"restricted-live":v~/_test_/?"TEST":v==""?"EMPTY":"OTHER")}' /opt/few-few/shared/SupremeDiscordBot/backend/.env
```

При `with_stripe` > 0 трябва да е `live` (или `restricted-live` с право за запис на абонаменти).
`TEST`/`EMPTY`/`OTHER` → `deploy.sh` ще спре на `agency-sunset --check` (2.1), без да пипа контейнерите.

**1.4. `ENCRYPTION_KEY` е наличен** (64 hex знака, с или без кавички) — очакван изход `1`:

```bash
sudo grep -cE "^ENCRYPTION_KEY=(\"[0-9a-fA-F]{64}\"|'[0-9a-fA-F]{64}'|[0-9a-fA-F]{64})[[:space:]]*\$" /opt/few-few/shared/SupremeDiscordBot/backend/.env
```

`0` → не деплойвай и **не генерирай нов ключ** на живия сървър (шифрованите данни се губят) —
`deploy/BACKUP.md` §1а. Ключът трябва да е и **офлайн**, отделно от паролата на бекъпите; хешът за
сверка с офлайн копието е в същия раздел.

**1.5. Място за запечатването (VP6).** Първото запечатване пише нова версия на всеки стар ред (около 2
пъти по-голяма) и оставя мъртви редове до autovacuum. Свободното място на тома на Docker трябва да е
поне колкото `need_free` (3 × размера на трите таблици):

```bash
docker exec supremebot_postgres sh -c "psql -U \"\$POSTGRES_USER\" -d \"\$POSTGRES_DB\" -c \"SELECT c.relname AS table_name, pg_size_pretty(pg_total_relation_size(c.oid)) AS size FROM pg_class c WHERE c.relkind = 'r' AND c.relname IN ('ticket_messages','applications','tickets') ORDER BY 1;\" -c \"SELECT pg_size_pretty(3 * sum(pg_total_relation_size(c.oid))) AS need_free FROM pg_class c WHERE c.relkind = 'r' AND c.relname IN ('ticket_messages','applications','tickets');\""
df -h "$(docker info -f '{{.DockerRootDir}}')"
```

`Avail` < `need_free` → първо освободи място (или отложи деплоя).

**1.6. Копие на `.env` файловете** (и четирите, права 600, папка 700; ако папката вече съществува,
командата не прави нищо):

```bash
sudo test ! -e /root/supremebot-env-before-3.18.0 && sudo cp -a /opt/few-few/shared/SupremeDiscordBot /root/supremebot-env-before-3.18.0 && sudo chmod 700 /root/supremebot-env-before-3.18.0 && sudo ls -lR /root/supremebot-env-before-3.18.0
```

Това е копие на същия диск. `ENCRYPTION_KEY` трябва да е и офлайн (1.4).

**1.7. Обратният прокси на хоста (VP5/LG10) — условие преди деплоя.**
Политиката обещава, че в лога на услугата остават само IP, време, метод, път и статус — без браузър,
препращач и query низ. Контейнерният nginx вече го спазва и записва **истинското IP** на клиента
(`frontend/nginx.conf`: `set_real_ip_from 172.16.0.0/12;` и `127.0.0.1;`, `real_ip_header
X-Forwarded-For;`, `real_ip_recursive on;` — мрежата `supremebot` в `docker-compose.yml` няма изрична
подмрежа). Сайт-блокът на хоста не е в репото и по подразбиране пише формат `combined` (UA, referrer,
пълния адрес) — затова там логът се изключва. **Задължително ПРЕДИ деплоя (раздел 2):** от 3.18.0
политиката го обещава, затова деплой с работещ `combined` лог на хоста не се пуска. Проверката 1.7.1 е
само за четене; промяната (1.7.2 или 1.7.3) прави **собственикът**. Деплой — едва когато 1.7.1 показва
`access_log off; # VP5 3.18.0` в сайт-блока на nginx или няма `log` в сайт-блока на Caddy.

**1.7.1. Проверка — само четене** (същата като в `deploy/README.md`, частта за Supreme):

```bash
sudo grep -rlsF 'supremebot.carbonstealth.eu' /etc/nginx /etc/caddy
sudo grep -rnsE 'supremebot\.carbonstealth\.eu|access_log|^[[:space:]]*log([[:space:]]|\{|$)' /etc/nginx /etc/caddy
```

Файл под `/etc/nginx` → 1.7.2. Файл под `/etc/caddy` → 1.7.3.

**1.7.2. nginx на хоста — `access_log off;` в сайт-блока на Supreme.** Търси само във включените
сайтове (`-R` следва симлинковете в `sites-enabled`); иска точно един файл, иначе спира без да пипа
нищо. Бекъп в `/root/nginx-supreme-vhost-before-3.18.0.conf` (само при първо пускане), ред
`access_log off;` след всеки `server_name` на домейна (`off` отменя всички `access_log` на нивото на
блока), `nginx -t`; пада ли — файлът се връща от бекъпа и няма reload. Второ пускане не прави нищо:

```bash
sudo bash -euo pipefail -c '
f="$(grep -RlsF "supremebot.carbonstealth.eu" /etc/nginx/sites-enabled /etc/nginx/conf.d || true)"
[ "$(printf "%s" "$f" | grep -c .)" -eq 1 ] || { echo "очаквам точно 1 файл със supremebot.carbonstealth.eu, намерени: ${f:-0}" >&2; exit 1; }
real="$(readlink -f "$f")"
if grep -qF "access_log off; # VP5 3.18.0" "$real"; then echo "вече е направено: $real"; exit 0; fi
bak="/root/nginx-supreme-vhost-before-3.18.0.conf"
[ -e "$bak" ] || cp -a "$real" "$bak"
sed -i -E "/^[[:space:]]*server_name[^;]*supremebot\.carbonstealth\.eu/a\    access_log off; # VP5 3.18.0" "$real"
grep -nF "access_log off; # VP5 3.18.0" "$real"
nginx -t || { cp -a "$bak" "$real"; echo "nginx -t падна — файлът е върнат от $bak" >&2; exit 1; }
systemctl reload nginx
echo "готово: $real (бекъп: $bak)"
'
```

Връщане: `sudo cp -a /root/nginx-supreme-vhost-before-3.18.0.conf` върху файла, който командата
отпечата, после `sudo nginx -t && sudo systemctl reload nginx`.

**1.7.3. Caddy на хоста.** Caddy без `log` в сайт-блока не пише access лог. Ако 1.7.1 показа `log` в
блока на `supremebot.carbonstealth.eu` — бекъп, махни директивата `log` (с блока ѝ `{…}`) само от
този сайт-блок, провери и презареди:

```bash
sudo cp -a /etc/caddy/Caddyfile /root/Caddyfile-before-3.18.0
sudo nano /etc/caddy/Caddyfile
sudo caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile && sudo systemctl reload caddy
```

`caddy validate` падне ли — `sudo cp -a /root/Caddyfile-before-3.18.0 /etc/caddy/Caddyfile`.

**1.8. E-mail през Brevo — задължителна стъпка ПРЕДИ задаването на `BREVO_API_KEY`.** Не е условие за
деплоя: без `BREVO_API_KEY` и `MAIL_FROM` пощата е изключена (`sendMail` връща `mail_disabled` без
мрежа — `backend/.env.example`, „Служебни известия по имейл“). Ключът се слага едва след двете стъпки:

1. Собственикът пише на **поддръжката на Brevo** и иска изключване на проследяването на отваряния и
   кликове за акаунта (според Brevo става при поискване). Причина: `removeTrackingPixel` действа само при
   Enterprise, а `contactPixelTrackingConsent: false` само анонимизира статистиката
   (`backend/src/lib/mailer.js`, коментарът при `to:`).
2. След като ключът е сложен, прати **едно тестово писмо** до себе си и провери: писмото е само текст
   (без HTML част) и връзките в него **не** са пренаписани през домейн на Brevo. Ако са пренаписани —
   текстът в политиката остава верен:
   „писмата са само текст; статистиката за отваряния и кликове (ако има такава) е анонимна“,
   но запиши резултата (дата, какво се вижда) в бележките по релийза.

Без това e-mail не се включва: без потвърждение от Brevo по стъпка 1 `BREVO_API_KEY` остава празен; без
проверено тестово писмо по стъпка 2 ключът се маха от `.env` и backend се рестартира.

## 2. Деплой

Командите са **само от `main`** — PR-ът на 3.18.0 е слят (зелен гейт, база `main`). `fetch-deploy.sh`
сваля архива на `REF=main` (подразбиране), проверява, че е от това репо, и подава `ARCHIVE=` на
`deploy/autodeploy.sh` **от архива** (`deploy/fetch-deploy.sh`, „Предавам на autodeploy.sh…“) — тоест
новата подсказка за откат и новият `deploy.sh` важат още в този пробег. Ако Supreme е разгърнат от друг
ref, пазачът спира преди свалянето; смяната е съзнателна с `ALLOW_REF_SWITCH=1`.

```bash
sudo SMOKE_ALLOW_BILLING_UNCONFIGURED=1 PROJECTS="SupremeDiscordBot" bash /opt/few-few/current/deploy/fetch-deploy.sh
```

`SMOKE_ALLOW_BILLING_UNCONFIGURED=1` е нужен, докато магазинът в Discord не е настроен (раздел 1.0).

Какво става по ред (`deploy/autodeploy.sh` → `deploy_supreme`, после `SupremeDiscordBot/deploy.sh`):

1. `.env` файловете се пренасят от `/opt/few-few/shared/SupremeDiscordBot/`; липсва ли някой — спира.
2. **Криптиран дъмп преди миграциите** → `/var/backups/supreme/pre-deploy-<час>.dump.gpg`
   (`supreme_pre_deploy_dump`; без парола или gpg — спира).
3. `deploy.sh`: проверка на `.env` (вкл. `ENCRYPTION_KEY` от 64 hex) → `pull` + `build --pull`.
4. **2.1 — `agency-sunset --check` ПРЕДИ подмяната:** `docker compose up -d --no-recreate --wait postgres`
   (работещата база не се пресъздава; при първа инсталация се създава), после
   `docker compose run --rm --no-deps -T --entrypoint node backend scripts/agency-sunset.mjs --check`.
   Изход ≠ 0 → `[deploy] agency-sunset --check се провали — старите контейнери не са пипани`, деплоят
   спира, сайтът продължава на 3.17.1. Редовете на проверката почват с `[agency-sunset:check]`; там
   е и **броят отворени фактури, които sunset ще анулира** — редът
   `MO3: … фактури биха се анулирали (past_due, unpaid, incomplete; само отворени).`
   (`backend/scripts/agency-sunset.mjs`, режим `--check`; void, не refund и не такса). Запиши броя:
   след деплоя го сравни с редовете на `[agency-sunset]` в 3.1.
5. `docker compose up -d` → backend entrypoint: `agency-sunset.mjs` (насрочва края в Stripe,
   анулира отворените фактури) → `prisma migrate deploy` (`20261221000000_v65_agency_removal`,
   `20261222000000_v66_compliance`, `20261223000000_v67_audit_free_text`) → проверка на схемата →
   старт. `deploy.sh` чака до 120 s здрав backend.
6. Health на `127.0.0.1:8080` и `deploy/smoke.sh`; IndexNow само след зелен smoke.

При провал `autodeploy.sh` печата `supreme_rollback_hint` — виж раздел 4, преди да направиш каквото и да е.

## 3. След деплоя

**3.0. Първо — ключът за шифроване.** Очаквано: `{"status":"ok","database":"up"}` и `HTTP 200`, а
вторият ред — `0`:

```bash
curl -sS -w '\nHTTP %{http_code}\n' http://127.0.0.1:8080/api/health
curl -sS http://127.0.0.1:8080/api/health | grep -c key_mismatch
```

`HTTP 503` с `{"status":"degraded","database":"up","encryption":"key_mismatch"}` (`backend/src/index.js`,
`/api/health`; `backend/src/lib/encryptionKeyCheck.js`) → backend не може да отвори вече запечатан текст, тоест `ENCRYPTION_KEY`
в `backend/.env` е **сменен**. **Не продължавай:** не пускай 3.3 (би запечатал нов текст с грешния
ключ) и не генерирай ключ. Свери ключа с копието от 1.6 и с офлайн копието по хеша от
`deploy/BACKUP.md` §1а; решава собственикът.

**3.1. Миграциите и сесиите** — v65, v66 и v67 с `finished_at`, `rolled_back_at` празно; сесиите са
изпразнени от v66 (числата са само от влезлите след деплоя):

```bash
docker exec supremebot_postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT migration_name, finished_at, rolled_back_at FROM _prisma_migrations ORDER BY started_at DESC LIMIT 3;" -c "SELECT (SELECT count(*) FROM express_sessions) AS express_sessions, (SELECT count(*) FROM sessions) AS sessions;"'
docker logs supremebot_backend 2>&1 | grep -E '\[(entrypoint|agency-sunset)\]' | tail -n 30
```

**3.2. Redis е само кеш** — очаквано: `appendonly` / `no`, `save` / празно, потребител `redis`,
празна `/data`:

```bash
docker exec supremebot_redis sh -c 'REDISCLI_AUTH="$REDIS_PASSWORD" redis-cli CONFIG GET appendonly; REDISCLI_AUTH="$REDIS_PASSWORD" redis-cli CONFIG GET save'
docker exec supremebot_redis stat -c %U /proc/1
docker exec supremebot_redis ls -A /data
```

**3.3. Запечатване на стария текст** (`backend/scripts/seal-at-rest.mjs`; същото прави нощната задача в
04:30). Само след 1.5. Пускай, докато изходът не е `sealed=0`; в изхода има само броячи:

```bash
docker exec supremebot_backend node scripts/seal-at-rest.mjs
```

`errors` > 0 → изход 1; провери `ENCRYPTION_KEY` (BACKUP.md §1а). По избор, в спокоен час след
`sealed=0` — освобождава мъртвите редове (не заключва таблиците за четене и запис):

```bash
docker exec supremebot_postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "VACUUM (ANALYZE) ticket_messages;" -c "VACUUM (ANALYZE) applications;" -c "VACUUM (ANALYZE) tickets;"'
```

**3.4. Здраве:**

```bash
docker inspect -f '{{.State.Health.Status}}' supremebot_backend
curl -fsS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8080/
sudo bash /opt/few-few/current/SupremeDiscordBot/deploy/smoke.sh
```

Очаквано: `healthy`, `200`, smoke без `✗`. Таблото показва **v3.18.0**.

**3.5. Репетицията на бекъпа** — от 3.18.0 тя проверява и ключа (отваря 1 запечатан ред от
възстановената база). Пусни я веднъж ръчно след 3.3:

```bash
sudo /usr/local/sbin/supreme-restore-drill
```

## 4. Откат — само напред

След `20261221000000_v65_agency_removal` с `finished_at` **откат на кода към <3.18.0 не се поддържа**:
v65 трие `agencies` и колоните `agencyId`, проверката на схемата в 3.17.1 пада, а
`SKIP_SCHEMA_CHECK=1` води до P2022 на всяка заявка към сървър. Пътят е **hotfix 3.18.x напред**.
`supreme_rollback_hint` проверява това сам и в този случай не предлага нито откат на кода, нито
`SKIP_SCHEMA_CHECK`.

Преди всяко действие — тече ли още миграцията (прозорецът на `deploy.sh` е 120 s и не знае това):

```bash
docker logs supremebot_backend 2>&1 | grep '\[entrypoint\]' | tail
docker exec supremebot_postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT migration_name, finished_at, rolled_back_at FROM _prisma_migrations ORDER BY started_at DESC LIMIT 3;"'
```

Единственият друг път назад е restore на pre-deploy дъмпа (раздел 2, стъпка 2) заедно с 3.17.1 —
**разрушително**, губят се всички записи след деплоя; решава собственикът. Командите са в
`deploy/BACKUP.md` §4 и §6, а редът при провал на v65/v66 (насрочените Stripe абонаменти, hotfix преди
най-ранния `paidThrough`, `prisma migrate resolve` само след потвърден `ROLLBACK`) — в
`docs/AGENCY_REMOVAL_SPEC.md`, раздел „Откат“.

## 5. Обратният прокси на хоста — преместен в 1.7

Изключването на лога на хоста е **условие преди деплоя** — командите са в 1.7 (1.7.1–1.7.3).

## 6. Какво не е пускано при подготовката

Тези бележки са писани без достъп до живия сървър. Проверено: синтаксисът на всички блокове и
кавичките на `psql` заявките (изпълнени през заглушен `docker exec` срещу локален Postgres със схемата
на 3.18.0); поведението на `deploy.sh`, `supreme_rollback_hint` и `restore-drill.sh` — с тестовете в
`tools/vps/supreme-318-deploy.test.mjs`; блокът 1.7.2 — пуснат дословно от същите тестове върху
временна `/etc/nginx` със симлинк, с подменени `nginx` и `systemctl` (успех, второ пускане, паднал
`nginx -t` → връщане, 0 и 2 файла → спира); realip директивите — с `frontend/src/__tests__/nginx-conf.test.js`
(статично; модулът е в образа: `nginx/pkg-oss` `alpine/Makefile` → `--with-http_realip_module`).
**Не е пускано:** нищо на сървъра; истински `nginx -t` (тук няма nginx) — нито за контейнерния
`nginx.conf`, нито за хоста; Caddy командите (1.7.3); `agency-sunset --check` срещу Stripe; v67 срещу
живата база; `key_mismatch` проверката (3.0) срещу жив backend; Redis командите, `seal-at-rest.mjs`,
smoke и деплоят изобщо.
