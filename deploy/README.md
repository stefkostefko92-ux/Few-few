# Автоматизиран деплой (`deploy/autodeploy.sh`)

**Сървърът е при netcup (ЕС/Германия), не при Hetzner** (собственикът, 13.11.2026). IP адресът — от DNS,
никога по памет: `getent hosts rilievi.carbonstealth.eu`.

Деплой на монорепото до жив сървър — едно действие.

## Работен поток (сървърът си взема архива сам — публично репо или токен само за четене)

`deploy/fetch-deploy.sh` сваля **неизменяем архив за точен ref** и го подава на
`autodeploy.sh`. Това НЕ е `git pull` на кутията (няма работно дърво, няма `.git` за
поддържане) и НЕ е CI/CD push — пускаш го ти, когато решиш.

Първият път скриптът го няма на сървъра, затова се взима от самото репо (така — само докато
репото е публично; за частно виж „Частно репо“ по-долу):

```bash
ssh root@СЪРВЪР
curl -fsSL https://codeload.github.com/stefkostefko92-ux/Few-few/tar.gz/main \
  | tar -xz -C /root --strip-components=1 --wildcards '*/deploy/fetch-deploy.sh'
sudo bash /root/deploy/fetch-deploy.sh
```

След първия успешен деплой той живее в текущия release:

```bash
sudo bash /opt/few-few/current/deploy/fetch-deploy.sh                 # main, всички продукти
sudo PROJECTS="piuma" bash /opt/few-few/current/deploy/fetch-deploy.sh
sudo REF=claude/<клон> bash /opt/few-few/current/deploy/fetch-deploy.sh
sudo REF=v1.4.0 bash /opt/few-few/current/deploy/fetch-deploy.sh      # таг
sudo REF=09597af… bash /opt/few-few/current/deploy/fetch-deploy.sh    # точен комит
```

Оттук нататък всичко е автоматично: разопаковане в нов release → билд → миграции →
сийд (само първия път) → health check → презареждане на прокси/TLS.

`fetch-deploy.sh` проверява, че сваленото наистина е това репо, преди да пусне скрипт
от него като root; пази последните два свалени архива (всеки е ~250 MB — без чистене
дискът свършва мълчаливо); и подава `ARCHIVE=` изрично, за да не изпревари ръчно качен
ZIP отпреди месец.

**Пазач на ref-а по продукт.** След успешен деплой `fetch-deploy.sh` записва от кой ref върви
всеки продукт (`/opt/few-few/shared/deploy-refs/<продукт>`, папка 700). Деплой от **друг** ref
за същия продукт спира с код 1 ПРЕДИ свалянето и казва откъде върви — така `REF=main` по
подразбиране не може тихо да върне продукт, пуснат от неслят клон (zabobovdol, 15.11.2026).
Без `PROJECTS` се проверяват всички запомнени продукти. Изходи: слей клона в main и пусни
веднъж с `ALLOW_REF_SWITCH=1`, или подай `REF=<онзи клон>`. Първият деплой (без запис) минава.
Тест: `tools/vps/fetch-deploy-refguard.test.mjs`.

### Частно репо (токен само за четене)

Частно репо през codeload без токен отговаря 404 — точно като липсващ клон. Затова
`fetch-deploy.sh` търси токен в `/etc/few-few/github-token` (друг път: `GITHUB_TOKEN_FILE=`).
Няма ли файл — публичният път, както досега. Има ли — сваля през REST API-то на GitHub
(`api.github.com/repos/<репо>/tarball/<ref>` → 302 към codeload с временна връзка).
Токенът стига до curl само през stdin (не се вижда в `ps`), не тръгва към codeload при
пренасочването и не влиза в средата на `autodeploy.sh`.

**Токенът** — в GitHub: Settings → Developer settings → Personal access tokens →
**Fine-grained tokens** → Generate new token:
- Repository access: **Only select repositories** → `Few-few` (само него);
- Permissions → Repository permissions → **Contents: Read-only** (GitHub сам добавя
  „Metadata: Read-only“) — нищо друго;
- Expiration: със срок (до 366 дни) и напомняне в календара — изтекъл токен дава ясна грешка
  „GitHub отказа токена (HTTP 401)“, не тиха повреда.

**На сървъра** (като root, `sudo -i`) — токенът се поставя, не се пише в командата (не остава в
историята на shell-а):

```bash
install -d -m 700 -o root -g root /etc/few-few
( umask 077; cat > /etc/few-few/github-token )   # постави токена, Enter, после Ctrl+D
chmod 600 /etc/few-few/github-token
```

Скриптът отказва ПРЕДИ мрежата файл, който не е на root, чете се от група/други (`chmod 600`),
е връзка или папка, или не прилича на токен — без да показва съдържанието. Провалите по HTTP
са различни: 401 = изтекъл/отменен токен · 403 = няма „Contents: Read-only“ за репото или лимит ·
404 = няма такъв ref или токенът не вижда репото. Тест: `tools/vps/fetch-deploy-token.test.mjs`.

**Първоначално изтегляне на скрипта** при частно репо (като root, вместо командата с codeload
по-горе):

```bash
printf 'header = "Authorization: Bearer %s"\n' "$(cat /etc/few-few/github-token)" \
  | curl -fsSL --config - https://api.github.com/repos/stefkostefko92-ux/Few-few/tarball/main \
  | tar -xz -C /root --strip-components=1 --wildcards '*/deploy/fetch-deploy.sh'
bash /root/deploy/fetch-deploy.sh
```

**Ред при превръщане на репото в частно** (иначе деплоят спира): (1) тази версия на
`fetch-deploy.sh` в `main` и един деплой от `main` — `/opt/few-few/current/deploy/fetch-deploy.sh`
трябва да е новият; (2) файлът с токена; (3) деплой — редът „Свалям … (частно репо, токен от …)“
доказва, че токенът се ползва (API-то го приема и докато репото е публично); (4) чак тогава
Settings → General → Danger Zone → Change visibility → Private.

Не минават през `fetch-deploy.sh` и спират при частно репо: бутонът за сайта carbonstealth.eu
в панела (`vpsdash/src/deploy.js`, `SITE_SCRIPT`, клон `deploy-live`) и първоначалните команди
с codeload в документацията на продуктите.

## Работен поток (резервен — ръчно качен архив)

Когато сървърът няма изходяща мрежа към GitHub:

1. В GitHub → **Code → Download ZIP** (или `tar.gz` от Releases).
2. На СВОЯТА машина: `sha256sum Few-few.zip > Few-few.zip.sha256` — без този файл до архива
   `autodeploy.sh` спира (проверката е задължителна; изрично без нея: `ALLOW_UNVERIFIED_ARCHIVE=1`).
   `fetch-deploy.sh` го пише сам.
3. Качи двата файла. След втвърдяването от `tools/vps/ansible/site.yml` root по SSH не влиза:
   `scp Few-few.zip Few-few.zip.sha256 deploy@СЪРВЪР:` → на сървъра `sudo mv ~/Few-few.zip* /root/`.
4. ```bash
   cd /root && unzip -o Few-few.zip >/dev/null   # само за да стигнеш до скрипта
   sudo bash /root/few-few-*/deploy/autodeploy.sh
   ```

## Какво прави

- Намира най-новия архив в `/root`, разопакова го в `/opt/few-few/releases/<час>` и
  нормализира GitHub горната папка (`few-few-*`).
- **zabobovdol:** `.env` идва от стабилния дом `/opt/few-few/shared/zabobovdol/.env` (600) →
  `current` → най-новия release, който го има; липсва ли навсякъде, а има дъмп/volume от
  предишна инсталация — **спира** (нов `.env` = нова парола за съществуваща база). После
  `scripts/deploy.sh` (Docker Compose билд + вдигане + миграции, сийд само при първо пускане).
  Сонда на `/api/health` (`SELECT 1` към базата, маркер `"ok":true`); при провал — автоматичен
  откат на **кода** към предишния release (базата не се пипа: миграциите са адитивни). При
  успех — IndexNow (`ZBD_INDEXNOW=0` го спира).
- **medqr:** rsync в `/opt/medqr` (без `data/`, `.env`), `npm ci --omit=dev`,
  `systemctl restart medqr`; при провал — автоматичен rollback към предишния код. Health гейтът
  пита `/healthz` (минава преди HTTPS редиректа) и иска маркера `"app":"medqr"`
  (`MEDQR_HEALTH_URL` / `MEDQR_HEALTH_EXPECT`).
- **mastilko:** rsync в `/opt/mastilko` (без `.env`), `npm ci` + `npm run build`
  (Next.js се билдва на сървъра) + `npm prune --omit=dev`, самоинсталиращ се
  systemd unit (`mastilko/deploy/mastilko.service`, порт `127.0.0.1:3200`),
  `systemctl restart mastilko`; при провал — автоматичен rollback. Еднократно:
  Nginx vhost + TLS → `mastilko/deploy/DEPLOY.md`.
- **SupremeDiscordBot** (Supreme Bot): пренася четирите `.env` файла (`SupremeDiscordBot/.env`,
  `backend/.env`, `bot/.env`, `frontend/.env`) — източникът се **търси**: `current` →
  `/opt/few-few/shared/SupremeDiscordBot/` (стабилно огледало, 700/600, обновява се при всеки
  пробег) → най-новият release, който ги има; липсват ли навсякъде, спира **преди** `pg_dump` с
  инструкция за възстановяване (`SupremeDiscordBot/deploy/RELEASE-3.4.0.md` §6), никога
  „`cp .env.example`". После `SupremeDiscordBot/deploy.sh` (Docker Compose
  билд + вдигане; миграциите се пускат от backend entrypoint-а; регистрира slash командите).
  Health на публичния frontend порт `127.0.0.1:8080`; останалите services са вътрешни.
  **Бекъпи:** `pg_dump` ПРЕДИ миграциите, по тръба направо към `gpg` (AES-256, същата
  парола `SUPREME_BACKUP_PASS_FILE`, по подразбиране `/root/.supreme-backup-pass`) →
  `/var/backups/supreme/pre-deploy-<TS>.dump.gpg` (600); явен дъмп не докосва диска.
  Fail-closed: липсва `gpg` или паролата, `pg_dump`/`gpg` пада или декриптираното не
  започва с `PGDMP` → деплоят спира с причината и командата за поправка (изключение:
  няма работещ `supremebot_postgres` при пръв деплой → снимката се прескача). Задържане:
  след успешна снимка се трият по-старите от 30 дни и остават най-много 5; дневният
  таймер чисти по-старите от 30 дни и без деплой. Старите явни `pre-deploy-*.dump` и
  `pre-restore-*.dump` отпреди криптирането се трият сами над 30 дни; по-новите —
  деплоят предупреждава с броя им и командата
  `rm -f /var/backups/supreme/pre-deploy-*.dump /var/backups/supreme/pre-restore-*.dump`. След успешен health се инсталира
  дневният криптиран бекъп (`supreme-backup.timer`, 03:00 UTC, 30 дни задържане — DPA §5.1).
  Еднократно ръчно: паролата `/root/.supreme-backup-pass` (без нея няма и деплой, щом
  базата върви) + първи тестов restore → `SupremeDiscordBot/deploy/BACKUP.md`.
  От 3.18.0 `deploy.sh` спира **преди** подмяната на контейнерите, ако `ENCRYPTION_KEY` в
  `backend/.env` не е 64 hex знака или `agency-sunset.mjs --check` върне 1 (вдига само
  `postgres` с `--no-recreate --wait`; работещите контейнери не се пипат). След миграция v65
  откат на кода към <3.18.0 не се поддържа — `supreme_rollback_hint` го казва и не предлага
  `SKIP_SCHEMA_CHECK` (`SupremeDiscordBot/deploy/RELEASE-3.18.0.md`).
  **Access лог на обратния прокси на хоста (VP5/LG10).** Политиката обещава, че браузърът,
  препращачът и query низът не се пазят. Двата лога в репото го спазват (контейнерният nginx
  с формат `supreme_noargs`, backend без UA/referrer), но сайт-блокът на хоста за
  `supremebot.carbonstealth.eu` не е в репото и вижда клиентското IP, UA и пълния адрес.
  Проверка **само за четене** на сървъра:
  ```bash
  sudo grep -rlsF 'supremebot.carbonstealth.eu' /etc/nginx /etc/caddy
  sudo grep -rnsE 'supremebot\.carbonstealth\.eu|access_log|^[[:space:]]*log([[:space:]]|\{|$)' /etc/nginx /etc/caddy
  ```
  Тълкуване: nginx `server` блок без собствен `access_log` наследява този от `http` (в Ubuntu —
  `/var/log/nginx/access.log`, формат `combined` с UA и referrer) — това **не** е изключено.
  Caddy без `log` в сайт-блока не пише access лог. Препоръка — като при adblock по-долу:
  `access_log off;` в `server` блока на Supreme (nginx) или без `log` (Caddy); после
  `sudo nginx -t && sudo systemctl reload nginx` (или `caddy validate` + reload). Готовите
  команди (бекъп, `nginx -t`, връщане при провал, reload) са в
  `SupremeDiscordBot/deploy/RELEASE-3.18.0.md` §1.7 — изключването на лога на хоста е
  задължително ПРЕДИ деплоя на 3.18.0; пуска ги собственикът. От 3.18.0
  контейнерният `frontend/nginx.conf` записва истинското IP на клиента (`set_real_ip_from`
  за мрежата на Docker 172.16.0.0/12 и 127.0.0.1, `real_ip_header X-Forwarded-For`,
  `real_ip_recursive on`) — така „IP“ от Политиката е вярно, а UA, referrer и query низът не
  се пазят никъде.
- **eternaltouch** (Eternal Touch): пренася `eternaltouch/.env` (или го генерира с random
  secrets при пръв деплой — `SMTP_PASS` остава `CHANGE_ME` за ръчно попълване веднъж),
  после `eternaltouch/deploy.sh` (Docker Compose билд + вдигане; схемата се пуска от
  `docker-startup.sh`; идемпотентен seed; Nginx + certbot с auto-reload hook). Health на
  `127.0.0.1:4300/healthz`; app + postgres слушат само на localhost зад Nginx.
  Имейлите — само през Brevo: без `SMTP_HOST=smtp-relay.brevo.com` (и без `SMTP_TLS_SERVERNAME`) в
  каноничния `/opt/few-few/shared/eternaltouch/.env` продуктът се **пропуска** (върви предишният му
  код, останалите се разгръщат). Сменя се там — `current/eternaltouch/.env` се презаписва от него.
- **adblock** (Supreme AdBlock): ЧИСТ СТАТИЧЕН сайт — без билд, Node или база. Копира
  обслужваните файлове (`adblock/server/{index.html,privacy.html,robots.txt,sitemap.xml,
  llms.txt,*.png,*.webp}`) в `/var/www/adblock`. `filters.json` се публикува САМО заедно с
  валидния си Ed25519 подпис (подписва се в staging, после `mv` на двойката); без ключ
  (`/etc/caddy/adblock-signing.key`) старата подписана двойка остава и деплоят
  сигнализира — Chrome 137+ иначе отхвърля всички live ъпдейти. Без access логове (Caddy
  без `log`, nginx `access_log off`) — това обещава политиката за поверителност.
  Инсталира/обновява Caddy сайт-блока (`adblock/server/Caddyfile` →
  `/etc/caddy/sites/adblock.caddy` + `import sites/*.caddy` в главния Caddyfile),
  `caddy validate` **преди** reload (нула downtime; при невалиден конфиг — връща стария
  блок и не презарежда). Разширението тегли `filters.json`; `index.html` е витрина, а
  `/privacy` (rewrite към `privacy.html`) е политиката за поверителност от Web Store.
  Health-ът е best-effort HTTPS на публичния адрес — минава едва след като **DNS A/AAAA
  за `adblock.carbonstealth.eu` сочи VPS-а** (ръчна стъпка) и Caddy издаде TLS; провал тук
  е предупреждение, не блокира деплоя. Няма тайни (чисто статично).
  IndexNow ключът (`adblock/server/indexnow_key.txt`) се публикува на два адреса: `/<ключ>.txt`
  (keyLocation на автоматичния пинг) и `/indexnow-key.txt` (подразбирането на `tools/seo/indexnow.mjs`,
  за да мине ръчната команда без `--key-location`). Ключ извън формата на IndexNow не се публикува.
  Само adblock: `sudo bash deploy/adblock-site.sh` — обвивка, която вика същия път с
  `PROJECTS="adblock"` (през `fetch-deploy.sh`, или `autodeploy.sh` при подаден `ARCHIVE=`);
  втора реализация вече няма, защото старата изостана от тази.
- **ospedali** (Ospedali Trasparenti): systemd модел като medqr/vizitka, **но БЕЗ
  `npm ci` и БЕЗ билд** — лек Node сервиз с нула зависимости обслужва предбилднатия
  статичен сайт от `site/` (вече в git). `rsync ospedalitrasparenti/ → /opt/ospedali` (изключва
  `server/.env`, `server/.state/` — тайни + рънтайм състояние оцеляват), самоинсталиращ
  се systemd unit (`ospedalitrasparenti/deploy/systemd/ospedali.service`, порт `127.0.0.1:8788`,
  User=`www-data`), `systemctl restart ospedali`; при провал — автоматичен rollback.
  Health на `127.0.0.1:8788/healthz`. Еднократно: DNS A запис, `.env` с
  `OSPEDALI_ADMIN_PASSWORD`+`OSPEDALI_SESSION_SECRET`, Nginx vhost + certbot →
  `ospedalitrasparenti/deploy/DEPLOY.md`.
- **fivem** (Thraex PVP): Docker Compose модел като zabobovdol. Пренася `FiveM/.env`
  (при пръв деплой го **генерира** с random `POSTGRES_PASSWORD` и random админ парола —
  паролата се показва ВЕДНЪЖ в изхода, в `.env` стои само scrypt хешът ѝ), симлинква
  `FiveM/backups` към `/opt/few-few/shared/fivem/backups`, после `FiveM/scripts/deploy.sh`:
  `pg_dump` бекъп **преди** миграцията (празен бекъп = спиране), `up -d --build`, чакане на
  базата, `prisma migrate deploy`, и първоначално напълване от публичния списък на Cfx.re
  **само при празна таблица**. Health на `127.0.0.1:3010/api/health`; при успех — IndexNow
  ping през `tools/seo/indexnow.mjs` (директорията се мени при всяко откриване).
  Еднократно: DNS A запис, Nginx vhost от `FiveM/deploy/nginx.conf` (**стрипва
  `CF-Connecting-IP`/`X-Forwarded-For` — това е защита, не настройка**) + certbot, и
  `BREVO_API_KEY` в `.env` (имейлите — само през Brevo), иначе уведомленията по чл. 16/17 DSA не тръгват →
  `FiveM/DEPLOY.md`.
- **liftcon** (LiftCon — консултантски услуги за асансьори, `liftcon.it`): статичен сайт (Nginx сервира
  `/var/www/liftcon.it/current`) + приложение в Docker Compose (db + api на `127.0.0.1:4370`, проект `liftcon`):
  формата, `/admin` (2FA) и документите (PWA, офлайн). Стъпките са в `liftcon/deploy/deploy.sh`: генерира
  липсващите тайни в `/opt/few-few/shared/liftcon/.env` (600; при съществуваща база без `POSTGRES_PASSWORD`/`SEAL_KEY`
  спира), бекъп на базата и на файловете (`liftcon/deploy/backup.sh`; и всеки ден — `liftcon-backup.timer`, срок
  30 дни), `migrate deploy`, certbot, Nginx (+ `liftcon-headers-admin.conf`), проби на `/`, `/health`, `/admin/login`
  с откат, първият администратор (пита в терминала), IndexNow. Още не е в `PROJECTS`
  по подразбиране — първото пускане е `PROJECTS="liftcon"`, след DNS. → `liftcon/DEPLOY.md`.
- **linketto** (Linketto — „link in bio“): Docker Compose (db + app на `127.0.0.1:<HTTP_PORT>`, по подразбиране 4350 — 4340 е на rilievi; проект
  `linketto`). Тайните, дъмповете и качените снимки са в `/opt/few-few/shared/linketto/` (`.env` 600 —
  при пръв деплой се генерират САМО `POSTGRES_PASSWORD`/`DATABASE_URL`/`CRON_SECRET`, Revolut е в
  `sandbox`; том `linketto_db` без `.env` = отказ, не нови тайни). `linketto/scripts/deploy.sh`:
  `pg_dump` бекъп **преди** миграцията, билд докато старият app върви, `prisma migrate deploy` с новия
  образ, смяна, сонда `/api/health` с маркер `"app":"linketto"`; при провал — откат на кода към
  `last-good`. Инсталира systemd таймерите от DEPLOY.md §9 (планове всеки час, отчет, срокове) и
  logrotate (7 дни); при успех — IndexNow ping. Еднократно: DNS, vhost от `linketto/deploy/nginx.conf`
  + certbot, ръчните ключове в `.env` → `linketto/DEPLOY.md` §7.
- **panev** (Panev Ascensori): systemd модел като medqr/vizitka. `rsync panev/ → /opt/panev`
  (изключва `data/` — SQLite базата, `node_modules/`, `.env`), `npm ci --omit=dev`,
  сийд **само при липсваща база** (админ + каталог за `/admin`), снимка на базата преди
  рестарт, самоинсталиращ се systemd unit (`panev/deploy/systemd/panev.service`, порт
  `127.0.0.1:4102`, User=`panev`), `systemctl restart panev`; при провал — автоматичен
  rollback на кода **и** на базата. Health на `127.0.0.1:4102/api/health`; при успех — IndexNow
  през `tools/seo/indexnow.mjs`, пуснат от корена на release-а с ключовия файл от архива
  (`panev/<key>.txt` — името му е ключът), публичния му адрес и адресите от `panev/sitemap.xml`
  на същия release; `PANEV_INDEXNOW=0` го спира. Тайните са в
  `/etc/panev/panev.env` (systemd `EnvironmentFile`, права 600) — при пръв деплой се
  генерира с random `JWT_SECRET` (без него приложението спира в продукция), `SMTP_PASS`
  остава `CHANGE_ME`. Дневниците на nginx (`panev_nginx_logs`, при всеки деплой):
  подпапка `/var/log/nginx/panev` + `/etc/logrotate.d/panev` от `panev/deploy/logrotate.conf`
  — 15-те дни от informativa. Еднократно: DNS, nginx vhost (301 `www.` → каноничния non-www) +
  certbot, ufw, бекъп cron, vhost-ът с дневниците в подпапка → `panev/DEPLOY.md` (§4а).
- **piuma** (Instagram контент-двигател): Docker Compose (app + worker + db + redis + вътрешен
  nginx). `.env` идва от `PIUMA_ENV` и **не се генерира** — IG ключовете идват от конзолата на
  Meta; без него piuma се пропуска като „още ненастроен“, не като провал. `pg_dump` бекъп преди
  миграцията (последните 5, до `.env`; провален дъмп спира деплоя), `docker compose build` +
  `up -d` (миграциите — от entrypoint-а, `prisma migrate deploy`). Health + отделна проверка, че
  **работникът** тича; при празна база напомня `npm run owner:create` (собственикът не се създава
  автоматично) → `piuma/DEPLOY.md`.
- **gaming** (АСО — портал с 21 игри): Docker Compose (postgres + redis + api + realtime + worker
  + web + marketing, всичко на `127.0.0.1`). Стъпките са в `Gaming/infra/autodeploy.sh` — същият
  скрипт и за ръчния деплой; стекът живее в `GAMING_DIR` (по подр. `/root/aso`), където остават
  `.env` (права 600) и Docker обемите. Без `.env` там gaming се пропуска като „още ненастроен“;
  първото пускане е изрично — `GAMING_BOOTSTRAP=1 PROJECTS=gaming` (тайните се генерират сами).
  Билд докато старото върви → образите на работещата версия стават `:rollback` → `pg_dump`
  (custom формат, последните 14 в `GAMING_DIR/backups`; провален дъмп спира деплоя) → `up -d`
  (миграциите — при старта на api) → health на api/web/marketing/realtime → при провал откат
  към `:rollback` и код 1. Nginx vhost се слага само първия път (портовете от `.env`), после
  еднократно `certbot --nginx -d gaming.carbonstealth.eu` → `Gaming/LAUNCH.md`.
- **korpora** (мебели в 3D, разкрой, CNC): Docker Compose (db + app на `127.0.0.1:4320`).
  Стъпките са в `korpora/deploy/deploy.sh` — същият скрипт и за ръчния деплой: тайните от
  `/opt/few-few/shared/korpora/.env` (не се генерират; без тях korpora се пропуска като „още
  ненастроен“), `build`, `pg_dump` точно преди смяната (последните 5; провален дъмп спира деплоя),
  `up -d` (миграциите — от entrypoint-а), сонда с маркер `"app":"korpora"`, vhost-ът от репото
  в nginx щом има сертификат, IndexNow само при променен sitemap. Ако новият код не отговори,
  `autodeploy.sh` пуска `deploy.sh` на последния работещ release (`KORPORA_LAST_GOOD`; чистенето
  на releases не го трие) с `KORPORA_SKIP_BACKUP=1` — откатът не изтласква дъмпа отпреди
  миграцията. Изключение: провалена миграция (`P3018`/`P3009` в лога на app) — старият код спира на
  същото, затова откат няма; скриптът сочи последния дъмп и вика човек → `korpora/DEPLOY.md`:
  обикновено `migrate resolve --rolled-back` (PostgreSQL е върнал миграцията цялата), а
  възстановяване от дъмпа — само ако данните трябва да се върнат.
- **rilievi** (схемите за оглед на асансьори): моделът на korpora — Docker Compose (db + app; в
  контейнера 4330, **на живия сървър публикуван на `127.0.0.1:4340`** — проверено 13.11.2026), стъпките са в `rilievi/deploy/deploy.sh`: тайните от
  `/opt/few-few/shared/rilievi/.env` (прави ги веднъж `rilievi/deploy/setup-env.sh`; без тях rilievi
  се пропуска като „още ненастроен“), `pg_dump` преди смяната, сонда с маркер `"app":"rilievi"`,
  дневен бекъп (`rilievi-backup.timer`), vhost-ът от репото щом има сертификат. Откатът е към
  `RILIEVI_LAST_GOOD` с `RILIEVI_SKIP_BACKUP=1`; при провалена миграция — човек → `rilievi/DEPLOY.md`.
  Първият MASTER — веднъж с `rilievi/deploy/create-master.sh`; останалите само с покана.
- **rotta** (TMS за превозвачи + приложение за шофьори, rotta.carbonstealth.eu): моделът на fakturist — Docker
  Compose (db + app + worker на `127.0.0.1:4390`, `HTTP_PORT`), стъпките са в `rotta/deploy/deploy.sh`: тайните от
  `/opt/few-few/shared/rotta/.env` (прави ги веднъж `rotta/deploy/setup-env.sh`; без тях rotta се пропуска като
  „още ненастроен“), `pg_dump` преди миграцията, сонда с маркер `"app":"rotta"`, vhost-ът от репото щом има
  сертификат. Откатът е към `ROTTA_LAST_GOOD` с `ROTTA_SKIP_BACKUP=1`; при провалена миграция — човек. След
  зелен деплой — IndexNow (ключът е `rotta/web/public/indexnow-key.txt`; `ROTTA_INDEXNOW=0` го спира). По
  избор: картата (`rotta/deploy/tiles/setup.sh` → `/srv/rotta-tiles`) и маршрутите (`rotta/deploy/osrm/setup.sh`,
  профил `osrm` в compose). Първият мастър (платформен админ) — веднъж `PLATFORM_ADMIN=true OWNER_EMAIL=… OWNER_NAME=… OWNER_PASSWORD=… node
  dist/cli/create-owner.js` в контейнера app; фирмите след това — от мастър панела с покана.
- **chatchat** (AI поддръжка за табла на асансьори): Docker Compose (db с pgvector + clamav + app на
  `127.0.0.1:<HTTP_PORT>`, по подразбиране 4330 — **на живия сървър 4330/4331 са на панела и Wings на
  Minecraft** (`minecraft/CLAUDE.md`), затова там `HTTP_PORT` в `.env` е задължителен, а за staging — друг
  свободен; `deploy.sh` отказва преди build при порт, зает от чуждо приложение). Моделът на korpora — стъпките са в `chatchat/deploy/deploy.sh` (и за ръчния деплой):
  тайните от `/opt/few-few/shared/chatchat/.env` (не се генерират; без тях chatchat се пропуска като „още
  ненастроен“ — само `ATTACHMENT_URL_KEY`/`MFA_ENC_KEY` се раждат на сървъра, ако липсват), папката за
  прикачените файлове (`shared/chatchat/attachments`, uid 1000, 700), `build`, образите на db/clamav —
  само ако ги няма, `pg_dump` точно преди смяната (последните 5; провален дъмп спира деплоя), еднократно
  преминаване на базата към pgvector с `REINDEX`, `up -d` (миграциите — от entrypoint-а), сонда на
  `/readyz`, дневният шифрован бекъп (база + файлове, age) и ретенцията като systemd таймери, vhost-ът от
  репото щом има сертификат. Ако новият код не отговори — `deploy.sh` на `CHATCHAT_LAST_GOOD` с
  `CHATCHAT_SKIP_BACKUP=1`; без откат при провалена миграция (`P3018`/`P3009`) и към release отпреди
  pgvector, щом базата вече е минала — вика човек → `chatchat/DEPLOY.md`.
- **erp-ascensori** (ERP Ascensori Enterprise — гестионал за асансьорни фирми) — в `PROJECTS` по подразбиране:
  всеки пълен пробег **обновява** инсталираното ERP. **Първата инсталация е изрична**:
  `sudo REF=main PROJECTS="erp-ascensori" bash /opt/few-few/current/deploy/fetch-deploy.sh`. Сървър без следа от
  ERP (без `.env` и без том на базата) пълният пробег пропуска (`skip_project`) — иначе първият деплой, който
  пада по замисъл на `APP_URL`, би спрял `current` за всички. Том без `.env` пада гласно (без нови тайни).
  Docker Compose (app на `127.0.0.1:3050`, postgres без публикуван порт). Тайните — `$SHARED_DIR/erp-ascensori/.env`
  (600; първият пуск ги ражда със `scripts/setup-env.sh` и пада по замисъл, докато не се зададе `APP_URL`;
  всеки следващ пуска същия скрипт само за НОВИ ключове — напр. `CHIAVE_CIFRATURA` — зададените не се пипат).
  Дъмп преди миграциите от работещия `backup` контейнер; сонда `/api/readyz` + гейт на изданието с `HEALTH_TOKEN`
  (`"rilascio":true`: том записваем, RLS активна). Поща — Brevo SMTP (`erp-ascensori/DEPLOY.md`, т. 4в).
- **chatchat-staging** (staging на ChatChat, §17.1) — **само изрично**, не е в `PROJECTS` по подразбиране:
  `sudo REF=main PROJECTS="chatchat-staging" bash /opt/few-few/current/deploy/fetch-deploy.sh`. Стъпките са в
  `chatchat/deploy/staging.sh`: същият `docker-compose.yml` като compose проект `chatchat-staging` (свои
  контейнери, томове, база), тайни в `/opt/few-few/shared/chatchat-staging/.env` (600, собствени — пазачът
  отказва при тайна, порт, адрес или папка на продукцията), работно копие на кода извън `releases/`,
  `127.0.0.1:4331`, vhost `staging-chatchat.carbonstealth.eu` (noindex, парола/allowlist). След сондата —
  оценъчният набор (`evals/`) срещу отделна тестова база `chatchat_eval_test`; червена оценка (изход 5) =
  неуспешен деплой без откат (остава за преглед). Не отговаря (изход 4) → откат към `last-good` на staging
  без нов дъмп и без нова оценка. Пробег **само** със staging не мести `current` → `chatchat/DEPLOY.md`, т. 15.
- **semki** (Semki Bot — Discord бот за семките във FiveM + дашборд): моделът на rilievi — Docker
  Compose (db + app на `127.0.0.1:<HTTP_PORT>`, първият свободен от 4340), стъпките са в `semki/deploy/deploy.sh`: тайните от
  `/opt/few-few/shared/semki/.env` (прави ги веднъж `semki/deploy/setup-env.sh` — Discord токен, client
  secret, ID-тата; без тях semki се пропуска като „още ненастроен“), `pg_dump` преди смяната, сонда с
  маркер `"app":"semki"`, vhost-ът `vps2.carbonstealth.eu` от репото щом има сертификат. Откатът е към
  `SEMKI_LAST_GOOD` с `SEMKI_SKIP_BACKUP=1`; при провалена миграция — човек → `semki/DEPLOY.md`.
- **fakturist** (Фактурист — фактуриране върху EN 16931, `fakturist.carbonstealth.eu`): моделът на
  rilievi — Docker Compose (db + app; по подразбиране `127.0.0.1:4340`, **на живия сървър
  `HTTP_PORT=4342`** — 4340 е на rilievi, 4341 на semki, проверено 13.11.2026), стъпките са в
  `fakturist/deploy/deploy.sh`: тайните от `/opt/few-few/shared/fakturist/.env` (600; прави ги веднъж
  `fakturist/deploy/setup-env.sh` — `POSTGRES_PASSWORD`, `JWT_SECRET`, `LEDGER_SEAL_KEY`,
  `PUBLIC_BASE_URL`, `REGISTRATION_OPEN=true` — правните текстове са публикувани 13.11.2026; без тях
  fakturist се пропуска като „още ненастроен“),
  `pg_dump` преди смяната (последните 5 в `…/fakturist/backups`), `up -d` (миграциите — от
  entrypoint-а), сонда на `/health` (`"ok":true` и маркер `"app":"fakturist"`; проверява се и че портът е
  публикуван от контейнера `app` на проекта), vhost-ът от репото щом има
  сертификат. **`LEDGER_SEAL_KEY` не се сменя никога след първата фактура** (веригата на документите,
  2FA тайните и ключовете на интеграциите зависят от него): първият успешен деплой пази отпечатъка му в
  `…/fakturist/ledger-seal-key.sha256` и друг ключ спира деплоя преди build-а. Откатът е към
  `FAKTURIST_LAST_GOOD` с `FAKTURIST_SKIP_BACKUP=1`; при провалена миграция (`P3009`/`P3018`) — човек.
  Мастър акаунтът — веднъж с `fakturist/deploy/create-owner.sh` (паролата през stdin).
  **IndexNow** — само след зелен деплой (`fakturist_indexnow` в `autodeploy.sh`, 25.11.2026): ключът от
  `fakturist/public/indexnow-key.txt` (приложението го сервира на `/<ключ>.txt`), адресите от живия
  `sitemap.xml`; `FAKTURIST_DOMAIN` сменя сайта, `FAKTURIST_INDEXNOW=0` го спира; провалът не е фатален.
  Google не участва — там sitemap и Search Console.

  **Бекъпи на fakturist** (само PostgreSQL — медия няма; моделът на `rilievi/deploy/backup.sh`):
  - Преди всяка миграция: `…/fakturist/backups/pre-deploy-*.sql.gz` (последните 5).
  - Дневно в 03:40 UTC: `fakturist-backup.timer` → `fakturist/deploy/backup.sh` от last-good →
    `…/fakturist/backups/daily/fakturist-*.sql.gz` (600, папка 700). Пазят се последните 14, но
    **никога по-стари от 90 дни** (договорът за обработване, т. 11). Скриптът отказва
    `FAKTURIST_BACKUP_MAX_DAYS` над 90. Таванът за двата вида копия пази и
    `/etc/cron.daily/fakturist-backups` (слага го `deploy.sh`), също и в дните, в които бекъпът не минава.
  - Проверено възстановяване (`fakturist/deploy/restore-test.sh`): всеки дъмп се възстановява във временен
    PostgreSQL (`--network none`, временна парола, махнат с тома си). Проверява се, че има приложени
    миграции, че броят редове в `"Document"` и `"AuditLog"` съвпада с дъмпа и че веригите са цели:
    поредни `chainIndex` по фирма, всеки `prevHash` сочи предишния. HMAC печатът не се проверява тук,
    защото `LEDGER_SEAL_KEY` не излиза от `.env`; печата проверява мастър панелът. Провалът на
    проверката е провал на бекъпа: ротацията не тръгва и добрите копия остават.
  - Успех → `backups/LAST_OK`. Провал → `backups/LAST_ERROR`, критичен ред в журнала
    (`fakturist-backup-alert.service`) и сигнал до `FAKTURIST_ALERT_URL`, ако е зададен.
  - Копието извън сървъра е по избор. Задава се веднъж в `/opt/few-few/shared/fakturist/backup.env`
    (600, root) с `FAKTURIST_OFFSITE=user@host:fakturist` (папката там се създава веднъж) и
    `FAKTURIST_OFFSITE_SSH="-p 23 -i /root/.ssh/fakturist_backup"` (ключ само за това).
    `FAKTURIST_HEARTBEAT_URL` (Uptime Kuma push) вдига аларма при пропуснат ден. Отиват само дъмповете,
    огледално (`rsync --delete`): изтритото тук по срок изчезва и там. Ако бекъпът дълго не минава,
    сложи и на отсрещната страна правило за триене след 90 дни.
  - **Тайните не ги изнася нито скриптът, нито агент.** `/opt/few-few/shared/fakturist/.env` носи
    `LEDGER_SEAL_KEY`, който не се сменя никога. Собственикът го копира веднъж, на ръка, на място само за
    себе си. При възстановяване `.env` се връща **преди** базата, иначе веригата и 2FA не се проверяват.

  Трите команди за собственика (на сървъра, като root):

  ```bash
  # 1) включване на таймера (deploy.sh го прави сам; тази е за проверка или ако е бил спрян)
  sudo systemctl enable --now fakturist-backup.timer && systemctl list-timers fakturist-backup.timer
  # 2) ръчен бекъп сега (дъмп + проверено възстановяване + копие извън сървъра, ако е зададено)
  sudo systemctl start fakturist-backup.service && journalctl -u fakturist-backup -n 20 --no-pager
  # 3) проверка на възстановяване на конкретен дъмп (живата база не се пипа)
  cd "$(sudo head -n 1 /opt/few-few/shared/fakturist/last-good)" &&
    sudo bash deploy/restore-test.sh "$(sudo sh -c 'ls -1t /opt/few-few/shared/fakturist/backups/daily/fakturist-*.sql.gz | head -n 1')"
  ```

  Възстановяване (дъмпът е с `--clean --if-exists` и заменя таблиците). Това е разрушително, затова
  първо прави нов дъмп:
  `cd "$(sudo head -n 1 /opt/few-few/shared/fakturist/last-good)" && sudo docker compose stop app &&
  sudo zcat /opt/few-few/shared/fakturist/backups/daily/fakturist-<дата>.sql.gz | sudo docker compose exec -T db psql -v ON_ERROR_STOP=1 -q -U fakturist -d fakturist && sudo docker compose start app`.
- **vpsdash** (VPS таблото): systemd модел. `rsync` към `/opt/vps-dashboard` (конфигът
  `/etc/vps-dashboard/config.json` и state `/var/lib/vps-dashboard` са извън release-а и оцеляват;
  `deploy/desktop/desktop.env` се пази), бекъп на кода, рестарт, health на `/api/ping` (401 = жив,
  ping иска сесия), rollback като medqr. Пръв деплой без конфиг: пуска `deploy/install.sh`
  (конфиг + тайни + услуга) → `vpsdash/`.
- **IndexNow след здрав релийз** (Bing, Yandex, Seznam, Naver, Yep; Google не участва) — подава се
  сам за zabobovdol, SupremeDiscordBot, mastilko, ospedali, adblock, korpora и rilievi (двата само
  при променен sitemap, от собствения си `deploy.sh`), fivem, panev, linketto, fakturist и liftcon (от собствения си
  `deploy.sh`, `LIFTCON_INDEXNOW=0` го спира). Само след минала здравна проба — без adblock, който подава след
  качването на файловете, дори когато публичната му проба още не минава. Никъде не е условие за
  успеха: провал на подаването е предупреждение, деплоят остава успешен. `tools/seo/indexnow.mjs`
  излиза с 0 само когато всички адреси от sitemap-а са подадени; непрочетен sitemap е провал, не
  подаване само на началната страница. За останалите продукти
  командата се пуска ръчно — от корена на release-а (`cd /opt/few-few/current`), не от `/root`.
- Health check на всеки сервис; маркира `current` release; пази последните 5 за връщане назад.

## Конфигурация

Промени блока „КОНФИГУРАЦИЯ“ най-горе в `autodeploy.sh` (или подай env променливи):

| Променлива | По подразбиране | Смисъл |
| --- | --- | --- |
| `PROJECTS` | `zabobovdol medqr nexus SupremeDiscordBot vizitka mastilko eternaltouch adblock ospedali vpsdash panev piuma korpora gaming rilievi fakturist fivem linketto semki chatchat` | кои проекти да се разгръщат тук |
| `FIVEM_HEALTH_URL` | `http://127.0.0.1:3010/api/health` | health на fivem |
| `FIVEM_DOMAIN` | `thraex.carbonstealth.eu` | домейн на fivem (за `.env` и IndexNow) |
| `LINKETTO_HEALTH_URL` · `LINKETTO_DOMAIN` · `LINKETTO_STATE_DIR` · `LINKETTO_INDEXNOW` | празно → `http://127.0.0.1:<HTTP_PORT от .env, иначе 4350>/api/health` · `piuma.carbonstealth.eu` · `/opt/few-few/shared/linketto` · `1` | сонда, домейн, тайни/бекъпи/снимки/last-good, IndexNow на linketto |
| `PANEV_DIR` | `/opt/panev` | път на panev (systemd) |
| `PANEV_ENV` | `/etc/panev/panev.env` | тайните на panev (600, `EnvironmentFile`) |
| `PANEV_HEALTH_URL` | `http://127.0.0.1:4102/api/health` | health на panev |
| `PANEV_SITE` · `PANEV_INDEXNOW` | `https://panevascensori.it` · `1` | публичният адрес на panev за IndexNow (хостът от `panev/sitemap.xml` — друг хост търсачките отхвърлят) и подаването след успешен деплой (`0` го спира) |
| `PANEV_NGINX_LOGS` · `PANEV_LOGROTATE` · `PANEV_VHOST` | `/var/log/nginx/panev` · `/etc/logrotate.d/panev` · `/etc/nginx/sites-enabled/panev.conf` | дневниците на nginx за panev: подпапката, ротацията (15 дни по informativa) и vhost-ът, в който се сверяват пътищата |
| `OSPEDALI_DIR` | `/opt/ospedali` | път на ospedali (systemd, без билд) |
| `OSPEDALI_HEALTH_URL` | `http://127.0.0.1:8788/healthz` | health на ospedali |
| `ADBLOCK_WWW` | `/var/www/adblock` | www root на статичния adblock сайт |
| `CADDY_SITES_DIR` / `CADDY_MAIN` | `/etc/caddy/sites` · `/etc/caddy/Caddyfile` | къде се инсталира adblock сайт-блокът + главен Caddyfile |
| `PIUMA_ENV` / `PIUMA_HEALTH_URL` | `/opt/few-few/shared/piuma/.env` · `http://127.0.0.1:4310/health` (портът се чете от `HTTP_PORT` в `.env`) | тайните и health на piuma |
| `KORPORA_LAST_GOOD` | `/opt/few-few/shared/korpora/last-good` | пътят на последния release на korpora, който е отговорил — към него е откатът |
| `KORPORA_SHARED` · `KORPORA_HEALTH_WAIT` · `KORPORA_INDEXNOW` | `/opt/few-few/shared/korpora` · `90` · `1` | тайни/бекъпи/данни (и за `autodeploy.sh`: къде са дъмповете), секунди за сондата, IndexNow |
| `CHATCHAT_SHARED` · `CHATCHAT_LAST_GOOD` | `/opt/few-few/shared/chatchat` · `…/last-good` | тайни/бекъпи/прикачени файлове на ChatChat; последният release, който е отговорил — към него е откатът |
| `CHATCHAT_STAGING_SHARED` · `CHATCHAT_STAGING_LAST_GOOD` | `/opt/few-few/shared/chatchat-staging` · `…/last-good` | тайни/данни/работни копия на staging; последното копие с зелена оценка — към него е откатът |
| `RILIEVI_SHARED` · `RILIEVI_LAST_GOOD` · `RILIEVI_HEALTH_WAIT` | `/opt/few-few/shared/rilievi` · `…/last-good` · `90` | тайни и бекъпи на rilievi, последният работещ release (целта на отката), секунди за сондата |
| `SEMKI_SHARED` · `SEMKI_LAST_GOOD` · `SEMKI_HEALTH_WAIT` | `/opt/few-few/shared/semki` · `…/last-good` · `90` | тайни и бекъпи на semki, последният работещ release (целта на отката), секунди за сондата |
| `FAKTURIST_SHARED` · `FAKTURIST_LAST_GOOD` · `FAKTURIST_HEALTH_WAIT` | `/opt/few-few/shared/fakturist` · `…/last-good` · `90` | тайни, бекъпи и отпечатък на `LEDGER_SEAL_KEY` на fakturist, последният работещ release (целта на отката), секунди за сондата |
| `VPSDASH_DIR` / `VPSDASH_SERVICE` / `VPSDASH_HEALTH_URL` | `/opt/vps-dashboard` · `vps-dashboard` · `http://127.0.0.1:7700/api/ping` | път, systemd услуга и health на VPS таблото |
| `ARCHIVE` | (най-новият в `/root`) | конкретен архив (до него задължително `<архив>.sha256`) |
| `ALLOW_UNVERIFIED_ARCHIVE` | `0` | `1` = деплой без `.sha256` (изрично, на твоя отговорност) |
| `FORCE_SEED` | `0` | принудителен сийд на zabobovdol |
| `ZBD_ENV` | `/opt/few-few/shared/zabobovdol/.env` | стабилният дом на тайните на zabobovdol (600) |
| `ZBD_HEALTH_URL` | `http://127.0.0.1:<HTTP_PORT>/api/health` | сонда на zabobovdol (с базата) |
| `ZBD_INDEXNOW` | `1` | IndexNow след успешен деплой на zabobovdol |
| `MEDQR_DIR` | `/opt/medqr` | път на medqr |
| `*_HEALTH_URL` | localhost | адрес за проверка на здравето |

## Важно

- **Тайните не са в архива.** `zabobovdol/.env`, `/etc/medqr/medqr.env`,
  `/etc/panev/panev.env` (JWT_SECRET + SMTP), `/opt/mastilko/.env` (GEMINI_API_KEY, по желание) и четирите
  `SupremeDiscordBot/*.env` (корен, `backend/`, `bot/`, `frontend/`) живеят на сървъра (права 600).
  Скриптът пренася съществуващите `.env` при всеки деплой.
- **`current` е общ за всички продукти** — мести се при успешен деплой на който и да е от тях.
  Тайни, които се пренасят „от `current`", остават назад в стар release при деплой на друг
  продукт и падат под ножа на `KEEP_RELEASES`. Затова Supreme ги огледава в
  `/opt/few-few/shared/SupremeDiscordBot/` (реален инцидент, 17.09.2026 — гейт
  `tools/vps/autodeploy-env.test.mjs`). Нов продукт с `.env` в release папката трябва да
  следва същия модел, не да пренася само от `current`.
- **TLS сертификатите се самолекуват** (`deploy/cert-watch/`, инсталира се от всеки деплой).
  Реален инцидент 10.10.2026: сертификатът на vizitka-bg.com изтече и сайтът падна, макар
  `certbot.timer` да подновяваше другите сертификати на машината. Причината: `--webroot`
  подновяване зад nginx блок, който пренасочва и `/.well-known/acme-challenge/` към https,
  плюс `certonly` не презарежда nginx. Сега:
  - ежедневният `cert-watch.timer` подновява всеки сертификат с ≤30 дни. При провал
    повтаря с nginx плъгина, който работи и зад пренасочване и запомня метода;
  - презарежда nginx, ако той държи стар сертификат;
  - при ≤7 дни отчита провал (`systemctl --failed`, таблото);
  - deploy hookът `/etc/letsencrypt/renewal-hooks/deploy/reload-nginx.sh` презарежда
    nginx след всяко подновяване.

  Ръчна проверка: `systemctl start cert-watch && journalctl -u cert-watch -n 20`.
- Скриптът е **идемпотентен** и прави бекъп преди презапис на medqr.
- Първоначалната настройка на сървъра (юзъри, `ufw`, systemd unit, Nginx/Caddy, TLS) се
  прави веднъж — виж `zabobovdol/DEPLOY.md` и `medqr/deploy/DEPLOY.md`.
- Поддържа се от агента **„VPS-аджията“** (`.claude/agents/vps-adjiyata.md`).
