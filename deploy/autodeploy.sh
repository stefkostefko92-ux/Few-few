#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
# autodeploy.sh — автоматизиран деплой на монорепото от РЪЧНО качен GitHub архив.
#
# Работен поток (по желание на собственика):
#   1) Сваляш архива от GitHub (Code → Download ZIP) и го качваш РЪЧНО в /root.
#   2) Пускаш този скрипт. Оттук всичко е автоматично — от разархивирането до
#      жив сървър: разопаковане → билд → миграции → (сийд само 1-ви път) →
#      health check → презареждане на прокси/TLS.
#
# Употреба:
#   sudo bash /root/few-few-*/deploy/autodeploy.sh            # деплой на новия архив
#   sudo ARCHIVE=/root/Few-few.zip bash .../autodeploy.sh     # конкретен архив
#   sudo FORCE_SEED=1 bash .../autodeploy.sh                  # принудителен сийд (zbd)
#   sudo PROJECTS="medqr" bash .../autodeploy.sh              # само един проект
#
# Идемпотентен: безопасно е да се пуска многократно. Пази предишните releases за
# връщане назад и прави бекъп преди миграция. НЕ съхранява тайни в репото.
# ─────────────────────────────────────────────────────────────────────────────
set -euo pipefail

# ╔═ КОНФИГУРАЦИЯ ═══════════════════════════════════════════════════════════════
# Кои проекти да се разгръщат на ТОЗИ сървър (махни който не върви тук).
# Изричен списък (`PROJECTS="…"` при пускането) различава ръчния пуск от пълния пробег —
# erp-ascensori го ползва, за да не прави ПЪРВАТА си инсталация в пълния пробег.
PROJECTS_IZRICHNI="${PROJECTS:+1}"
PROJECTS="${PROJECTS:-zabobovdol medqr nexus SupremeDiscordBot vizitka mastilko eternaltouch adblock ospedali vpsdash panev piuma korpora gaming rilievi fakturist fivem linketto semki chatchat erp-ascensori rotta}"

# fivem (Thraex PVP — Docker Compose модел) — web слуша само на
# 127.0.0.1:3010, зад Nginx с TLS. Отделен `cron` контейнер върти пингването,
# откриването на сървъри и стриймъри, и прочистването по срокове. Тайните живеят
# в FiveM/.env на сървъра (mode 600) и се пренасят при всеки деплой.
#
# `PUBLIC_BASE_URL` ТРЯБВА да е `https://…`: под http сесийната бисквитка на
# админ панела пада до слабата форма (без `__Host-`, без `secure`).
FIVEM_HEALTH_URL="${FIVEM_HEALTH_URL:-http://127.0.0.1:3010/api/health}"
FIVEM_DOMAIN="${FIVEM_DOMAIN:-thraex.carbonstealth.eu}"
# Тайните и бекъпите живеят ИЗВЪН releases (моделът на nexus): в release папката
# прекъснат пробег ги губи, а следващият генерира нова парола за база върху вече
# инициализиран том — Postgres я игнорира и деплоят пада чак на миграцията.
FIVEM_STATE_DIR="${FIVEM_STATE_DIR:-/opt/few-few/shared/fivem}"

# linketto (Linketto — „link in bio“; Docker Compose: db + app, моделът на fivem). app слуша
# само на 127.0.0.1:<HTTP_PORT от .env, по подразбиране 4350> зад Nginx с TLS (НЕ 4340 — на живия
# сървър е на rilievi). Стъпките са в linketto/scripts/deploy.sh (същият
# скрипт и за ръчния деплой): бекъп → билд → миграции с НОВИЯ образ → смяна → сонда с маркер.
# Тайните (.env), дъмповете и качените снимки живеят ИЗВЪН releases — в LINKETTO_STATE_DIR.
# Откатът сочи последния release, който е отговорил (LINKETTO_LAST_GOOD; prune_releases го пази).
# Празно = от HTTP_PORT в $LINKETTO_STATE_DIR/.env (по подразбиране 4350) — смята се в deploy_linketto.
LINKETTO_HEALTH_URL="${LINKETTO_HEALTH_URL:-}"
LINKETTO_DOMAIN="${LINKETTO_DOMAIN:-piuma.carbonstealth.eu}"
LINKETTO_STATE_DIR="${LINKETTO_STATE_DIR:-/opt/few-few/shared/linketto}"
LINKETTO_LAST_GOOD="${LINKETTO_LAST_GOOD:-$LINKETTO_STATE_DIR/last-good}"
LINKETTO_INDEXNOW="${LINKETTO_INDEXNOW:-1}"
ARCHIVE_DIR="${ARCHIVE_DIR:-/root}"           # където качваш архива ръчно
RELEASES_DIR="${RELEASES_DIR:-/opt/few-few/releases}"
CURRENT_LINK="${CURRENT_LINK:-/opt/few-few/current}"
KEEP_RELEASES="${KEEP_RELEASES:-5}"
# Стабилен дом на тайните (извън releases/) — виж rescue_release_env.
SHARED_DIR="${SHARED_DIR:-/opt/few-few/shared}"

# medqr (systemd модел)
MEDQR_DIR="${MEDQR_DIR:-/opt/medqr}"
MEDQR_SERVICE="${MEDQR_SERVICE:-medqr}"
MEDQR_HEALTH_URL="${MEDQR_HEALTH_URL:-http://127.0.0.1:3000/healthz}"
# Маркер за идентичност: „/“ зад HTTPS редиректа даваше 308 и гейтът минаваше за всеки процес на порта.
MEDQR_HEALTH_EXPECT="${MEDQR_HEALTH_EXPECT:-\"app\":\"medqr\"}"

# ВНИМАНИЕ за всяко присвояване по-долу, което чете ПО ИЗБОР налична стойност:
# `X="$(cmd 2>/dev/null | head -1)"` при `set -euo pipefail` УБИВА скрипта, ако
# cmd се провали (липсващ файл → sed/grep код 2, pipefail го вдига, set -e
# прекратява) — и то БЕЗ нито един ред изход, защото stderr е заглушен. Затова
# всяко такова присвояване завършва с `|| true`; стойността по подразбиране е на
# следващия ред. Реален инцидент: липсващ /etc/vizitka/vizitka.env спираше ЦЕЛИЯ
# autodeploy още в конфигурацията, преди първия проект (гейтнато от deploy-check).
#
# vizitka (systemd модел, като medqr)
VIZITKA_DIR="${VIZITKA_DIR:-/opt/vizitka}"
VIZITKA_SERVICE="${VIZITKA_SERVICE:-vizitka}"
# Портът се ЧЕТЕ от живия env файл, не се предполага. На споделена машина 3100 може
# да е зает от друг проект (тук: docker-proxy на ERP) и тогава health check-ът
# получаваше 200 от ЧУЖДО приложение → деплоят се обявяваше за успешен дори когато
# vizitka е мъртва, значи клонът за rollback не се изпълняваше никога.
VIZITKA_PORT="${VIZITKA_PORT:-$(sed -n 's/^PORT=//p' /etc/vizitka/vizitka.env 2>/dev/null | head -1 || true)}"
VIZITKA_PORT="${VIZITKA_PORT:-3105}"
# /healthz връща и ИМЕТО на приложението — само код 200 не доказва кой отговаря.
VIZITKA_HEALTH_URL="${VIZITKA_HEALTH_URL:-http://127.0.0.1:${VIZITKA_PORT}/healthz}"
# node-ът, с който тръгва услугата (ExecStart в vizitka.service) — с него се проверява
# нативният модул след npm ci.
VIZITKA_NODE="${VIZITKA_NODE:-$(sed -n 's#^ExecStart=\([^ ]*node\) .*#\1#p' /etc/systemd/system/vizitka.service 2>/dev/null | head -1 || true)}"
VIZITKA_NODE="${VIZITKA_NODE:-/usr/bin/node}"

# panev (Panev Ascensori — systemd модел, като medqr/vizitka). Express сервира
# предварително генерираните статични страници (корен + en/ + bg/) + /api/contact
# + server-side /admin (JWT + SQLite). Слуша САМО на 127.0.0.1:4102 зад nginx,
# който прави 301 от www.panevascensori.it към каноничния non-www домейн.
# Оцеляват деплоя: тайните (/etc/panev/panev.env, 600 — systemd EnvironmentFile)
# и базата (/opt/panev/data/panev.db — единственият записваем път в unit-а).
PANEV_DIR="${PANEV_DIR:-/opt/panev}"
PANEV_SERVICE="${PANEV_SERVICE:-panev}"
PANEV_ENV="${PANEV_ENV:-/etc/panev/panev.env}"
PANEV_HEALTH_URL="${PANEV_HEALTH_URL:-http://127.0.0.1:4102/api/health}"
# IndexNow след здрав релийз (PANEV_INDEXNOW=0 го спира — напр. на тестова машина). Ключът НЕ се
# задава тук: той е името на файла `panev/<key>.txt` в архива.
PANEV_SITE="${PANEV_SITE:-https://panevascensori.it}"
PANEV_INDEXNOW="${PANEV_INDEXNOW:-1}"
# nginx дневниците на panev: подпапката, ротацията (panev/deploy/logrotate.conf — 15 дни по
# informativa) и активният vhost, в който се сверяват пътищата.
PANEV_NGINX_LOGS="${PANEV_NGINX_LOGS:-/var/log/nginx/panev}"
PANEV_LOGROTATE="${PANEV_LOGROTATE:-/etc/logrotate.d/panev}"
PANEV_VHOST="${PANEV_VHOST:-/etc/nginx/sites-enabled/panev.conf}"

# ospedali (Ospedali Trasparenti — systemd модел, като medqr/vizitka, НО без npm
# ci/build: лек Node сервиз с нула зависимости обслужва предбилднатия статичен сайт
# от site/. Деплоят е само копиране на файлове + рестарт. Тайните
# (OSPEDALI_ADMIN_PASSWORD, OSPEDALI_SESSION_SECRET) и рънтайм състоянието
# (server/.state/) живеят на сървъра и се пренасят при всеки деплой.
OSPEDALI_DIR="${OSPEDALI_DIR:-/opt/ospedali}"
OSPEDALI_SERVICE="${OSPEDALI_SERVICE:-ospedali}"
# Собствен системен потребител (не www-data на nginx) — съвпада с User= в ospedali.service.
OSPEDALI_USER="${OSPEDALI_USER:-ospedali}"
OSPEDALI_HEALTH_URL="${OSPEDALI_HEALTH_URL:-http://127.0.0.1:8788/healthz}"

# Nexus Dominion — Docker Compose; expose the server on 127.0.0.1:4000
# behind nginx/Caddy. State (server/data + server/.env) lives outside
# the release dir and is carried over on every redeploy.
NEXUS_DIR="${NEXUS_DIR:-/opt/nexus}"
NEXUS_STATE_DIR="${NEXUS_STATE_DIR:-/opt/nexus/state}"
NEXUS_HEALTH_URL="${NEXUS_HEALTH_URL:-http://127.0.0.1:4000/api/health}"

# zabobovdol (Docker Compose модел) — портът се авто-засича от неговия .env (HTTP_PORT),
# освен ако ZBD_HEALTH_URL не е зададен изрично.
ZBD_HEALTH_URL_SET="${ZBD_HEALTH_URL:+1}"
# /api/health прави SELECT 1 към базата и връща {"ok":true}. Докато сондата гледаше „/“, 200 от
# страница, рендирана без база (или от ДРУГО приложение на порта), минаваше за жив деплой.
ZBD_HEALTH_URL="${ZBD_HEALTH_URL:-http://127.0.0.1:80/api/health}"
ZBD_HEALTH_EXPECT='"ok":true'
# СТАБИЛЕН дом на тайните на zabobovdol, ИЗВЪН releases/ (600). Реалният риск: .env се пренасяше
# само от `current`; ако липсва (current сочи release без zabobovdol), setup-env.sh генерираше НОВ
# POSTGRES_PASSWORD, който не пасва на съществуващата база → продукцията пада след миграцията.
ZBD_ENV="${ZBD_ENV:-/opt/few-few/shared/zabobovdol/.env}"
ZBD_BACKUPS="${ZBD_BACKUPS:-/opt/few-few/shared/zabobovdol/backups}"
ZBD_SITE="${ZBD_SITE:-https://zabobovdol.carbonstealth.eu}"
ZBD_INDEXNOW="${ZBD_INDEXNOW:-1}"
FORCE_SEED="${FORCE_SEED:-0}"

# mastilko (systemd модел, като medqr) — Next.js, билд на сървъра, порт 3200
# зад Nginx. Тайните (.env с GEMINI_API_KEY, по желание) живеят на сървъра.
MASTILKO_DIR="${MASTILKO_DIR:-/opt/mastilko}"
MASTILKO_SERVICE="${MASTILKO_SERVICE:-mastilko}"
MASTILKO_HEALTH_URL="${MASTILKO_HEALTH_URL:-http://127.0.0.1:3200/}"

# supreme (Supreme Bot — Docker Compose модел) — frontend nginx е единственият
# публикуван порт (127.0.0.1:8080), останалите services са вътрешни. backend
# контейнерът пуска `prisma migrate deploy` сам в entrypoint-а. Тайните живеят
# на сървъра в SupremeDiscordBot/.env (корен, postgres), SupremeDiscordBot/backend/.env, SupremeDiscordBot/bot/.env
# и SupremeDiscordBot/frontend/.env (build-time VITE_*); пренасят се при всеки деплой.
SUPREME_HEALTH_URL="${SUPREME_HEALTH_URL:-http://127.0.0.1:8080/}"
# Бекъпи на Supreme Bot: pre-deploy снимка (криптирана с gpg, най-много 30 дни и 5 броя)
# + дневният криптиран бекъп от supreme-backup.timer (DPA §5.1). Общ път, mode 700.
SUPREME_BACKUP_DIR="${SUPREME_BACKUP_DIR:-/var/backups/supreme}"
# Паролата на дневния бекъп (backup-postgres.sh, PASSPHRASE_FILE) — с нея се криптира и
# снимката преди деплой, за да се отваря от същия restore-postgres.sh. Mode 600, само на сървъра.
SUPREME_BACKUP_PASS_FILE="${SUPREME_BACKUP_PASS_FILE:-/root/.supreme-backup-pass}"
# СТАБИЛЕН дом на четирите .env файла на Supreme, ИЗВЪН releases/ (mode 700/600).
# ЗАЩО (реален инцидент, 17.09.2026): тайните живееха само в release папката на
# последния Supreme деплой и се пренасяха САМО от `current`. Но `current` се мести
# при всеки успешен деплой на КОЙТО И ДА Е продукт от същия архив (напр.
# PROJECTS="adblock") → сочи release, в който Supreme никога не е разгръщан и няма
# .env → следващият Supreme деплой пада на „[1/4] Missing: backend/.env …" СЛЕД
# като е направил pg_dump. А release-ът с тайните е под ножа на KEEP_RELEASES (и на
# чистенето от панела) след още няколко деплоя — тоест тайните могат да изчезнат
# от диска без никой да ги е трил нарочно. Оттук: source = shared → current →
# най-новият release, който ги има; след всеки пробег shared се обновява.
SUPREME_ENV_DIR="${SUPREME_ENV_DIR:-/opt/few-few/shared/SupremeDiscordBot}"
SUPREME_ENV_FILES=".env backend/.env bot/.env frontend/.env"

# eternaltouch (Eternal Touch — Docker Compose модел) — app:4300 + postgres:5437
# слушат само на 127.0.0.1, зад Nginx. Тайните живеят в eternaltouch/.env на
# сървъра (пренасят се при всеки деплой). Ако липсва .env при пръв деплой, генерираме
# го с random secrets (SMTP_PASS остава CHANGE_ME — попълва се ръчно веднъж).
ET_HEALTH_URL="${ET_HEALTH_URL:-http://127.0.0.1:4300/healthz}"

# piuma (Piuma — Instagram контент-двигател; Docker Compose модел). Пет услуги:
# postgres · redis · app · worker · вътрешен nginx. Навън стърчи САМО вътрешният
# nginx, и то на 127.0.0.1:${HTTP_PORT:-4310} — TLS-ът се пази от nginx-а на хоста.
# Тайните живеят в piuma/.env на сървъра (mode 600) и се пренасят при всеки деплой;
# БЕЗ .env compose отказва да тръгне (`${VAR:?}`) — това е нарочно, а не пропуск:
# Piuma държи Instagram токени и агентски ключове, тоест да се вдигне с изфабрикувани
# тайни е по-лошо от това да не се вдигне. Портът се чете от .env (HTTP_PORT).
PIUMA_HEALTH_URL_SET="${PIUMA_HEALTH_URL:+1}"
PIUMA_HEALTH_URL="${PIUMA_HEALTH_URL:-http://127.0.0.1:4310/health}"
# Каноничният дом на тайните — СТАБИЛЕН път извън releases/. При пръв деплой `current`
# сочи към release без piuma/, тоест „пренеси от текущия" няма откъде; без този път
# инструкцията „сложи го в current/piuma/.env" сочеше папка, която още не съществува.
PIUMA_ENV="${PIUMA_ENV:-/opt/few-few/shared/piuma/.env}"
# gaming (АСО) — собственият му infra/autodeploy.sh държи стека в GAMING_DIR (.env + Docker
# обемите живеят там и оцеляват между release-ите). Нов сървър: GAMING_BOOTSTRAP=1 веднъж.
GAMING_DIR="${GAMING_DIR:-/root/aso}"

# korpora (Korpora — Docker Compose: db + app на 127.0.0.1:4320 зад nginx на хоста). Стъпките са
# в korpora/deploy/deploy.sh — същият скрипт и за ръчния деплой, затова двата пътя не се разминават:
# тайните от /opt/few-few/shared/korpora/.env, бекъп преди миграция, сонда с маркер, vhost-ът от
# репото, IndexNow при променен sitemap. Тук остава откатът: пътят на последния release, който е
# отговорил, стои на стабилно място извън releases/ (чистенето в т. 4 не трие този release).
KORPORA_SHARED="${KORPORA_SHARED:-/opt/few-few/shared/korpora}"
KORPORA_LAST_GOOD="${KORPORA_LAST_GOOD:-$KORPORA_SHARED/last-good}"

# rilievi (Rilievi Impianti — Docker Compose: db + app на 127.0.0.1:4330 зад nginx на хоста). Моделът
# на korpora: стъпките са в rilievi/deploy/deploy.sh (същият скрипт и за ръчния деплой) — тайните от
# /opt/few-few/shared/rilievi/.env, бекъп преди миграция, сонда с маркер "app":"rilievi", vhost-ът от
# репото. Тук остават откатът и паметта за последния release, който е отговорил.
RILIEVI_SHARED="${RILIEVI_SHARED:-/opt/few-few/shared/rilievi}"
RILIEVI_LAST_GOOD="${RILIEVI_LAST_GOOD:-$RILIEVI_SHARED/last-good}"

# rotta (Rotta — TMS за превозвачи + приложение за шофьори; Docker Compose: db + app + worker на
# 127.0.0.1:4390 зад nginx на хоста, rotta.carbonstealth.eu). Моделът на fakturist: стъпките са в
# rotta/deploy/deploy.sh — тайните от /opt/few-few/shared/rotta/.env, бекъп преди миграция, сонда с маркер
# "app":"rotta", vhost-ът от репото. Тук остават откатът, паметта за последния работещ release и IndexNow.
ROTTA_SHARED="${ROTTA_SHARED:-/opt/few-few/shared/rotta}"
ROTTA_LAST_GOOD="${ROTTA_LAST_GOOD:-$ROTTA_SHARED/last-good}"

# semki (Semki Bot — Discord бот за семките във FiveM + дашборд; Docker Compose: db + app на
# 127.0.0.1:4340 зад nginx на хоста, vps2.carbonstealth.eu). Моделът на rilievi: стъпките са в
# semki/deploy/deploy.sh — тайните от /opt/few-few/shared/semki/.env, бекъп преди миграция, сонда с
# маркер "app":"semki", vhost-ът от репото. Тук остават откатът и паметта за последния работещ release.
SEMKI_SHARED="${SEMKI_SHARED:-/opt/few-few/shared/semki}"
SEMKI_LAST_GOOD="${SEMKI_LAST_GOOD:-$SEMKI_SHARED/last-good}"
# fakturist (Фактурист — Docker Compose: db + app на 127.0.0.1:4340 зад nginx на хоста). Моделът на
# rilievi: стъпките са в fakturist/deploy/deploy.sh (същият скрипт и за ръчния деплой) — тайните от
# /opt/few-few/shared/fakturist/.env, бекъп преди миграция, сонда на /health с проверка, че портът е
# на контейнера app на проекта (маркер в отговора няма), пазач на LEDGER_SEAL_KEY, vhost-ът от репото.
# Тук остават откатът и паметта за последния release, който е отговорил.
FAKTURIST_SHARED="${FAKTURIST_SHARED:-/opt/few-few/shared/fakturist}"
FAKTURIST_LAST_GOOD="${FAKTURIST_LAST_GOOD:-$FAKTURIST_SHARED/last-good}"

# erp-ascensori (ERP Ascensori Enterprise — Docker Compose) — app на 127.0.0.1:3050 + postgres във вътрешната
# мрежа на стека (базата БЕЗ публикуван порт), зад Nginx с TLS. Тайните — $SHARED_DIR/erp-ascensori/.env (600).
# В PROJECTS по подразбиране, но ПЪРВАТА инсталация е само изрична: първият деплой пада по замисъл
# (APP_URL е още примерният), а провал в пълния пробег спира `current` за всички. Затова в пълния
# пробег сървър без следа от ERP (без .env и без том на базата) се ПРОПУСКА с предупреждение.
# Първа инсталация:
#   sudo REF=main PROJECTS="erp-ascensori" bash /opt/few-few/current/deploy/fetch-deploy.sh
# Празно → http://127.0.0.1:<APP_PORT от .env, иначе 3050>/api/readyz (в deploy_erp_ascensori).
ERP_HEALTH_URL="${ERP_HEALTH_URL:-}"

# chatchat (ChatChat — Docker Compose: db (pgvector) + clamav + app на 127.0.0.1:4330 зад nginx на хоста).
# Моделът на korpora: стъпките са в chatchat/deploy/deploy.sh (и за ръчния деплой) — тайните от
# /opt/few-few/shared/chatchat/.env, бекъп преди миграция, сонда на /readyz, vhost-ът от репото, дневният
# шифрован бекъп и ретенцията (таймери). Тук: откатът към последния release, който е отговорил.
CHATCHAT_SHARED="${CHATCHAT_SHARED:-/opt/few-few/shared/chatchat}"
CHATCHAT_LAST_GOOD="${CHATCHAT_LAST_GOOD:-$CHATCHAT_SHARED/last-good}"

# chatchat-staging (STAGING на ChatChat — същият compose файл, проект chatchat-staging, 127.0.0.1:4331,
# staging-chatchat.carbonstealth.eu само с парола/allowlist). НЕ е в PROJECTS по подразбиране — само изрично:
#   sudo REF=main PROJECTS="chatchat-staging" bash /opt/few-few/current/deploy/fetch-deploy.sh
# Стъпките (копие на release-а, .env, пазачите, deploy.sh, оценъчният набор) са в chatchat/deploy/staging.sh.
# Работните копия и last-good са в CHATCHAT_STAGING_SHARED/releases — извън releases/ (чистенето тук не ги
# пипа). Пробег САМО със staging проекти не мести `current` (той казва какво върви в продукцията).
CHATCHAT_STAGING_SHARED="${CHATCHAT_STAGING_SHARED:-/opt/few-few/shared/chatchat-staging}"
CHATCHAT_STAGING_LAST_GOOD="${CHATCHAT_STAGING_LAST_GOOD:-$CHATCHAT_STAGING_SHARED/last-good}"

# vps-dashboard (Carbon Stealth VPS Dashboard — systemd, Node ≥20, нула runtime
# зависимости). Панелът управлява СЪРВЪРА → върви като root (виж service unit-а),
# слуша само на 127.0.0.1:7700 зад Nginx+TLS. Конфигът с тайните/паролата живее в
# /etc/vps-dashboard/config.json (mode 600) — създава се веднъж от install.sh и се
# пази между деплоите. Деплоят е rsync на кода + рестарт (билд не е нужен).
VPSDASH_DIR="${VPSDASH_DIR:-/opt/vps-dashboard}"
VPSDASH_SERVICE="${VPSDASH_SERVICE:-vps-dashboard}"
VPSDASH_HEALTH_URL="${VPSDASH_HEALTH_URL:-http://127.0.0.1:7700/api/ping}"

# adblock (Supreme AdBlock — ЧИСТ СТАТИЧЕН сайт, без билд/Node/база). Разширението
# тегли filters.json от адреса; index/privacy са малка витрина + политика за
# поверителност. Обслужва се от Caddy (авто-TLS). Файловете идват от репото
# (adblock/server/), няма тайни. TLS зависи от DNS запис към VPS-а (ръчна стъпка).
ADBLOCK_WWW="${ADBLOCK_WWW:-/var/www/adblock}"
ADBLOCK_DOMAIN="${ADBLOCK_DOMAIN:-adblock.carbonstealth.eu}"
CADDY_SITES_DIR="${CADDY_SITES_DIR:-/etc/caddy/sites}"
CADDY_MAIN="${CADDY_MAIN:-/etc/caddy/Caddyfile}"
CADDY_SERVICE="${CADDY_SERVICE:-caddy}"
ADBLOCK_HEALTH_URL="${ADBLOCK_HEALTH_URL:-https://adblock.carbonstealth.eu/filters.json}"
ADBLOCK_SIGNING_KEY="${ADBLOCK_SIGNING_KEY:-/etc/caddy/adblock-signing.key}"
# ╚══════════════════════════════════════════════════════════════════════════════

log()  { printf '\033[1;36m▸ %s\033[0m\n' "$*"; }
ok()   { printf '\033[32m✔ %s\033[0m\n' "$*"; }
warn() { printf '\033[33m⚠ %s\033[0m\n' "$*"; }
die()  { printf '\033[31m✘ %s\033[0m\n' "$*" >&2; exit 1; }

[ "$(id -u)" = "0" ] || die "Пусни като root (sudo)."
command -v runuser >/dev/null || die "Липсва runuser (util-linux) — без него не мога да пусна командите като потребителя на продукта."

# Команда като системния потребител на продукта: `as_user <потребител> <команда> [арг…]`.
# НЕ `sudo -u`: таблото (vps-dashboard.service) пуска този скрипт с NoNewPrivileges=true, а
# sudo на Debian 13 (1.9.16) отказва под този флаг дори когато вече е root („sudo: The "no new
# privileges" flag is set…“). Деплоят от таблото падаше на `npm ci` и правеше откат (30.11.2026,
# panev), а по SSH минаваше. runuser не е setuid — root само сваля правата си, флагът не пречи.
# Средата се чисти като при sudo (env_reset + secure_path): иначе NODE_ENV=production от unit-а
# на таблото стига до `npm ci` на mastilko и той тихо пропуска devDependencies → билдът пада.
as_user() {
  local u="$1" home
  shift
  home="$(getent passwd "$u" | cut -d: -f6)" || home=""
  [ -n "$home" ] || { warn "Няма системен потребител $u."; return 1; }
  runuser -u "$u" -- env -i \
    PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin" \
    HOME="$home" USER="$u" LOGNAME="$u" SHELL=/bin/sh LANG="${LANG:-C.UTF-8}" \
    ${TERM:+"TERM=$TERM"} "$@"
}
TS="$(date +%Y%m%d-%H%M%S)"

# ── 1) Намери архива (или ползвай вече разопакован release) ───────────────────
# RELEASE_DIR=<път> прескача архива и разгръща от съществуващ release. Това е
# ВРЪЩАНЕ НАЗАД (rollback): кодът на стария release вече е на диска, няма какво
# да се разопакова. Панелът (vps-dashboard) ползва точно това.
#   sudo RELEASE_DIR=/opt/few-few/releases/20260101-120000 bash .../autodeploy.sh
if [ -n "${RELEASE_DIR:-}" ]; then
  [ -d "$RELEASE_DIR" ] || die "Няма такъв release: $RELEASE_DIR"
  # Приеми както корена на release-а, така и вложената папка от GitHub ZIP.
  SRC="$RELEASE_DIR"
  if [ ! -f "$SRC/CLAUDE.md" ]; then
    shopt -s nullglob dotglob
    rel_entries=( "$RELEASE_DIR"/* )
    shopt -u nullglob dotglob
    if [ "${#rel_entries[@]}" = "1" ] && [ -d "${rel_entries[0]}" ]; then SRC="${rel_entries[0]}"; fi
  fi
  log "Разгръщам от съществуващ release (без архив): $SRC"
fi

find_archive() {
  if [ -n "${ARCHIVE:-}" ]; then echo "$ARCHIVE"; return; fi
  # най-новият .zip/.tar.gz в ARCHIVE_DIR
  local a
  a="$(ls -t "$ARCHIVE_DIR"/*.zip "$ARCHIVE_DIR"/*.tar.gz 2>/dev/null | head -1 || true)"
  [ -n "$a" ] || die "Няма архив в $ARCHIVE_DIR (качи .zip или .tar.gz)."
  echo "$a"
}
if [ -z "${RELEASE_DIR:-}" ]; then
  ARCHIVE_PATH="$(find_archive)"
  log "Архив: $ARCHIVE_PATH"

  # ── 1б) Проверка на целостта (ЗАДЪЛЖИТЕЛНА — fail-closed) ───────────────────
  # До архива трябва да има <архив>.sha256 (fetch-deploy.sh го пише сам; при ръчно
  # качване: `sha256sum архив > архив.sha256` на СВОЯТА машина и качи двата файла).
  # Липсващ, невалиден или несъвпадащ хеш = спиране ПРЕДИ разопаковане. Хешът се чете
  # от файла и се сравнява с архива — не `sha256sum -c`, който проверява името,
  # записано във файла (друго име там = проверка на друг файл).
  # Единственият изход без хеш е изричен: ALLOW_UNVERIFIED_ARCHIVE=1 (на твоя отговорност).
  sum_file="${ARCHIVE_PATH}.sha256"
  if [ -f "$sum_file" ]; then
    log "Проверявам sha256…"
    expected="$(awk 'NR==1 { print tolower($1) }' "$sum_file")"
    [[ "$expected" =~ ^[0-9a-f]{64}$ ]] \
      || die "${sum_file##*/} не съдържа валиден sha256 (64 шестнадесетични знака) — спирам."
    actual="$(sha256sum "$ARCHIVE_PATH" | awk '{ print $1 }')"
    [ "$actual" = "$expected" ] \
      || die "sha256 НЕ съвпада — спирам (повреден или подменен архив). Очакван ${expected:0:12}…, получен ${actual:0:12}…"
    ok "sha256 е валиден."
  elif [ "${ALLOW_UNVERIFIED_ARCHIVE:-0}" = "1" ]; then
    warn "Няма ${sum_file##*/} — продължавам БЕЗ проверка на целостта, защото ALLOW_UNVERIFIED_ARCHIVE=1."
  else
    die "Няма ${sum_file##*/} — спирам (целостта на архива е непроверима). Направи го на своята машина: sha256sum ${ARCHIVE_PATH##*/} > ${ARCHIVE_PATH##*/}.sha256 и го качи до архива. Изрично без проверка: ALLOW_UNVERIFIED_ARCHIVE=1."
  fi

  # ── 2) Разопаковай в нов release и нормализирай корена ─────────────────────
  REL="$RELEASES_DIR/$TS"
  mkdir -p "$REL"
  case "$ARCHIVE_PATH" in
    *.zip)    command -v unzip >/dev/null || { apt-get update -y && apt-get install -y unzip; }
              unzip -q "$ARCHIVE_PATH" -d "$REL" ;;
    *.tar.gz) tar -xzf "$ARCHIVE_PATH" -C "$REL" ;;
    *)        die "Непознат формат на архива." ;;
  esac
  # GitHub ZIP слага едно горно ниво (напр. few-few-main/). Влез в него.
  shopt -s nullglob dotglob
  entries=( "$REL"/* )
  if [ "${#entries[@]}" = "1" ] && [ -d "${entries[0]}" ] && [ ! -f "$REL/CLAUDE.md" ]; then
    SRC="${entries[0]}"
  else
    SRC="$REL"
  fi
  shopt -u nullglob dotglob
fi
[ -d "$SRC/zabobovdol" ] || [ -d "$SRC/medqr" ] || [ -d "$SRC/SupremeDiscordBot" ] || [ -d "$SRC/vizitka" ] || [ -d "$SRC/ospedalitrasparenti" ] || [ -d "$SRC/ospedali" ] || die "Източникът не прилича на това репо ($SRC)."
ok "Източник за деплой: $SRC"
# Кой комит е това: при връщане назад архива вече го няма, а таблото иначе би показвало новата версия.
if [ -z "${RELEASE_DIR:-}" ] && [ ! -e "$SRC/.commit" ]; then
  case "$ARCHIVE_PATH" in
    *.tar.gz) { gzip -dc -- "$ARCHIVE_PATH" 2>/dev/null | head -c 1024 | tr -d '\0' | grep -aoE 'comment=[0-9a-f]{40}' | head -n 1 | cut -d= -f2 > "$SRC/.commit"; } || true ;;
    *.zip) { unzip -z "$ARCHIVE_PATH" 2>/dev/null | grep -oE '^[0-9a-f]{40}$' | head -n 1 > "$SRC/.commit"; } || true ;;
  esac
fi

deploy_failed=0
# Продукти, пропуснати нарочно (условие за обновяване не е изпълнено — работи предишният код). Не
# провалят пробега: иначе `current` и чистенето спират за ВСИЧКИ продукти (преглед на PR #492).
SKIPPED=()
skip_project() {
  local p=$1; shift
  SKIPPED+=("$p — $*")
  # fetch-deploy.sh не записва пропуснатия в пазача на ref-а — той върви на предишния си код.
  if [ -n "${SKIPPED_FILE:-}" ]; then printf '%s\n' "$p" >> "$SKIPPED_FILE" || true; fi
  warn "$p НЕ е обновен: $*"
}

# Пренася .env (тайните) на Compose продукт в новия release и го пази на стабилен
# път. Преди се четеше САМО от `current` — а деплой само на друг продукт (напр.
# PROJECTS="vizitka") мести `current` към release БЕЗ този .env; следващият деплой
# не го намираше и eternaltouch си генерираше НОВИ пароли за базата (стар Postgres
# том + нова парола = паднал сайт), а zabobovdol искаше интерактивен setup.
# Ред: споделеният път → `current` → най-новият стар release, който го има.
carry_env() {
  local proj="$1" d="$2" shared="$SHARED_DIR/$1/.env" src="" r
  if [ ! -f "$d/.env" ]; then
    if [ -f "$shared" ]; then
      src="$shared"
    elif [ -f "$CURRENT_LINK/$proj/.env" ]; then
      src="$CURRENT_LINK/$proj/.env"
    else
      for r in $(ls -1dt "$RELEASES_DIR"/*/ 2>/dev/null || true); do
        [ "${r%/}" = "${SRC%/}" ] && continue
        if [ -f "$r$proj/.env" ]; then src="$r$proj/.env"; break; fi
      done
    fi
    if [ -n "$src" ]; then cp -a "$src" "$d/.env"; ok "Пренесох $proj/.env от $src"; fi
  fi
  # Първият намерен .env става каноничен — оттук нататък не зависи от `current`.
  if [ -f "$d/.env" ] && [ ! -f "$shared" ]; then
    install -D -m 600 "$d/.env" "$shared" && ok "Запазих $proj/.env в $shared"
  fi
}

# ── 3a) zabobovdol — Docker Compose ───────────────────────────────────────────
# Откъде да дойде .env: стабилният дом → current → най-новият release, който го има. Печата пътя.
zbd_env_source() {
  local cand
  for cand in "$ZBD_ENV" "$CURRENT_LINK/zabobovdol/.env"; do
    if [ -f "$cand" ]; then printf '%s\n' "$cand"; return 0; fi
  done
  cand="$(find "$RELEASES_DIR" -maxdepth 4 -path '*/zabobovdol/.env' 2>/dev/null | sort -r | head -1 || true)"
  [ -n "$cand" ] || return 1
  printf '%s\n' "$cand"
}

# Има ли следи от съществуваща инсталация (дъмп или Docker volume)? Тогава нов .env е ОПАСЕН.
zbd_has_data() {
  # Всеки шаблон поотделно: `ls a b c` пада, ако дори един няма съвпадение — тогава наличен .dump
  # не се виждаше и скриптът генерираше нови тайни (хванато от autodeploy-zbd.test.mjs).
  # Всеки непразен видим файл е следа: backup-db.sh пише *.sql.gz.age / *.sql.gz.gpg, а тесен глоб
  # (.dump/.sql/.sql.gz) ги пропускаше → нови тайни при миграция (Разбивача, 2026-09-24).
  # Търси се рекурсивно и през симлинкове (поддиректории, скрити файлове); само *.partial
  # (незавършен запис от backup-db.sh) не се брои (Разбивача, мисия 4).
  if [ -d "$ZBD_BACKUPS" ] && [ -n "$(find -L "$ZBD_BACKUPS" -type f -size +0 ! -name '*.partial' -print -quit 2>/dev/null)" ]; then
    return 0
  fi
  # Неуспешна проверка = „има данни“: спрян Docker демон не бива да води до нови тайни.
  if command -v docker >/dev/null 2>&1; then
    local vols
    vols="$(docker volume ls -q 2>/dev/null)" || return 0
    printf '%s\n' "$vols" | grep -q 'zabobovdol' && return 0
  fi
  return 1
}

# Огледай .env в стабилния дом (600). Идемпотентно; никога не печата съдържание.
zbd_persist_env() {
  local from="$1"
  [ -f "$from" ] || return 0
  install -d -m 700 "$(dirname "$ZBD_ENV")"
  cmp -s "$from" "$ZBD_ENV" 2>/dev/null || cp -a "$from" "$ZBD_ENV"
  chmod 600 "$ZBD_ENV"
}

# URL-ът на сондата: изричният ZBD_HEALTH_URL побеждава; иначе портът от .env (HTTP_PORT).
zbd_health_url() {
  local envf="$1" p
  if [ -z "${ZBD_HEALTH_URL_SET:-}" ] && [ -f "$envf" ]; then
    p="$(grep -E '^HTTP_PORT=' "$envf" 2>/dev/null | head -1 | cut -d= -f2 | tr -dc '0-9' || true)"
    [ -n "$p" ] && { printf 'http://127.0.0.1:%s/api/health\n' "$p"; return 0; }
  fi
  printf '%s\n' "$ZBD_HEALTH_URL"
}

# Папката, от която РЕАЛНО върви zabobovdol (етикетът на compose върху app), ако още я има.
# `current` не е надежден: деплой само на друг продукт мести current към release без zabobovdol.
zbd_running_dir() {
  command -v docker >/dev/null 2>&1 || return 1
  local wd
  wd="$(timeout 20 docker ps -a --filter label=com.docker.compose.project=zabobovdol --filter label=com.docker.compose.service=app \
    --format '{{.Label "com.docker.compose.project.working_dir"}}' 2>/dev/null | head -1)" || return 1
  [ -n "$wd" ] && [ -f "$wd/docker-compose.yml" ] || return 1
  printf '%s\n' "$wd"
}

# Откат САМО на кода: вдига предишния release на zabobovdol със същото compose име. Базата не се
# пипа — миграциите са адитивни по правило (prisma-migrate skill), значи старият код работи с нея.
zbd_rollback() {
  local prev="$1"
  [ -n "$prev" ] && [ -d "$prev" ] || { warn "zabobovdol: няма предишен release за откат — оставям както е."; return 1; }
  # Release, в който zabobovdol не е разгръщан (current след деплой само на друг продукт), няма .env:
  # compose спира още на интерполацията и откатът не вдига нищо (живо, 23.10.2026). Тайните — от дома.
  if [ ! -f "$prev/.env" ]; then
    [ -f "$ZBD_ENV" ] || { warn "zabobovdol: предишният код няма .env, а $ZBD_ENV липсва — откатът не може да тръгне."; return 1; }
    cp -a "$ZBD_ENV" "$prev/.env"; chmod 600 "$prev/.env"
  fi
  [ -e "$prev/backups" ] || ln -sfnT "$ZBD_BACKUPS" "$prev/backups"
  warn "zabobovdol: връщам предишния код ($prev)…"
  ( cd "$prev" && if docker compose version >/dev/null 2>&1; then docker compose up -d --build; else docker-compose up -d --build; fi ) \
    || { warn "zabobovdol: откатът не вдигна предишния код — нужен е човек."; return 1; }
  return 0
}

zbd_ping_indexnow() {
  [ "$ZBD_INDEXNOW" = "1" ] || return 0
  ( cd "$SRC" && node tools/seo/indexnow.mjs "$ZBD_SITE" --key-location "$ZBD_SITE/indexnow-key.txt" ) \
    || warn "zabobovdol: IndexNow подаването пропадна — не е фатално (ключът се сервира от /indexnow-key.txt)."
}

deploy_zabobovdol() {
  local d="$SRC/zabobovdol"
  [ -d "$d" ] || { warn "Няма zabobovdol/ в архива — пропускам."; return; }
  log "Разгръщам zabobovdol (Docker Compose)…"
  # Предишният работещ код (за откат): където реално върви app; current е само резерва.
  local prev=""
  prev="$(zbd_running_dir || true)"
  [ -z "$prev" ] && [ -d "$CURRENT_LINK/zabobovdol" ] && prev="$(readlink -f "$CURRENT_LINK/zabobovdol" || true)"
  [ "$prev" = "$(readlink -f "$d")" ] && prev=""
  # Тайните живеят на сървъра, не в архива: стабилен дом → current → най-нов release.
  if [ ! -f "$d/.env" ]; then
    local src_env; src_env="$(zbd_env_source || true)"
    if [ -n "$src_env" ]; then
      cp -a "$src_env" "$d/.env"; chmod 600 "$d/.env"; ok "Пренесох zabobovdol/.env"
    elif zbd_has_data; then
      # Fail closed: нов .env = нова парола за СЪЩЕСТВУВАЩА база → продукцията пада.
      warn "zabobovdol: .env липсва навсякъде, а има данни от предишна инсталация — НЕ генерирам нови тайни. Възстанови $ZBD_ENV (600) и пусни пак."
      deploy_failed=1; return
    fi
  fi
  # Бекъпите живеят на СТАБИЛЕН път извън releases — иначе умират с прочистването
  # на старите releases (KEEP_RELEASES) и историята се губи при всеки деплой.
  mkdir -p "$ZBD_BACKUPS"
  rm -rf "$d/backups"
  ln -sfnT "$ZBD_BACKUPS" "$d/backups"
  ok "zabobovdol/backups -> $ZBD_BACKUPS"
  # `|| { … return; }` НЕ е украса: скриптът върви под `set -euo pipefail`, значи
  # ненулев изход от subshell-а убива ЦЕЛИЯ autodeploy насред пробега — всички
  # следващи проекти в $PROJECTS остават неразгърнати, symlink-ът и резюмето се
  # прескачат, а базата вече е мигрирана и контейнерите вдигнати. Провалът на
  # един продукт трябва да е провал на ЕДИН продукт. (VPS-аджията, одит 07.08.2026)
  ( cd "$d"
    if [ -f .env ]; then
      local args=(); [ "$FORCE_SEED" = "1" ] && args+=(--seed)
      bash scripts/deploy.sh "${args[@]}"        # строи, вдига и сийдва (1-ви път)
    else
      warn "Няма zabobovdol/.env и няма следи от данни — първа инсталация: пускам setup-env.sh."
      bash scripts/setup-env.sh && bash scripts/deploy.sh
    fi
  ) || { warn "zabobovdol: deploy.sh се провали — продължавам с останалите проекти."; zbd_rollback "$prev" || true; deploy_failed=1; return; }
  zbd_persist_env "$d/.env"
  local url; url="$(zbd_health_url "$d/.env")"
  if health "$url" "zabobovdol" "$ZBD_HEALTH_EXPECT"; then
    zbd_ping_indexnow
  else
    zbd_rollback "$prev" && health "$(zbd_health_url "$prev/.env")" "zabobovdol (предишен код)" "$ZBD_HEALTH_EXPECT" || true
    deploy_failed=1
  fi
}

# ── 3b) medqr — systemd ───────────────────────────────────────────────────────
deploy_medqr() {
  local d="$SRC/medqr"
  [ -d "$d" ] || { warn "Няма medqr/ в архива — пропускам."; return; }
  log "Разгръщам medqr (systemd)…"
  id medqr >/dev/null 2>&1 || die "Липсва системен юзър medqr (виж medqr/deploy/DEPLOY.md)."
  # Бекъп на текущия код (data/ остава непокътната — извън rsync).
  [ -d "$MEDQR_DIR" ] && cp -a "$MEDQR_DIR" "${MEDQR_DIR}.bak-$TS"
  command -v rsync >/dev/null || { apt-get update -y && apt-get install -y rsync; }
  mkdir -p "$MEDQR_DIR"
  rsync -a --delete \
    --exclude data/ --exclude node_modules/ --exclude .env \
    "$d"/ "$MEDQR_DIR"/
  chown -R medqr:medqr "$MEDQR_DIR"
  ( cd "$MEDQR_DIR" && as_user medqr npm ci --omit=dev ) \
    || { warn "medqr: npm ci се провали след rsync — кодът вече е сменен, връщам предишния."; medqr_rollback; deploy_failed=1; return; }
  # Консистентен snapshot на базата ПРЕДИ рестарт — миграциите се пускат при старт
  # (db.js), затова пазим възстановима точка. Не разчитаме на cp заради WAL.
  local db="$MEDQR_DIR/data/medqr.sqlite"
  local dbbak="${db}.pre-$TS"
  if [ -f "$db" ]; then
    as_user medqr sqlite3 "$db" ".backup '$dbbak'" || cp -a "$db" "$dbbak"
    log "Снимка на базата преди миграция: $dbbak"
  fi
  # Провал на рестарта решава health check-ът долу (той води до отката) — иначе
  # set -e прекратява целия пробег ПРЕДИ отката. (одит 25.09.2026)
  systemctl restart "$MEDQR_SERVICE" || warn "medqr: restart върна грешка — решава health check-ът."
  sleep 2
  if health "$MEDQR_HEALTH_URL" "medqr" "$MEDQR_HEALTH_EXPECT"; then
    rm -rf "${MEDQR_DIR}.bak-$TS"
    # Пазим последните няколко pre-миграционни снимки; чистим по-старите.
    ls -1t "${db}".pre-* 2>/dev/null | tail -n +6 | xargs -r rm -f || true
  else
    deploy_failed=1
    warn "medqr health провал — връщам предишния код и базата."
    medqr_rollback "${db:-}" "${dbbak:-}"
  fi
}

# Откатът на medqr — изваден във функция, защото има ДВА пътя дотук:
# провален health (по-долу) и провален `npm ci` СЛЕД rsync (кодът вече е сменен,
# зависимостите ги няма). Второто дълго време просто убиваше целия autodeploy.
# (VPS-аджията, одит 07.08.2026)
medqr_rollback() {
  local db="${1:-}" dbbak="${2:-}"
  systemctl stop "$MEDQR_SERVICE" || true
  if [ -n "$dbbak" ] && [ -f "$dbbak" ]; then
    cp -a "$dbbak" "$db"
    rm -f "${db}-wal" "${db}-shm" # изчистваме WAL от неуспешния старт
    chown medqr:medqr "$db"
  fi
  if [ -d "${MEDQR_DIR}.bak-$TS" ]; then
    rsync -a --delete --exclude data/ "${MEDQR_DIR}.bak-$TS"/ "$MEDQR_DIR"/
    chown -R medqr:medqr "$MEDQR_DIR"
  fi
  systemctl restart "$MEDQR_SERVICE" || warn "medqr: и откатът не тръгна — иска ръчна намеса."
}

# ── 3b') vizitka — systemd (огледално на medqr) ───────────────────────────────
deploy_vizitka() {
  local d="$SRC/vizitka"
  [ -d "$d" ] || { warn "Няма vizitka/ в архива — пропускам."; return; }
  log "Разгръщам vizitka (systemd)…"
  id vizitka >/dev/null 2>&1 || die "Липсва системен юзър vizitka (виж vizitka/deploy/DEPLOY.md)."
  command -v rsync >/dev/null || { apt-get update -y && apt-get install -y rsync; }
  # Бекъп на текущия код БЕЗ data/: там са базата и качените снимки (лични данни) —
  # `cp -a` на цялата папка ги дублираше в .bak, който оставаше на диска при провал.
  # node_modules влиза нарочно: откатът трябва да върне и работещите зависимости.
  local bak="${VIZITKA_DIR}.bak-$TS"
  if [ -f "$VIZITKA_DIR/package.json" ]; then
    rsync -a --exclude data/ "$VIZITKA_DIR"/ "$bak"/
  fi
  # Връща кода (и зависимостите) от бекъпа; data/ не се пипа.
  vizitka_restore_code() {
    [ -d "$bak" ] || return 0
    rsync -a --delete --exclude data/ "$bak"/ "$VIZITKA_DIR"/
    chown -R vizitka:vizitka "$VIZITKA_DIR"
    rm -rf "$bak"
  }
  mkdir -p "$VIZITKA_DIR"
  rsync -a --delete \
    --exclude data/ --exclude node_modules/ --exclude .env \
    "$d"/ "$VIZITKA_DIR"/
  chown -R vizitka:vizitka "$VIZITKA_DIR"
  # При провал на npm ci кодът на диска ВЕЧЕ е новият, а node_modules — полуподменени:
  # „старата услуга остава жива“ важеше само до следващия рестарт (ъпдейт, OOM, reboot),
  # който щеше да вдигне счупена комбинация. Затова връщаме и кода.
  # `npm ls` след това НЕ е излишен: npm понякога се срива („Exit handler never called!“)
  # с изход 0 и оставя node_modules непълни (хванато на генерална репетиция — рестартът
  # вдигаше код без express, а само health проверката го връщаше, след секунди престой).
  # Последната проверка зарежда нативния модул (better-sqlite3) със СЪЩИЯ node, с който
  # тръгва услугата (ExecStart). npm ci компилира за node-а от PATH на as_user; ако на
  # машината има две версии, модулът е за грешната (NODE_MODULE_VERSION) и услугата
  # умира при старт — пак хванато на репетиция, пак с престой до отката.
  if ! ( cd "$VIZITKA_DIR" && as_user vizitka npm ci --omit=dev \
    && as_user vizitka npm ls --omit=dev --depth=0 >/dev/null \
    && as_user vizitka "$VIZITKA_NODE" -e "new (require('better-sqlite3'))(':memory:').close()" ); then
    warn "vizitka: npm ci се провали — връщам предишния код; услугата не е рестартирана."
    vizitka_restore_code
    deploy_failed=1; return
  fi
  # Снимка на базата ПРЕДИ рестарт — миграциите се пускат при старт (db.js). Само с
  # онлайн backup API (sqlite3 CLI или better-sqlite3), който включва и WAL: голо `cp`
  # на .db при жива услуга пропуска записите, които още са в -wal файла.
  local db="$VIZITKA_DIR/data/vizitka.db"
  local dbbak="${db}.pre-$TS"
  if [ -f "$db" ]; then
    if ! { command -v sqlite3 >/dev/null && as_user vizitka sqlite3 "$db" ".backup '$dbbak'"; } &&
      ! ( cd "$VIZITKA_DIR" && as_user vizitka node -e \
        "new (require('better-sqlite3'))(process.argv[1],{readonly:true}).backup(process.argv[2]).then(()=>process.exit(0),e=>{console.error(e.message);process.exit(1)})" \
        "$db" "$dbbak" ); then
      warn "vizitka: снимката на базата не стана — НЕ рестартирам (миграция без бекъп)."
      vizitka_restore_code
      deploy_failed=1; return
    fi
    log "Снимка на базата преди миграция: $dbbak"
  fi
  # Провал на рестарта решава health check-ът долу (той води до отката) — иначе
  # set -e прекратява целия пробег ПРЕДИ отката. (одит 25.09.2026)
  systemctl restart "$VIZITKA_SERVICE" || warn "vizitka: restart върна грешка — решава health check-ът."
  sleep 2
  if health "$VIZITKA_HEALTH_URL" "vizitka" '"app":"vizitka"'; then
    rm -rf "$bak"
    ls -1t "${db}".pre-* 2>/dev/null | tail -n +6 | xargs -r rm -f || true
  else
    deploy_failed=1
    warn "vizitka health провал — връщам предишния код и базата."
    systemctl stop "$VIZITKA_SERVICE" || true
    if [ -f "$dbbak" ]; then
      cp -a "$dbbak" "$db"
      rm -f "${db}-wal" "${db}-shm" # изчистваме WAL от неуспешния старт
      chown vizitka:vizitka "$db"
    fi
    vizitka_restore_code
    systemctl restart "$VIZITKA_SERVICE" || warn "vizitka: и откатът не тръгна — иска ръчна намеса."
  fi
}

# ── 3b''') panev — systemd (огледално на medqr/vizitka) ──────────────────────
# Разликите: тайните са в /etc/panev/panev.env (EnvironmentFile, 600) — НЕ в
# директорията на кода, значи rsync --delete не може да ги докосне; при първо
# пускане се сийдва базата (админ + каталог за /admin), после никога.
deploy_panev() {
  local d="$SRC/panev"
  [ -d "$d" ] || { warn "Няма panev/ в архива — пропускам."; return; }
  log "Разгръщам panev (systemd, Express + SQLite)…"
  command -v node  >/dev/null || die "Липсва node — инсталирай Node.js ≥ 20."
  command -v rsync >/dev/null || { apt-get update -y && apt-get install -y rsync; }
  # Системен потребител — самосъздаващ се, идемпотентно.
  id panev >/dev/null 2>&1 || useradd --system --home-dir "$PANEV_DIR" \
    --shell /usr/sbin/nologin panev
  # Дневниците на nginx не зависят от кода: и при провален `npm ci` или сонда.
  panev_nginx_logs

  # 1) Тайни. Без валиден JWT_SECRET (≥32 знака) приложението УМИРА при старт в
  # продукция (panev/lib/auth.js) — затова при първи деплой генерираме файла.
  if [ ! -f "$PANEV_ENV" ]; then
    warn "Няма $PANEV_ENV — генерирам с random JWT_SECRET (SMTP_PASS=CHANGE_ME)."
    # Групата е panev, за да може услугата/сийдът да ЧЕТАТ файла (самият файл
    # остава 600 panev:panev — без traverse права никой друг не влиза в папката).
    install -d -m 750 -o root -g panev "$(dirname "$PANEV_ENV")"
    install -o panev -g panev -m 600 /dev/null "$PANEV_ENV"
    cat > "$PANEV_ENV" <<EOF
NODE_ENV=production
PORT=4102
# Каноничният домейн е БЕЗ www (canonical/hreflang/sitemap/JSON-LD са non-www);
# nginx прави 301 от www.panevascensori.it насам.
BASE_URL=https://panevascensori.it
JWT_SECRET=$(openssl rand -hex 64)
JWT_EXPIRES=4h
ADMIN_EMAIL=info@panevascensori.it
# Без SMTP_PASS формата записва запитването в базата, но НЕ праща имейл.
SMTP_HOST=smtps.aruba.it
SMTP_PORT=465
SMTP_USER=info@panevascensori.it
SMTP_PASS=CHANGE_ME
MAIL_FROM="Panev Ascensori <info@panevascensori.it>"
MAIL_TO_ADMIN=info@panevascensori.it
EOF
    warn "Попълни SMTP_PASS в $PANEV_ENV, за да тръгнат имейлите от формата."
  fi
  chmod 600 "$PANEV_ENV"; chown panev:panev "$PANEV_ENV"

  # 2) Код. data/ (SQLite) и node_modules/ остават извън rsync → преживяват деплоя.
  # .env в директорията на кода се изключва нарочно: в продукция стойностите идват
  # от EnvironmentFile-а, а случаен .env от архива само би объркал.
  # Бекъп САМО при реален предишен деплой. bootstrap-vps.sh вече е създал
  # $PANEV_DIR (той е HOME на системния потребител), затова „директорията
  # съществува" НЕ значи „има какво да се върне": при първи деплой това правеше
  # снимка на празна папка и откатът я връщаше с rsync --delete, т.е. ИЗТРИВАШЕ
  # току-що качения код. Маркерът за истински предишен деплой е package.json.
  local prev=0
  if [ -f "$PANEV_DIR/package.json" ]; then
    prev=1
    cp -a "$PANEV_DIR" "${PANEV_DIR}.bak-$TS"
  fi
  mkdir -p "$PANEV_DIR"
  # .npm/ е кешът на npm (HOME на потребителя е $PANEV_DIR) — пази го, за да не
  # тегли всичко наново при всеки деплой.
  rsync -a --delete \
    --exclude data/ --exclude node_modules/ --exclude .env --exclude .npm/ \
    "$d"/ "$PANEV_DIR"/
  chown -R panev:panev "$PANEV_DIR"
  # nginx сервира /img /fonts /css /js /docs директно от диска → нужен му е
  # достъп за четене през директорията (файловете са публични; data/ остава 700).
  chmod 755 "$PANEV_DIR"
  install -d -o panev -g panev -m 700 "$PANEV_DIR/data"
  # Провал тук идва СЛЕД rsync-а: без връщане на диска остава новият код при стария процес —
  # nginx и Express сервират новите файлове със старите заглавки (30.11.2026: новите страници
  # със старата CSP). Затова кодът се връща, както при medqr/vizitka/mastilko; услугата не е пипана.
  if ! ( cd "$PANEV_DIR" && as_user panev npm ci --omit=dev ); then
    deploy_failed=1
    if [ "$prev" = 1 ] && [ -d "${PANEV_DIR}.bak-$TS" ]; then
      warn "panev: npm ci се провали — връщам предишния код; услугата не е рестартирана."
      rsync -a --delete --exclude data/ "${PANEV_DIR}.bak-$TS"/ "$PANEV_DIR"/
      chown -R panev:panev "$PANEV_DIR"
      chmod 755 "$PANEV_DIR"
    else
      warn "panev: npm ci се провали при първи деплой — няма предишен код за връщане."
    fi
    return
  fi

  # 3) Първо пускане → сийд (админ + каталог за /admin). Сийдът е идемпотентен,
  # но го пускаме само при липсваща база. Ако ADMIN_PASSWORD не е зададена,
  # seed.js показва генерирана парола ВЕДНЪЖ в изхода тук.
  local db="$PANEV_DIR/data/panev.db"
  if [ ! -f "$db" ]; then
    log "Първо пускане на panev — сийдвам базата…"
    as_user panev bash -c 'set -a; . "$1"; set +a; cd "$2" && node scripts/seed.js' \
      _ "$PANEV_ENV" "$PANEV_DIR" \
      || warn "panev: сийдът не мина — влез после ръчно (виж panev/DEPLOY.md)."
  fi

  # 4) Снимка на базата ПРЕДИ рестарт (миграциите/схемата се прилагат при старт).
  local dbbak="${db}.pre-$TS"
  if [ -f "$db" ]; then
    as_user panev sqlite3 "$db" ".backup '$dbbak'" || cp -a "$db" "$dbbak"
    log "Снимка на базата преди рестарт: $dbbak"
  fi

  # 5) systemd unit — самоинсталиращ се/обновяващ се при всеки деплой.
  install -m 644 "$PANEV_DIR/deploy/systemd/panev.service" /etc/systemd/system/panev.service
  systemctl daemon-reload
  systemctl enable "$PANEV_SERVICE" >/dev/null 2>&1 || true
  # Провал на рестарта решава health check-ът долу (той води до отката) — иначе
  # set -e прекратява целия пробег ПРЕДИ отката. (одит 25.09.2026)
  systemctl restart "$PANEV_SERVICE" || warn "panev: restart върна грешка — решава health check-ът."
  sleep 2
  if health "$PANEV_HEALTH_URL" "panev"; then
    rm -rf "${PANEV_DIR}.bak-$TS"
    ls -1t "${db}".pre-* 2>/dev/null | tail -n +6 | xargs -r rm -f || true
    ls -1dt "${PANEV_DIR}".bak-* 2>/dev/null | tail -n +3 | xargs -r rm -rf || true
    grep -q '^SMTP_PASS=CHANGE_ME$' "$PANEV_ENV" 2>/dev/null \
      && warn "panev: SMTP_PASS все още е CHANGE_ME — формата пише в базата, но НЕ праща имейл."
    [ -e /etc/nginx/sites-enabled/panev.conf ] \
      || warn "panev: няма /etc/nginx/sites-enabled/panev.conf — сайтът върви само на 127.0.0.1:4102 (виж panev/DEPLOY.md)."
    panev_ping_indexnow   # търсачките — само към release, минал здравната проба
  else
    deploy_failed=1
    warn "panev health провал — спирам услугата и връщам базата (кодът само при наличен предишен деплой)."
    systemctl stop "$PANEV_SERVICE" || true
    if [ -f "$dbbak" ]; then
      cp -a "$dbbak" "$db"
      rm -f "${db}-wal" "${db}-shm" # изчистваме WAL от неуспешния старт
      chown panev:panev "$db"
    fi
    if [ "$prev" = 1 ] && [ -d "${PANEV_DIR}.bak-$TS" ]; then
      rsync -a --delete --exclude data/ "${PANEV_DIR}.bak-$TS"/ "$PANEV_DIR"/
      chown -R panev:panev "$PANEV_DIR"
      chmod 755 "$PANEV_DIR"
      install -m 644 "$PANEV_DIR/deploy/systemd/panev.service" /etc/systemd/system/panev.service
      systemctl daemon-reload
      systemctl restart "$PANEV_SERVICE" || true
    else
      # Първи деплой: няма предишна версия за връщане. Кодът ОСТАВА на диска —
      # иначе следващият опит няма какво да рестартира, а диагнозата изчезва
      # заедно с директорията. Услугата остава спряна; причината е в journalctl.
      warn "panev: първи деплой — няма предишна версия. Кодът остава в $PANEV_DIR, услугата остава спряна (виж: journalctl -u $PANEV_SERVICE -b)."
    fi
  fi
}

# IndexNow след зелена здравна проба. До 13.11.2026 беше ръчна стъпка и се провали на живо:
# командата беше пусната от /root („Cannot find module '/root/tools/seo/indexnow.mjs'“). А късата
# форма — само с адреса на сайта — спира и от правилната директория с „Липсва валиден IndexNow
# ключ“: ключът на Panev е на `<key>.txt` в корена на сайта (схемата на Supreme), не на
# `/indexnow-key.txt`. Затова се пуска от корена на release-а и ключът се подава явно — и файлът,
# и публичният му адрес. Името на файла Е ключът → не се повтаря в скрипта и смяната му не иска
# промяна тук (в panev/ стои точно един такъв файл — пази го panev/test/indexnow-key.test.js).
# Провалът е предупреждение, не провал на деплоя (минава при следващия).
panev_ping_indexnow() {
  [ "$PANEV_INDEXNOW" = "1" ] || return 0
  local site="${PANEV_SITE%/}" key_file key
  key_file="$(ls "$SRC"/panev/*.txt 2>/dev/null | grep -E '/[0-9a-f]{32}\.txt$' | head -1 || true)"
  [ -n "$key_file" ] || { warn "panev: няма IndexNow ключ (<key>.txt) в panev/ — пропускам подаването."; return 0; }
  key="$(basename "$key_file" .txt)"
  local args=("$site" --key-file "panev/${key}.txt" --key-location "$site/${key}.txt")
  # Адресите идват от sitemap-а на САМИЯ release (той току-що мина пробата), не от живия сайт:
  # подаването не зависи от това дали сървърът стига собствения си публичен адрес. Липсва ли
  # файлът, остава подразбирането на инструмента — живият sitemap; не се ли прочете, той спира с
  # грешка и не подава нищо (тук: предупреждение).
  if [ -f "$SRC/panev/sitemap.xml" ]; then args+=(--sitemap panev/sitemap.xml); fi
  ( cd "$SRC" && node tools/seo/indexnow.mjs "${args[@]}" ) \
    || warn "panev: IndexNow подаването пропадна — не е фатално, минава при следващия деплой (ръчно: panev/DEPLOY.md → „IndexNow“)."
}

# nginx дневниците на panev: 15 дни, обещани в informativa (раздел „Dati di navigazione“). До
# 12.2026 изпълнител беше пакетният /etc/logrotate.d/nginx: чужд файл, а с `notifempty` тихият
# error.log не се върти никога и старите му IP-та остават (правният преглед, M3). Сега срокът е в
# panev/deploy/logrotate.conf, в подпапка извън глоба на пакета — подробно там. vhost-ът не се
# пипа при деплой (panev/DEPLOY.md), затова тук само се сверява и се предупреждава.
# Празните дневници пускат ротацията от първия ден: с тях firstaction-ът чисти всеки ден и
# старите плоски файлове, още преди vhost-ът да е обновен. Нищо тук не проваля деплоя.
# Тест: tools/vps/autodeploy-panev-logs.test.mjs.
panev_nginx_logs() {
  local conf="$SRC/panev/deploy/logrotate.conf" dir="$PANEV_NGINX_LOGS" f dups
  # `install -d` като root СЛЕДВА симлинк и сменя собственика на целта (CWE-59).
  if [ -L "$dir" ]; then
    warn "panev: $dir е СИМЛИНК — отказвам да пипам правата му; провери ръчно. 15-те дни на дневниците НЕ са гарантирани."
    return 0
  fi
  # Папката е root:adm 0755, като /var/log/nginx от пакета. На www-data е шаблонът на
  # CVE-2016-1247: при USR1 главният процес (root) отваря дневниците по име и прави chown(),
  # който следва симлинк, сложен от www-data. logrotate приема 0755 без `su`.
  if ! install -d -o root -g adm -m 0755 "$dir" 2>/dev/null; then
    warn "panev: не мога да създам $dir — 15-те дни на дневниците НЕ са гарантирани."
    return 0
  fi
  for f in access.log error.log; do
    if [ -L "$dir/$f" ]; then
      warn "panev: $dir/$f е СИМЛИНК — не го пипам; провери ръчно."
    elif [ ! -e "$dir/$f" ]; then
      install -o www-data -g adm -m 0640 /dev/null "$dir/$f" 2>/dev/null \
        || warn "panev: не мога да създам $dir/$f — ротацията тръгва чак когато nginx пише там."
    fi
  done
  if [ ! -f "$conf" ]; then
    warn "panev: няма deploy/logrotate.conf в архива — 15-те дни на дневниците НЕ са гарантирани."
    return 0
  fi
  if ! install -m 0644 "$conf" "$PANEV_LOGROTATE" 2>/dev/null; then
    warn "panev: не мога да инсталирам $PANEV_LOGROTATE — 15-те дни на дневниците НЕ са гарантирани."
    return 0
  fi
  # `grep -c`, НЕ `grep -q`: с `-q` grep затваря рано, logrotate получава SIGPIPE (141) и под
  # `pipefail` условието е лъжливо точно когато има дубъл (виж блока на fivem).
  if command -v logrotate >/dev/null 2>&1; then
    dups="$(logrotate -d /etc/logrotate.conf 2>&1 | grep -ci 'duplicate log entry' || true)"
    if [ "${dups:-0}" -gt 0 ]; then
      warn "panev: logrotate: два конфига се бият за един дневник (duplicate log entry) — 15-те дни НЕ са гарантирани."
    fi
  fi
  if [ -f "$PANEV_VHOST" ] \
    && ! { grep -qF "$dir/access.log" "$PANEV_VHOST" && grep -qF "$dir/error.log" "$PANEV_VHOST"; }; then
    warn "panev: vhost-ът ($PANEV_VHOST) още пише дневниците извън $dir — обнови го (panev/DEPLOY.md → „Дневници на nginx“)."
  fi
  return 0
}

# ── 3b'') ospedali — systemd, БЕЗ npm ci/build (нула зависимости) ─────────────
# За разлика от medqr/vizitka: сервизът няма зависимости и обслужва предбилднатия
# статичен сайт от site/ (вече в git) → само rsync на файловете + рестарт. Тайните
# (server/.env) и рънтайм състоянието (server/.state/ — брояч + видимост + хеш на
# админ паролата) се ИЗКЛЮЧВАТ от rsync → оцеляват между версиите. Health + rollback.
# Права (кодът е на root, сервизът пише само в server/.state/): кодът root:root, само за
# четене от сервиза; server/.state/ на ospedali (700); server/.env root:ospedali 640 —
# systemd го чете като root (EnvironmentFile), приложението — best-effort през групата.
# Идемпотентно; поправя и стари инсталации, където chown -R даваше всичко на сервиза.
ospedali_perms() {
  # .state/ се прескача (prune): иначе за миг е на root и живият сервиз получава EACCES.
  find "$OSPEDALI_DIR" -path "$OSPEDALI_DIR/server/.state" -prune -o -exec chown -h root:root {} +
  install -d -o "$OSPEDALI_USER" -g "$OSPEDALI_USER" -m 700 "$OSPEDALI_DIR/server/.state"
  chown -R "$OSPEDALI_USER:$OSPEDALI_USER" "$OSPEDALI_DIR/server/.state"
  if [ -f "$OSPEDALI_DIR/server/.env" ]; then
    chown "root:$OSPEDALI_USER" "$OSPEDALI_DIR/server/.env"
    chmod 640 "$OSPEDALI_DIR/server/.env"
  fi
}
deploy_ospedali() {
  # Папката в репото е ospedalitrasparenti/ (преименувана); старото име ospedali/
  # се приема като fallback, за да работят и по-стари архиви. Деплой ключът,
  # systemd услугата и /opt/ospedali на сървъра НЕ се променят.
  local d="$SRC/ospedalitrasparenti"
  [ -d "$d" ] || d="$SRC/ospedali"
  [ -d "$d" ] || { warn "Няма ospedalitrasparenti/ (нито ospedali/) в архива — пропускам."; return; }
  log "Разгръщам ospedali (systemd, нула зависимости, без билд)…"
  command -v node >/dev/null || die "Липсва node — инсталирай Node.js ≥ 20."
  command -v rsync >/dev/null || { apt-get update -y && apt-get install -y rsync; }
  # Сервизът върви като собствен системен потребител (виж ospedali.service), не като
  # www-data на nginx. Самосъздаващ се, идемпотентно; --user-group изрично създава група
  # ospedali (Group= в unit-а и групата на .env). Преходът от www-data е без ръчна
  # стъпка: ospedali_perms долу минава и през изключените от rsync server/.env и server/.state/.
  id "$OSPEDALI_USER" >/dev/null 2>&1 || useradd --system --user-group --home-dir "$OSPEDALI_DIR" \
    --shell /usr/sbin/nologin "$OSPEDALI_USER"
  # Бекъп на текущия код (server/.env и server/.state/ се пазят — excludes долу).
  [ -d "$OSPEDALI_DIR" ] && cp -a "$OSPEDALI_DIR" "${OSPEDALI_DIR}.bak-$TS"
  mkdir -p "$OSPEDALI_DIR"
  # Изключваме тайните, рънтайм състоянието и суровите ETL данни (не се сервират).
  rsync -a --delete \
    --exclude server/.env --exclude server/.state/ \
    --exclude node_modules/ --exclude data/raw/ --exclude data/contratti/ \
    "$d"/ "$OSPEDALI_DIR"/
  # .state/ трябва да съществува ПРЕДИ старт: ProtectSystem=strict прави всичко
  # извън ReadWritePaths само за четене, а config.js прави mkdir на .state само ако
  # родителят е записваем. ospedali_perms го създава (идемпотентно).
  ospedali_perms
  # systemd unit — самоинсталиращ се/обновяващ се при всеки деплой.
  install -m 644 "$OSPEDALI_DIR/deploy/systemd/ospedali.service" /etc/systemd/system/ospedali.service
  systemctl daemon-reload
  systemctl enable "$OSPEDALI_SERVICE" >/dev/null 2>&1 || true
  # Провал на рестарта решава health check-ът долу (той води до отката) — иначе
  # set -e прекратява целия пробег ПРЕДИ отката. (одит 25.09.2026)
  systemctl restart "$OSPEDALI_SERVICE" || warn "ospedali: restart върна грешка — решава health check-ът."
  sleep 2
  if health "$OSPEDALI_HEALTH_URL" "ospedali"; then
    rm -rf "${OSPEDALI_DIR}.bak-$TS"
    # Чистим стари .bak-ове от предишни провалени опити (пазим последните 2).
    ls -1dt "${OSPEDALI_DIR}".bak-* 2>/dev/null | tail -n +3 | xargs -r rm -rf || true
    [ -f "$OSPEDALI_DIR/server/.env" ] || warn "Няма $OSPEDALI_DIR/server/.env — сайтът работи, но админ паролата е случайна (виж journalctl -u ospedali). За продукция задай OSPEDALI_ADMIN_PASSWORD + OSPEDALI_SESSION_SECRET (виж ospedalitrasparenti/deploy/DEPLOY.md)."
    # IndexNow — активно уведоми търсачките (Bing/Yandex) за URL-ите. ВИНАГИ след
    # успешен деплой. Best-effort: иска сайтът да е жив зад публичния домейн+TLS, за
    # да се верифицира ключът; при първия деплой (преди DNS/certbot) може да падне —
    # не е фатално, при следващия деплой минава.
    ( cd "$OSPEDALI_DIR" && node src/indexnow.js ) || warn "IndexNow подаване пропадна (сайтът може още да не е достъпен на публичния домейн) — не е фатално, минава при следващия деплой."
  else
    deploy_failed=1
    warn "ospedali health провал — връщам предишния код."
    systemctl stop "$OSPEDALI_SERVICE" || true
    if [ -d "${OSPEDALI_DIR}.bak-$TS" ]; then
      rsync -a --delete --exclude server/.env --exclude server/.state/ \
        "${OSPEDALI_DIR}.bak-$TS"/ "$OSPEDALI_DIR"/
      ospedali_perms
      systemctl restart "$OSPEDALI_SERVICE" || warn "ospedali: и откатът не тръгна — иска ръчна намеса."
    fi
  fi
}

# ── 3c) nexus — Docker Compose + persistent state ─────────────────────────────
deploy_nexus() {
  local d="$SRC/Nexus"
  [ -d "$d" ] || { warn "Няма Nexus/ в архива — пропускам."; return; }
  log "Разгръщам Nexus Dominion (Docker Compose)…"
  command -v docker >/dev/null || die "Липсва docker — инсталирай го преди да продължиш."
  command -v rsync  >/dev/null || { apt-get update -y && apt-get install -y rsync; }
  # State dir holds the live SQLite + .env. Compose mounts it as a volume.
  mkdir -p "$NEXUS_STATE_DIR/data"
  # First-time bootstrap: copy the template .env IFF the operator has not
  # already left one in place. We never overwrite an existing .env.
  if [ ! -f "$NEXUS_STATE_DIR/.env" ]; then
    if [ -f "$d/.env.example" ]; then
      cp "$d/.env.example" "$NEXUS_STATE_DIR/.env"
      chmod 600 "$NEXUS_STATE_DIR/.env"
      warn "Създадох $NEXUS_STATE_DIR/.env от .env.example — попълни тайните преди следващия restart."
    fi
  fi
  # Backup current code (state dir is untouched — it sits outside the release dir).
  [ -d "$NEXUS_DIR/source" ] && cp -a "$NEXUS_DIR/source" "$NEXUS_DIR/source.bak-$TS"
  mkdir -p "$NEXUS_DIR/source"
  rsync -a --delete \
    --exclude node_modules/ --exclude server/data/ --exclude server/.env --exclude .git/ \
    "$d"/ "$NEXUS_DIR/source"/
  # Link the operator-managed state into the release tree so the bundled
  # docker-compose.yml + server pick them up at their canonical paths.
  ln -sfn "$NEXUS_STATE_DIR/data" "$NEXUS_DIR/source/server/data"
  [ -f "$NEXUS_STATE_DIR/.env" ] && ln -sfn "$NEXUS_STATE_DIR/.env" "$NEXUS_DIR/source/server/.env"
  # Compose интерполира ${VAR:?} от .env в СВОЯТА директория (project root),
  # не от server/.env → без този symlink `up` гърми на JWT_SECRET.
  [ -f "$NEXUS_STATE_DIR/.env" ] && ln -sfn "$NEXUS_STATE_DIR/.env" "$NEXUS_DIR/source/.env"
  # Данните на bind mount в state (прости бекъпи; named volume иначе крие
  # базата в /var/lib/docker/volumes). Добавяме NEXUS_DATA_DIR еднократно.
  if [ -f "$NEXUS_STATE_DIR/.env" ] && ! grep -q '^NEXUS_DATA_DIR=' "$NEXUS_STATE_DIR/.env"; then
    printf '\n# Път до SQLite данните (bind mount в docker-compose.yml)\nNEXUS_DATA_DIR=%s\n' \
      "$NEXUS_STATE_DIR/data" >> "$NEXUS_STATE_DIR/.env"
  fi
  # Автоматичен release gate — блокира деплой с PLACEHOLDER правни данни,
  # некомерсиални асети или .dockerignore↔Dockerfile несъответствие.
  if [ -f "$NEXUS_DIR/source/scripts/release-gate.sh" ]; then
    ( cd "$NEXUS_DIR/source" && bash scripts/release-gate.sh ) \
      || die "nexus release gate провал — деплоят е спрян (виж ✗ редовете)."
  fi
  ( cd "$NEXUS_DIR/source" && docker compose build ) \
    || { warn "nexus: docker compose build се провали — старите контейнери остават живи."; deploy_failed=1; return; }
  # Bind mount-ът е root:root на хоста, а контейнерът върви като 'app'
  # (Dockerfile USER app) → без chown ПЪРВИЯТ boot не може да създаде
  # SQLite базата и умира тихо (открито на живия деплой 02.07). Взимаме
  # uid/gid на 'app' от самия образ; идемпотентно.
  app_uid=$(docker run --rm --entrypoint sh nexus-dominion:latest -c 'id -u app' 2>/dev/null || echo 100)
  app_gid=$(docker run --rm --entrypoint sh nexus-dominion:latest -c 'id -g app' 2>/dev/null || echo 101)
  chown -R "$app_uid:$app_gid" "$NEXUS_STATE_DIR/data"
  ( cd "$NEXUS_DIR/source" && docker compose up -d --remove-orphans ) \
    || { warn "nexus: docker compose up се провали — старите контейнери остават както са."; deploy_failed=1; return; }
  sleep 5
  if health "$NEXUS_HEALTH_URL" "nexus"; then
    # Content seed на ВСЕКИ деплой (идемпотентен INSERT OR REPLACE по slug):
    # нови чудовища/предмети/сетове от release-а влизат в живата база, без
    # да пипат играчите. Без това content ъпдейт стига само до нови инсталации.
    ( cd "$NEXUS_DIR/source" && docker compose exec -T nexus-dominion node server/dist/seed/run.js ) \
      && log "nexus: content seed приложен (идемпотентно)." \
      || warn "nexus: seed стъпката се провали — content-ът може да е непълен (виж docker logs)."
    rm -rf "$NEXUS_DIR/source.bak-$TS"
    # Самоинсталиране на systemd единиците (идемпотентно): стартиране на
    # стека при boot + дневен бекъп таймер. Никакви ръчни стъпки.
    if command -v systemctl >/dev/null; then
      install -m 644 "$NEXUS_DIR/source/deploy/nexus-dominion.service" /etc/systemd/system/nexus.service
      install -m 644 "$NEXUS_DIR/source/deploy/nexus-backup.service"   /etc/systemd/system/nexus-backup.service
      install -m 644 "$NEXUS_DIR/source/deploy/nexus-backup.timer"     /etc/systemd/system/nexus-backup.timer
      systemctl daemon-reload
      systemctl enable nexus.service >/dev/null 2>&1 || true
      systemctl enable --now nexus-backup.timer >/dev/null 2>&1 || true
      log "nexus systemd: boot unit + дневен бекъп таймер инсталирани."
    fi
  else
    deploy_failed=1
    warn "nexus health провал — връщам предишния код."
    if [ -d "$NEXUS_DIR/source.bak-$TS" ]; then
      rm -rf "$NEXUS_DIR/source"
      mv "$NEXUS_DIR/source.bak-$TS" "$NEXUS_DIR/source"
      # Това е САМИЯТ откат — провалът му е последната лоша новина, но не бива
      # да прекратява пробега преди резюмето и преди останалите продукти.
      ( cd "$NEXUS_DIR/source" && docker compose up -d --remove-orphans ) \
        || warn "nexus: и откатът не успя да вдигне предишната версия — иска ръчна намеса."
    fi
  fi
}

# ── 3д) mastilko — systemd + Next.js билд на сървъра ──────────────────────────
deploy_mastilko() {
  local d="$SRC/mastilko"
  [ -d "$d" ] || { warn "Няма mastilko/ в архива — пропускам."; return; }
  log "Разгръщам mastilko (systemd, Next.js)…"
  command -v node >/dev/null || die "Липсва node — инсталирай Node.js ≥ 20."
  command -v rsync >/dev/null || { apt-get update -y && apt-get install -y rsync; }
  # Системен потребител — самосъздаващ се, идемпотентно.
  id mastilko >/dev/null 2>&1 || useradd --system --create-home --home-dir "$MASTILKO_DIR" \
    --shell /usr/sbin/nologin mastilko
  # Всяка стъпка оттук нататък е ОХРАНЕНА: под `set -euo pipefail` неохранен провал
  # (най-често `npm run build`) прекратяваше ЦЕЛИЯ пробег — следващите продукти
  # оставаха неразгърнати, а кодът на mastilko — сменен и без node_modules.
  # Сега провалът вдига deploy_failed, връща бекъпа и пробегът продължава.
  # (VPS-аджията, одит 25.09.2026 — H1; регресия: tools/vps/autodeploy-mastilko.test.mjs)
  # Бекъп на текущия код (.env остава — rsync exclude го пази и от --delete).
  if [ -d "$MASTILKO_DIR" ]; then
    cp -a "$MASTILKO_DIR" "${MASTILKO_DIR}.bak-$TS" \
      || { warn "mastilko: бекъпът на текущия код не мина (диск?) — пропускам mastilko, нищо не е сменено."; deploy_failed=1; return; }
  fi
  mkdir -p "$MASTILKO_DIR"
  rsync -a --delete \
    --exclude node_modules/ --exclude .next/ --exclude .env --exclude data/ \
    "$d"/ "$MASTILKO_DIR"/ \
    || { warn "mastilko: rsync на кода се провали — връщам предишния код."; mastilko_rollback; deploy_failed=1; return; }
  # Версията в service worker-а = този релийз, иначе `activate` не чисти
  # старите кешове (филтрира по неизменен литерал) и статичният кеш расте.
  sed -i "s|^const VERSION = \".*\";|const VERSION = \"mastilko-$TS\";|" \
    "$MASTILKO_DIR/public/sw.js" 2>/dev/null || warn "sw.js: версията не е пренаписана"
  chown -R mastilko:mastilko "$MASTILKO_DIR" \
    || { warn "mastilko: chown се провали — връщам предишния код."; mastilko_rollback; deploy_failed=1; return; }
  # Билд на сървъра: пълни зависимости → next build → сваляне до продукционни.
  ( cd "$MASTILKO_DIR" \
    && as_user mastilko npm ci \
    && as_user mastilko npm run build \
    && as_user mastilko npm prune --omit=dev ) \
    || { warn "mastilko: билдът се провали — връщам предишния код; продължавам с останалите проекти."; mastilko_rollback; deploy_failed=1; return; }
  # ReadWritePaths в unit-а изисква пътищата да съществуват при старт.
  # data/ пази JSON-а на рекламните банери — НЕ се трие при деплой (rsync
  # exclude), за да оцелее между версиите като .env.
  # systemd unit — самоинсталиращ се/обновяващ се при всеки деплой.
  { as_user mastilko mkdir -p "$MASTILKO_DIR/.next/cache" "$MASTILKO_DIR/data" \
    && install -m 644 "$MASTILKO_DIR/deploy/mastilko.service" /etc/systemd/system/mastilko.service \
    && systemctl daemon-reload; } \
    || { warn "mastilko: подготовката на systemd unit-а се провали — връщам предишния код."; mastilko_rollback; deploy_failed=1; return; }
  systemctl enable "$MASTILKO_SERVICE" >/dev/null 2>&1 || true
  # Провал на рестарта решава health check-ът долу (той води до отката).
  systemctl restart "$MASTILKO_SERVICE" || warn "mastilko: restart върна грешка — решава health check-ът."
  sleep 2
  if health "$MASTILKO_HEALTH_URL" "mastilko"; then
    rm -rf "${MASTILKO_DIR}.bak-$TS"
    # Чистим стари .bak-ове от предишни провалени опити (пазим последните 2).
    ls -1dt "${MASTILKO_DIR}".bak-* 2>/dev/null | tail -n +3 | xargs -r rm -rf || true
    [ -f "$MASTILKO_DIR/.env" ] || warn "Няма $MASTILKO_DIR/.env — сайтът работи, но AI подсказките са изключени (виж mastilko/deploy/DEPLOY.md)."
    # Известяваме Bing/Yandex през IndexNow за обновените URL-и (не чупи деплоя).
    ( cd "$MASTILKO_DIR" && as_user mastilko node scripts/indexnow.mjs ) \
      || warn "IndexNow пропуснат (виж лога по-горе)."
  else
    deploy_failed=1
    warn "mastilko health провал — връщам предишния код."
    mastilko_rollback
  fi
}

# Откатът на mastilko — общ за провален health и за провал ПРЕДИ рестарта (rsync,
# билд, unit). Самият той не бива да убива пробега: всяка стъпка е охранена.
mastilko_rollback() {
  systemctl stop "$MASTILKO_SERVICE" >/dev/null 2>&1 || true
  if [ -d "${MASTILKO_DIR}.bak-$TS" ]; then
    { rsync -a --delete --exclude .env --exclude data/ "${MASTILKO_DIR}.bak-$TS"/ "$MASTILKO_DIR"/ \
      && chown -R mastilko:mastilko "$MASTILKO_DIR" \
      && systemctl restart "$MASTILKO_SERVICE"; } \
      || warn "mastilko: и откатът не мина — иска ръчна намеса (бекъп: ${MASTILKO_DIR}.bak-$TS)."
  else
    warn "mastilko: първи деплой — няма предишна версия; услугата остава спряна (виж: journalctl -u $MASTILKO_SERVICE -b)."
  fi
}

# ── 3d) supreme — Supreme Bot, Docker Compose ─────────────────────────────────
deploy_supreme() {
  local d="$SRC/SupremeDiscordBot"
  [ -d "$d" ] || { warn "Няма SupremeDiscordBot/ в архива — пропускам."; return; }
  log "Разгръщам Supreme Bot (Docker Compose)…"
  command -v docker >/dev/null || die "Липсва docker — инсталирай го преди да продължиш."
  # Пренеси съществуващите .env файлове (тайните живеят на сървъра, не в архива).
  # Четирите файла: корен (postgres интерполация), backend, bot и frontend
  # (frontend ползва build-time VITE_* — затова трябва да е на място ПРЕДИ билда).
  # Източникът се ТЪРСИ (shared → current → най-нов release с файловете), не се
  # предполага, че е `current` — виж SUPREME_ENV_DIR в конфигурацията.
  local f src_env=""
  src_env="$(supreme_env_source || true)"
  if [ -n "$src_env" ]; then
    for f in $SUPREME_ENV_FILES; do
      if [ -f "$src_env/$f" ] && [ ! -f "$d/$f" ]; then
        cp -a "$src_env/$f" "$d/$f"; chmod 600 "$d/$f"; ok "Пренесох SupremeDiscordBot/$f (от $src_env)"
      fi
    done
  fi
  # Fail-closed И РАНО. Досега липсващ .env се откриваше чак от deploy.sh на
  # стъпка [1/4] — СЛЕД pg_dump и с подкана „cp .env.example .env", която на
  # продукционен сървър е грешният съвет (тайните съществуват, само не са тук).
  local missing=""
  for f in $SUPREME_ENV_FILES; do [ -f "$d/$f" ] || missing="$missing $f"; done
  if [ -n "$missing" ]; then
    warn "Supreme: липсват .env файлове:$missing"
    warn "Supreme: търсих в $SUPREME_ENV_DIR, $CURRENT_LINK/SupremeDiscordBot и $RELEASES_DIR/*/*/SupremeDiscordBot — няма ги никъде."
    warn "Supreme: възстанови ги в $SUPREME_ENV_DIR (от работещите контейнери — SupremeDiscordBot/deploy/RELEASE-3.4.0.md §6) и пусни деплоя пак. НЕ ги създавай от .env.example."
    deploy_failed=1; return
  fi
  # v40 — Redis вече иска парола (`--requirepass` в docker-compose.yml). Старият
  # .env на сървъра няма REDIS_PASSWORD, а compose е нарочно fail-closed → без
  # този блок ПЪРВИЯТ деплой след промяната умира с неразбираема грешка от
  # интерполацията. Тайната се генерира на сървъра; идемпотентно.
  supreme_ensure_redis_password "$d"
  # Каквото ще се разгърне, е и каноничното — запиши го на стабилния път СЕГА,
  # преди deploy.sh: провал на билда не прави тайните по-малко верни.
  supreme_persist_env "$d"

  # Дъмп ПРЕДИ миграция (по модела на medqr/zabobovdol). Миграциите се пускат
  # автоматично в backend entrypoint-а при `up`, затова застраховката трябва да
  # е направена ПРЕДИ deploy.sh. Fail-closed: няма дъмп → няма деплой.
  supreme_pre_deploy_dump || { deploy_failed=1; return; }
  # `|| { … return; }` НЕ е украса: скриптът върви под `set -euo pipefail`, значи
  # ненулев изход от subshell-а убива ЦЕЛИЯ autodeploy насред пробега — всички
  # следващи проекти в $PROJECTS остават неразгърнати, symlink-ът и резюмето се
  # прескачат, а базата вече е мигрирана и контейнерите вдигнати. Провалът на
  # един продукт трябва да е провал на ЕДИН продукт. (VPS-аджията, одит 07.08.2026)
  ( cd "$d"
    # Собственият deploy.sh: проверява .env-ите, билдва, вдига, чака backend health
    # (миграциите се пускат автоматично в backend entrypoint-а) и регистрира
    # slash командите. Ако нещо липсва, той се проваля с ясна грешка.
    # IndexNow се подава от ТОЗИ скрипт, и то само след зелен smoke — не от
    # deploy.sh преди health (одит на VPS-аджията 25.09.2026).
    SUPREME_SKIP_INDEXNOW=1 bash deploy.sh
  ) || { warn "SupremeDiscordBot: deploy.sh се провали."; deploy_failed=1; supreme_rollback_hint "$d"; return; }
  # Health на публичния frontend порт (8080). Останалите services са вътрешни
  # и се валидират от Docker healthcheck-овете + от собствения deploy.sh.
  if health "$SUPREME_HEALTH_URL" "SupremeDiscordBot"; then
    # Health-check-ът казва само „нещо отговаря на 8080". Smoke тестът пита
    # ПРОДУКТА: React корен, пререндирани маршрути, база, Redis, Discord
    # gateway, гардът за вход, Stripe цените, правните страници, SEO
    # артефактите. Точно тихите провали, които един 200 подминава.
    # (Одит, 07.08.2026)
    if bash "$d/deploy/smoke.sh"; then
      ok "SupremeDiscordBot: smoke мина"
      supreme_ping_indexnow "$d"   # търсачките — само към работещ release
    else
      warn "SupremeDiscordBot: smoke ПАДНА — деплоят е горе, но нещо не работи."
      deploy_failed=1
      supreme_rollback_hint "$d"
    fi
    supreme_install_backup_timer "$d"
    supreme_install_restore_drill_timer "$d"
  else
    deploy_failed=1
    supreme_rollback_hint "$d"
  fi
}

# ── Откат на Supreme: РЪЧЕН, и това е нарочно ────────────────────────────────
# medqr/vizitka/mastilko се връщат сами (rsync на .bak + рестарт на systemd unit).
# Supreme е Docker Compose със СПОДЕЛЕНА Postgres база, върху която entrypoint-ът
# вече е пуснал `prisma migrate deploy` — връщане на кода назад НЕ връща схемата,
# а нова схема със стар код е по-лошо състояние от текущото. Затова тук не
# гадаем: печатаме точната команда и оставяме човек да реши.
#
# (VPS-аджията, одит 07.08.2026 — дотогава провалът само вдигаше флаг и мълчеше.)
supreme_rollback_hint() {
  # Работещият release е този, към който сочи `current` — при провал на Supreme
  # `current` НЕ се мести. Преди тук стоеше „вторият най-нов release“ (грешен при
  # повторен опит), път без вложената папка на архива и без PROJECTS — командата
  # щеше да върне назад и останалите продукти (одит на VPS-аджията 25.09.2026).
  local live v65=""
  live="$(readlink -f "$CURRENT_LINK" 2>/dev/null || true)"
  warn "Supreme НЯМА автоматичен откат (Compose + вече мигрирана база)."
  # 3.18.0 (VP2): v65_agency_removal трие agencies и servers.agencyId. Кодът <3.18.0 ги иска,
  # затова старият entrypoint пада на проверката на схемата, а SKIP_SCHEMA_CHECK=1 води до P2022
  # на всяка заявка към сървър. Само четене: 1 = приложена, 0 = не, друго = не може да се провери.
  if docker ps --format '{{.Names}}' 2>/dev/null | grep -qx supremebot_postgres; then
    v65="$(docker exec supremebot_postgres sh -c "psql -U \"\$POSTGRES_USER\" -d \"\$POSTGRES_DB\" -tAc \"SELECT count(*) FROM _prisma_migrations WHERE migration_name = '20261221000000_v65_agency_removal' AND finished_at IS NOT NULL\"" 2>/dev/null | tr -d '\r[:space:]' || true)"
  fi
  if [ "$v65" != "0" ] && [ "$v65" != "" ]; then
    warn "след v65 откат на кода към <3.18.0 не се поддържа — само hotfix напред или restore на pre-deploy дъмпа (виж SupremeDiscordBot/deploy/RELEASE-3.18.0.md)"
    if [ -n "$live" ]; then warn "Работещ release (current): $live"; fi
  elif [ -n "$live" ] && [ -f "$live/deploy/autodeploy.sh" ]; then
    warn "Работещ release (current): $live"
    warn "Откат на КОДА:  sudo RELEASE_DIR='$live' PROJECTS='SupremeDiscordBot' bash '$live/deploy/autodeploy.sh'"
    if [ "$v65" = "0" ]; then
      warn "Ако старият код е преди v3.5.0 и базата вече е мигрирана до v50: първо"
      warn "  SKIP_SCHEMA_CHECK=1 в $SUPREME_ENV_DIR/backend/.env (разликата е само 13 излишни таблици)."
    else
      warn "Не можах да проверя дали v65 е приложена (базата не отговаря). Преди откат на кода провери"
      warn "  _prisma_migrations (втората команда по-долу): има ли 20261221000000_v65_agency_removal с finished_at,"
      warn "  откат към <3.18.0 не се поддържа — виж SupremeDiscordBot/deploy/RELEASE-3.18.0.md."
    fi
  else
    warn "Няма работещ release в $CURRENT_LINK — това е първият деплой."
  fi
  warn "ВНИМАНИЕ: миграциите вече са приложени. Ако новата схема е несъвместима"
  warn "със стария код, първо провери 'npx prisma migrate status' в backend контейнера."
  # VP7: deploy.sh обявява провал след 120 s, без да знае дали миграцията още тече. Преди ВСЯКО
  # действие по тази подсказка — двете проверки (само четене).
  warn "Преди всяко действие (само четене) — тече ли още миграция, падна ли:"
  warn "  docker logs supremebot_backend 2>&1 | grep '\\[entrypoint\\]' | tail"
  warn "  docker exec supremebot_postgres sh -c 'psql -U \"\$POSTGRES_USER\" -d \"\$POSTGRES_DB\" -c \"SELECT migration_name, finished_at, rolled_back_at FROM _prisma_migrations ORDER BY started_at DESC LIMIT 3\"'"
}

# IndexNow след деплой — правилото на репото (root CLAUDE.md) иска подаване след
# всяка промяна, засягаща откриваемост. Ключът вече се материализира в web root;
# липсваше само самото извикване, затова досега беше РЪЧНА стъпка, която лесно се
# забравя. Не е фатално: при провал минава при следващия деплой.
#
# ЗАЩО СЕ ПОДАВА ЯВНО (реален деплой, 07.08.2026): функцията НАМИРАШЕ ключа, а
# после викаше инструмента без него — той падаше обратно към конвенционалния
# `<siteUrl>/indexnow-key.txt`, какъвто Supreme НЯМА: ключът стои на `<key>.txt`.
# И понеже фронтендът е SPA (`try_files … /index.html`), онзи адрес връща 200 с
# index.html, а не 404 — тоест провалът изглеждаше като „липсващ ключ" за ключ,
# който е налице и се сервира коректно. Едно правило, две определения.
supreme_ping_indexnow() {
  local d="$1"
  local key_file key
  key_file="$(ls "$d"/frontend/public/*.txt 2>/dev/null | grep -E '/[0-9a-f]{32}\.txt$' | head -1 || true)"
  [ -n "$key_file" ] || { warn "Supreme: няма IndexNow ключ в frontend/public — пропускам."; return 0; }
  key="$(basename "$key_file" .txt)"
  ( cd "$SRC" && node tools/seo/indexnow.mjs "https://supremebot.carbonstealth.eu" \
      --key-file "$key_file" \
      --key-location "https://supremebot.carbonstealth.eu/${key}.txt" ) \
    || warn "Supreme: IndexNow подаването пропадна — не е фатално, минава при следващия деплой."
}

# Репетицията за възстановяване е БЕЗПОЛЕЗНА, ако никой не я пуска. Бекъпите си
# имаха таймер, самата репетиция — не, тоест „можем ли да възстановим" беше
# надежда, не факт. Седмично, в неделя през нощта. (Одит, 07.08.2026)
supreme_install_restore_drill_timer() {
  local d="$1"
  local drill="$d/deploy/restore-drill.sh"
  [ -f "$drill" ] || return 0
  install -m 700 "$drill" /usr/local/sbin/supreme-restore-drill
  cat > /etc/systemd/system/supreme-restore-drill.service <<'UNIT'
[Unit]
Description=Supreme — репетиция на възстановяването от последния бекъп
[Service]
Type=oneshot
ExecStart=/usr/local/sbin/supreme-restore-drill
UNIT
  cat > /etc/systemd/system/supreme-restore-drill.timer <<'UNIT'
[Unit]
Description=Седмична репетиция на възстановяването (бекъп, който не е репетиран, е надежда)
[Timer]
OnCalendar=Sun 04:30
Persistent=true
RandomizedDelaySec=900
[Install]
WantedBy=timers.target
UNIT
  systemctl daemon-reload
  systemctl enable --now supreme-restore-drill.timer >/dev/null 2>&1 \
    || warn "supreme-restore-drill.timer не се активира — провери ръчно."
  ok "репетицията за възстановяване е седмична (supreme-restore-drill.timer)"
}

# Откъде да пренесем .env файловете на Supreme — ТРИ източника, по ред на доверие:
#   1) $SUPREME_ENV_DIR — каноничното копие; преди всеки пробег в него се слива
#      по-пресният файл от current (редакцията може да е и на двете места);
#   2) $CURRENT_LINK/SupremeDiscordBot — ако shared още не съществува;
#   3) най-новият release под $RELEASES_DIR, който ги има — резерва за сървър,
#      деплойван само със стария скрипт (преди shared да съществува).
# Критерий за „има ги" е backend/.env — той е задължителен и никога не се
# генерира. Печата ПЪТ, не съдържание; при нищо намерено връща 1.
supreme_env_source() {
  local cand
  # shared ПЪРВО: огледалото преди всеки пробег (supreme_persist_env от current)
  # вече е слело по-пресния от двата файла там — shared е каноничното копие.
  for cand in "$SUPREME_ENV_DIR" "$CURRENT_LINK/SupremeDiscordBot"; do
    if [ -f "$cand/backend/.env" ]; then printf '%s\n' "$cand"; return 0; fi
  done
  # releases/<TS>/<корен-от-ZIP>/SupremeDiscordBot/backend/.env → 5 нива; сортът по
  # път е сорт по TS (лексикографски = хронологичен), най-новият отгоре.
  cand="$(find "$RELEASES_DIR" -maxdepth 5 -path '*/SupremeDiscordBot/backend/.env' 2>/dev/null | sort -r | head -1 || true)"
  [ -n "$cand" ] || return 1
  printf '%s\n' "${cand%/backend/.env}"
}

# Огледай четирите .env файла от $1 в $SUPREME_ENV_DIR (700/600). Идемпотентно:
# пише само при разлика; липсващ в $1 файл НЕ трие огледалото (по-старо копие е
# по-добро от никакво). Никога не печата съдържание.
supreme_persist_env() {
  local from="$1" f
  [ -f "$from/backend/.env" ] || return 0
  install -d -m 700 "$SUPREME_ENV_DIR" "$SUPREME_ENV_DIR/backend" "$SUPREME_ENV_DIR/bot" "$SUPREME_ENV_DIR/frontend"
  for f in $SUPREME_ENV_FILES; do
    [ -f "$from/$f" ] || continue
    # По-ПРЕСНИЯТ печели (одит на VPS-аджията 25.09.2026): бележките за 3.5.0
    # казват „редактирай в shared/“, старите — „в current/“. Безусловното копие
    # current → shared триеше прясна редакция в shared (напр. SKU-тата) със
    # старото копие. `cp -a` пази mtime, затова огледалото не се „осъвременява“.
    if [ ! -f "$SUPREME_ENV_DIR/$f" ] || { ! cmp -s "$from/$f" "$SUPREME_ENV_DIR/$f" && [ "$from/$f" -nt "$SUPREME_ENV_DIR/$f" ]; }; then
      cp -a "$from/$f" "$SUPREME_ENV_DIR/$f"
    fi
    chmod 600 "$SUPREME_ENV_DIR/$f"
  done
  chmod 700 "$SUPREME_ENV_DIR"
}

# Сложи липсващите .env файлове от $SUPREME_ENV_DIR в Supreme папката $1 на release-а —
# при ВСЕКИ пробег, не само когато се деплойва Supreme (инцидент 17.12.2026): пробег за
# друг продукт местеше `current` към release без тях, а дневният бекъп
# (supreme-backup.service), restore-drill, restore-postgres и smoke вървят от
# /opt/few-few/current/SupremeDiscordBot и падаха на интерполацията на
# ${POSTGRES_PASSWORD:?}. Само ДОПЪЛВА: съществуващ файл (или symlink) не се пипа;
# липсваща подпапка не се създава; липсващ shared → тихо нищо. Печата само пътища.
# Вика се с `|| warn` → под него set -e е изключен, затова всяка стъпка връща сама.
supreme_env_into_release() {
  local d="$1" f rc=0
  [ -d "$d" ] && [ ! -L "$d" ] || return 0
  [ -d "$SUPREME_ENV_DIR" ] || return 0
  for f in $SUPREME_ENV_FILES; do
    [ -f "$SUPREME_ENV_DIR/$f" ] || continue
    if [ -e "$d/$f" ] || [ -L "$d/$f" ]; then continue; fi
    [ -d "$(dirname "$d/$f")" ] && [ ! -L "$(dirname "$d/$f")" ] || continue
    if cp -a "$SUPREME_ENV_DIR/$f" "$d/$f" && chmod 600 "$d/$f"; then
      ok "Supreme: пренесох SupremeDiscordBot/$f в $d (от $SUPREME_ENV_DIR)"
    else
      rm -f "$d/$f" 2>/dev/null || true; rc=1
    fi
  done
  return "$rc"
}

# v40 — тайната за Redis: генерирай, ако липсва, и изравни REDIS_URL.
#
# ЗАЩО: docker-compose.yml вече пуска Redis с `--requirepass` и е нарочно
# fail-closed (`${REDIS_PASSWORD:?...}`). Пренесеният от сървъра .env е от преди
# промяната и няма такава променлива → ПЪРВИЯТ деплой след нея умира с грешка от
# интерполацията на compose, а не с нещо разбираемо. Тайната се ражда НА СЪРВЪРА
# (никога в репото или архива), mode 600.
#
# Само добавя/поправя; НИКОГА не презаписва вече зададена парола — смяната ѝ би
# обезсилила живите сесии на формите при рестарт на Redis. Идемпотентно.
supreme_ensure_redis_password() {
  local d="$1"
  local root="$d/.env"
  local pass=""

  [ -f "$root" ] || { warn "Supreme: няма .env — deploy.sh ще каже какво липсва."; return 0; }

  pass="$(sed -n 's/^REDIS_PASSWORD=//p' "$root" | head -1 | tr -d '\r' | tr -d "\"'")"

  if [ -z "$pass" ]; then
    if ! command -v openssl >/dev/null; then
      warn "Supreme: липсва openssl — сложи REDIS_PASSWORD ръчно в SupremeDiscordBot/.env"
      return 0
    fi
    pass="$(openssl rand -base64 24 | tr -d '/+=')"
    # Пренасочването стои на СЪЩИЯ ред като printf — тайната отива във файла,
    # никога в stdout. Така е видимо и за човек, и за deploy-check.mjs, който
    # различава запис от лог точно по това.
    printf '\n# v40 — авто-генерирана от autodeploy.sh (Redis --requirepass).\nREDIS_PASSWORD=%s\n' "$pass" >> "$root"
    chmod 600 "$root"
    ok "Supreme: генерирах REDIS_PASSWORD в SupremeDiscordBot/.env (mode 600)."
  fi

  # REDIS_URL в backend/.env и bot/.env — само ако още е БЕЗ парола.
  local f
  for f in backend/.env bot/.env; do
    [ -f "$d/$f" ] || continue
    if grep -qE '^REDIS_URL=.*//:[^@]+@' "$d/$f"; then
      continue                                   # вече носи парола — не пипаме
    fi
    if grep -qE '^REDIS_URL=' "$d/$f"; then
      # Вмъкваме „:<парола>@“ веднага след схемата; хостът и портът остават.
      sed -i "s|^\(REDIS_URL=\"\?\)redis://|\1redis://:${pass}@|" "$d/$f"
      ok "Supreme: изравних REDIS_URL в $f."
    else
      printf '\nREDIS_URL="redis://:%s@redis:6379"\n' "$pass" >> "$d/$f"
      ok "Supreme: добавих REDIS_URL в $f."
    fi
    chmod 600 "$d/$f"
  done
}

# Бекъп на базата на Supreme Bot ПРЕДИ миграциите — КРИПТИРАН (DPA §5.1: „30-day
# retention, encrypted at rest“). pg_dump → gpg по тръба, със същите параметри и
# същата парола като дневния backup-postgres.sh: явен дъмп никога не докосва диска.
# Връща 0 и когато базата още не съществува (пръв деплой — няма какво да губим);
# връща 1, когато базата ВЪРВИ, но снимката не може да се направи или провери
# (липсва gpg/парола, pg_dump/gpg пада, няма PGDMP) → деплоят спира, файл не остава.
supreme_pre_deploy_dump() {
  local pg="supremebot_postgres"
  if ! docker ps --format '{{.Names}}' 2>/dev/null | grep -qx "$pg"; then
    log "Supreme: няма работеща база (пръв деплой?) — прескачам дъмпа преди миграция."
    return 0
  fi
  local pass="$SUPREME_BACKUP_PASS_FILE"
  if ! command -v gpg >/dev/null 2>&1; then
    warn "Supreme: липсва gpg — снимката преди миграция трябва да е криптирана; НЕ деплойвам. Поправка: apt-get install -y gnupg"
    return 1
  fi
  if [ ! -f "$pass" ]; then
    warn "Supreme: липсва файлът с паролата за бекъпите $pass — без криптирана снимка НЕ деплойвам. Поправка (веднъж; запази паролата и извън сървъра):"
    warn "  umask 077; openssl rand -base64 48 > $pass; chmod 600 $pass"
    return 1
  fi
  if [ ! -s "$pass" ]; then
    warn "Supreme: файлът с паролата за бекъпите $pass е празен — НЕ деплойвам. Поправка: попълни го със същата парола като дневния бекъп (виж SupremeDiscordBot/deploy/BACKUP.md)."
    return 1
  fi
  local user db out tmp magic plain
  user="$(docker exec "$pg" printenv POSTGRES_USER 2>/dev/null | tr -d '\r' || true)"; user="${user:-bot}"
  db="$(docker exec "$pg" printenv POSTGRES_DB 2>/dev/null | tr -d '\r' || true)";     db="${db:-discordbot}"
  mkdir -p "$SUPREME_BACKUP_DIR"; chmod 700 "$SUPREME_BACKUP_DIR"
  out="$SUPREME_BACKUP_DIR/pre-deploy-$TS.dump.gpg"
  tmp="$SUPREME_BACKUP_DIR/.pre-deploy-$TS.dump.gpg.partial"
  if ! ( umask 077; set -o pipefail
         docker exec "$pg" pg_dump -Fc --no-owner --no-acl -U "$user" "$db" \
           | gpg --batch --yes --quiet --pinentry-mode loopback --no-symkey-cache \
                 --passphrase-file "$pass" \
                 --symmetric --cipher-algo AES256 --digest-algo SHA256 --compress-algo zlib \
                 -o "$tmp" ); then
    rm -f "$tmp"
    warn "Supreme: pg_dump/gpg преди миграция се провали — НЕ деплойвам без застраховка."
    return 1
  fi
  # Проверка с обратно декриптиране: паролата отваря файла и вътре е pg_dump custom
  # формат (магия PGDMP). 2>/dev/null: head затваря тръбата → gpg вика „Broken pipe“.
  magic="$(gpg --batch --quiet --pinentry-mode loopback --no-symkey-cache --passphrase-file "$pass" \
             --decrypt "$tmp" 2>/dev/null | head -c 5 || true)"
  if [ "$magic" != "PGDMP" ]; then
    rm -f "$tmp"
    warn "Supreme: снимката преди миграция не се декриптира до pg_dump формат (няма PGDMP) — спирам деплоя. Провери $pass и docker logs $pg."
    return 1
  fi
  plain="$(gpg --batch --quiet --pinentry-mode loopback --no-symkey-cache --passphrase-file "$pass" \
             --decrypt "$tmp" 2>/dev/null | wc -c)" || plain=0
  if [ "$plain" -lt 1024 ]; then
    rm -f "$tmp"
    warn "Supreme: дъмпът преди миграция е само ${plain}B — приемам го за провален, спирам деплоя."
    return 1
  fi
  mv "$tmp" "$out"; chmod 600 "$out"
  ok "Supreme: криптирана снимка на базата преди миграция: $out ($(du -h "$out" | awk '{print $1}'))"
  # Задържане (DPA §5.1) — чак след доказано успешна нова снимка: по-старите от 30 дни
  # (-mmin, не -mtime: -mtime +30 пази до 31 дни) и най-много 5. Дневният таймер чисти
  # същото и без деплой (backup-postgres.sh).
  find "$SUPREME_BACKUP_DIR" -maxdepth 1 -type f -name 'pre-deploy-*.dump.gpg' -mmin +$((30 * 24 * 60)) -delete || true
  ls -1t "$SUPREME_BACKUP_DIR"/pre-deploy-*.dump.gpg 2>/dev/null | tail -n +6 | xargs -r rm -f || true
  # Явни снимки отпреди криптирането (pre-deploy-*.dump, pre-restore-*.dump): 30-те дни важат и за
  # тях — по-старите се трият (старият код също ротираше явните pre-deploy сам). По-новите остават
  # до ръчно триене от човек, след като види, че криптираната снимка я има.
  find "$SUPREME_BACKUP_DIR" -maxdepth 1 -type f \( -name 'pre-deploy-*.dump' -o -name 'pre-restore-*.dump' \) \
    -mmin +$((30 * 24 * 60)) -delete || true
  local plain_n
  plain_n="$(find "$SUPREME_BACKUP_DIR" -maxdepth 1 -type f \( -name 'pre-deploy-*.dump' -o -name 'pre-restore-*.dump' \) | wc -l)"
  if [ "$plain_n" -gt 0 ]; then
    warn "Supreme: в $SUPREME_BACKUP_DIR има $plain_n некриптирани стари снимки (pre-deploy-*.dump / pre-restore-*.dump, отпреди криптирането) — DPA §5.1 иска криптирани. Новата криптирана е готова; изтрий старите сега:"
    warn "  rm -f $SUPREME_BACKUP_DIR/pre-deploy-*.dump $SUPREME_BACKUP_DIR/pre-restore-*.dump"
  fi
  return 0
}

# Самоинсталиране на дневния криптиран бекъп (DPA §5.1). Идемпотентно: пуска се
# при всеки успешен деплой, обновява скрипта и единиците, вдига таймера веднъж.
supreme_install_backup_timer() {
  local d="$1"
  command -v systemctl >/dev/null || { warn "Supreme: няма systemd — бекъп таймерът не е инсталиран."; return 0; }
  [ -f "$d/deploy/backup-postgres.sh" ] || { warn "Supreme: липсва deploy/backup-postgres.sh в архива — бекъпът НЕ е инсталиран."; return 0; }
  install -m 700 "$d/deploy/backup-postgres.sh"  /usr/local/sbin/supreme-backup-postgres
  install -m 700 "$d/deploy/restore-postgres.sh" /usr/local/sbin/supreme-restore-postgres
  install -m 644 "$d/deploy/supreme-backup.service" /etc/systemd/system/supreme-backup.service
  install -m 644 "$d/deploy/supreme-backup.timer"   /etc/systemd/system/supreme-backup.timer
  mkdir -p "$SUPREME_BACKUP_DIR"; chmod 700 "$SUPREME_BACKUP_DIR"
  systemctl daemon-reload
  systemctl enable --now supreme-backup.timer >/dev/null 2>&1 \
    && ok "Supreme: дневен криптиран бекъп активен (supreme-backup.timer, 03:00 UTC)." \
    || warn "Supreme: не успях да вдигна supreme-backup.timer — виж systemctl status."
  if [ ! -s /root/.supreme-backup-pass ]; then
    warn "Supreme: ЛИПСВА /root/.supreme-backup-pass — бекъпите ще се провалят до създаването ѝ:"
    warn "  umask 077; openssl rand -base64 48 > /root/.supreme-backup-pass; chmod 600 /root/.supreme-backup-pass"
    warn "  (запази паролата И извън сървъра — без нея бекъпите не се отварят). Виж SupremeDiscordBot/deploy/BACKUP.md"
  fi
}

# ── Health check ──────────────────────────────────────────────────────────────
# ── 3g) eternaltouch — Docker Compose ─────────────────────────────────────────
# Имейлите на всички продукти минават през Brevo (собственикът, 25.11.2026). Продукт със SMTP се
# обновява едва когато .env сочи smtp-relay.brevo.com: новият код назовава Brevo в политиката за
# поверителност, а обновен без сменен .env би пращал през стария доставчик — неверен текст.
smtp_is_brevo() {
  [ -r "$1" ] || return 1
  # Последният ред печели (както при env_file на compose).
  grep -E '^SMTP_HOST=' "$1" 2>/dev/null | tail -n 1 | grep -qiE "^SMTP_HOST=[\"']?smtp-relay\.brevo\.com[\"']?[[:space:]]*$" || return 1
  # Остатък от Register.it: SMTP_TLS_SERVERNAME чупи TLS към Brevo тихо (преглед на PR #492).
  ! grep -E '^SMTP_TLS_SERVERNAME=' "$1" 2>/dev/null | tail -n 1 | grep -qE "^SMTP_TLS_SERVERNAME=[\"']?[^\"'[:space:]]"
}

deploy_eternaltouch() {
  local d="$SRC/eternaltouch"
  [ -d "$d" ] || { warn "Няма eternaltouch/ в архива — пропускам."; return; }
  log "Разгръщам eternaltouch (Docker Compose)…"
  # Пренеси съществуващия .env (тайните живеят на сървъра, не в архива).
  carry_env eternaltouch "$d"
  # Пръв деплой без .env: генерирай random secrets (app-ът иначе отказва да стартира).
  # SMTP_USER/SMTP_PASS (Brevo) остават CHANGE_ME — имейлите тръгват след като ги попълниш веднъж ръчно.
  if [ ! -f "$d/.env" ]; then
    warn "Няма eternaltouch/.env — генерирам с random secrets (SMTP през Brevo: CHANGE_ME)."
    local dbp jwt cks sks adp
    dbp="$(openssl rand -base64 32 | tr -dc 'A-Za-z0-9')"
    jwt="$(openssl rand -base64 48 | tr -d '\n')"
    cks="$(openssl rand -base64 48 | tr -d '\n')"
    sks="$(openssl rand -base64 48 | tr -d '\n')"
    adp="$(openssl rand -base64 18 | tr -dc 'A-Za-z0-9')"
    cat > "$d/.env" <<EOF
DB_PASSWORD=${dbp}
JWT_SECRET=${jwt}
COOKIE_SECRET=${cks}
SESSION_SECRET=${sks}
ADMIN_EMAIL=info@eternaltouch.it
ADMIN_PASSWORD=${adp}
SITE_URL=https://eternaltouch.it
NODE_ENV=production
PORT=4300
SMTP_HOST=smtp-relay.brevo.com
SMTP_PORT=587
SMTP_SECURE=false
# Brevo → SMTP & API → SMTP: логинът (не пощенската кутия) и SMTP ключът.
SMTP_USER=CHANGE_ME
SMTP_PASS=CHANGE_ME
SMTP_FROM=Eternal Touch <info@eternaltouch.it>
NOTIFY_TO=info@eternaltouch.it
EOF
    chmod 600 "$d/.env"
    warn "Записах eternaltouch/.env. Админ парола: ${adp} — запиши я в password manager СЕГА."
    warn "Попълни SMTP_USER и SMTP_PASS (Brevo) в eternaltouch/.env, за да тръгнат имейлите."
  fi
  chmod 600 "$d/.env" 2>/dev/null || true
  carry_env eternaltouch "$d"   # новогенерираният .env → стабилния път
  if ! smtp_is_brevo "$d/.env"; then
    # carry_env копира от споделения .env при всеки деплой — смяна в current/…/.env се губи.
    skip_project eternaltouch "SMTP не е Brevo в /opt/few-few/shared/eternaltouch/.env (каноничният — current/eternaltouch/.env се презаписва от него). Там: SMTP_HOST=smtp-relay.brevo.com, SMTP_USER и SMTP_PASS от Brevo (SMTP & API → SMTP), махни SMTP_TLS_SERVERNAME, потвърди eternaltouch.it в Brevo и пусни пак."; return
  fi
  ( cd "$d" && bash deploy.sh ) \
    || { warn "eternaltouch: deploy.sh се провали — продължавам с останалите."; deploy_failed=1; return; }
  health "$ET_HEALTH_URL" "eternaltouch" || deploy_failed=1
}

# ── 3з) piuma — Docker Compose (app + worker + db + redis + вътрешен nginx) ───
deploy_piuma() {
  local d="$SRC/piuma"
  [ -d "$d" ] || { warn "Няма piuma/ в архива — пропускам."; return; }
  log "Разгръщам piuma (Docker Compose)…"
  command -v docker >/dev/null || die "Липсва docker — инсталирай Docker Engine + compose plugin."

  # Тайните живеят на СЪРВЪРА, не в архива. Ред: споделеният път (каноничен, оцелява
  # всичко), после текущият release (за инсталация отпреди споделения път).
  if [ ! -f "$d/.env" ]; then
    if [ -f "$PIUMA_ENV" ]; then
      cp -a "$PIUMA_ENV" "$d/.env"; ok "Пренесох piuma/.env от $PIUMA_ENV"
    elif [ -f "$CURRENT_LINK/piuma/.env" ]; then
      cp -a "$CURRENT_LINK/piuma/.env" "$d/.env"; ok "Пренесох piuma/.env от текущия release"
    fi
  fi
  # За разлика от eternaltouch тук НЕ генерираме .env с случайни тайни. Piuma не може
  # да работи с измислени IG_APP_ID/IG_APP_SECRET/IG_REDIRECT_URI — те идват от
  # конзолата на Meta и няма как да се отгатнат. Полу-вдигнат панел, който държи
  # токени, е по-лош изход от ясен отказ. Виж piuma/DEPLOY.md.
  # Липсващ .env значи „този продукт още не е настроен на ТАЗИ машина" — пропускаме го
  # като неразгърнат, не го обявяваме за провал: иначе добавянето на piuma в списъка по
  # подразбиране би счупило `current` на всеки сървър, където още няма тайни.
  if [ ! -f "$d/.env" ]; then
    warn "Няма piuma/.env — пропускам piuma (не измислям тайни)."
    warn "  Направи го веднъж по piuma/DEPLOY.md: install -m 600 … $PIUMA_ENV, после пусни скрипта пак."
    return
  fi
  chmod 600 "$d/.env" 2>/dev/null || true

  # Бекъп ПРЕДИ миграцията, щом базата вече върви (при пръв деплой няма какво). Стабилен
  # път извън releases/ — до .env-а; пази последните 5. Провал на дъмпа спира piuma:
  # миграция без бекъп е връщане назад без път назад.
  local bk; bk="$(dirname "$PIUMA_ENV")/backups"
  if [ -n "$( cd "$d" && docker compose ps -q db 2>/dev/null )" ]; then
    mkdir -p "$bk"; chmod 700 "$bk"
    if ( cd "$d" && docker compose exec -T db pg_dump -U piuma piuma | gzip > "$bk/pre-deploy-$TS.sql.gz" ); then
      ok "piuma: бекъп преди миграция → $bk/pre-deploy-$TS.sql.gz ($(du -h "$bk/pre-deploy-$TS.sql.gz" | cut -f1))"
      ls -t "$bk"/pre-deploy-*.sql.gz | tail -n +6 | xargs -r rm -f
    else
      rm -f "$bk/pre-deploy-$TS.sql.gz"
      warn "piuma: бекъпът преди миграция се провали — не мигрирам без бекъп, пропускам piuma."
      deploy_failed=1; return
    fi
  else
    log "piuma: базата още не върви (пръв деплой) — няма какво да се бекъпва."
  fi

  # `( … ) || { … return; }` НЕ е украса — скриптът върви под `set -euo pipefail` и
  # ненулев изход тук би убил ЦЕЛИЯ autodeploy, оставяйки следващите проекти неразгърнати.
  ( cd "$d"
    docker compose build
    # Миграциите се прилагат от entrypoint-а (`prisma migrate deploy`, никога `db push`),
    # затова тук няма отделна стъпка — app и worker тръгват само върху мигрирана схема.
    docker compose up -d --remove-orphans
  ) || { warn "piuma: docker compose се провали — старите контейнери остават както са."; deploy_failed=1; return; }

  # Портът се чете от .env, освен ако PIUMA_HEALTH_URL не е зададен изрично.
  local url="$PIUMA_HEALTH_URL"
  if [ -z "${PIUMA_HEALTH_URL_SET:-}" ]; then
    # `|| true` НЕ е украса: без реда HTTP_PORT grep връща 1, `pipefail` го изнася от
    # тръбата и `set -e` убива целия autodeploy точно СЛЕД `compose up` — без health, без
    # проверка на работника, без преместване на `current`, без следващите проекти.
    local p; p="$(grep -E '^HTTP_PORT=' "$d/.env" 2>/dev/null | head -1 | cut -d= -f2 | tr -dc '0-9' || true)"
    [ -n "$p" ] && url="http://127.0.0.1:${p}/health"
  fi
  health "$url" "piuma" || deploy_failed=1

  # Работникът е ОТДЕЛЕН процес: панелът може да е напълно жив, докато публикуването,
  # подновяването на токени, Insights и автопилотът са мъртви. Без тази проверка
  # провалът е невидим до мига, в който одобрен пост просто не излиза.
  # `ps -q` + `docker inspect`, не `ps --format '{{.State}}'`: Go шаблон във `--format` на
  # `compose ps` има едва от Compose v2.21 — по-стар плъгин на сървъра би дал грешка, която
  # тук се чете като „работникът не тича“.
  local worker_id worker_state
  worker_id="$( cd "$d" && docker compose ps -q worker 2>/dev/null | head -1 )" || worker_id=""
  worker_state="$( [ -n "$worker_id" ] && docker inspect -f '{{.State.Status}}' "$worker_id" 2>/dev/null )" || worker_state=""
  if [ "$worker_state" = "running" ]; then
    ok "piuma: работникът тича (публикуване · токени · Insights · автопилот)."
  else
    warn "piuma: работникът НЕ тича (състояние: ${worker_state:-няма}) — одобрените постове няма да излязат."
    warn "  Виж: cd $d && docker compose logs worker"
    deploy_failed=1
  fi

  # Пръв деплой: няма нито един потребител, тоест панелът не може да се отвори.
  # Собственикът НЕ се създава автоматично — паролата е работа на човек, не на скрипт.
  local users
  users="$( cd "$d" && docker compose exec -T db psql -U piuma -d piuma -tAc 'SELECT count(*) FROM "User"' 2>/dev/null | tr -dc '0-9' )" || users=""
  if [ "$users" = "0" ]; then
    warn "piuma: няма нито един потребител — създай собственика веднъж:"
    warn "  cd $d && docker compose exec app npm run owner:create"
  fi
}

# ── 3к) gaming (АСО) — Docker Compose; стъпките са в Gaming/infra/autodeploy.sh ──
# Скриптът на продукта прави всичко сам: билд докато старото върви, pg_dump бекъп преди
# миграцията, health на 4-те услуги и откат към предишните образи (код 1). Тук само го
# викаме върху кода от ТОЗИ release. Без .env в GAMING_DIR машината още не е настроена →
# пропуск, не провал (както при piuma); първото пускане е изрично: GAMING_BOOTSTRAP=1.
deploy_gaming() {
  local d="$SRC/Gaming"
  [ -f "$d/infra/autodeploy.sh" ] || { warn "Няма Gaming/infra/autodeploy.sh в архива — пропускам gaming."; return; }
  if [ ! -f "$GAMING_DIR/.env" ] && [ "${GAMING_BOOTSTRAP:-0}" != "1" ]; then
    warn "Няма $GAMING_DIR/.env — пропускам gaming (машината още не е настроена)."
    warn "  Първо пускане: sudo GAMING_BOOTSTRAP=1 PROJECTS=gaming bash $0 (генерира тайните сам, права 600)."
    return
  fi
  log "Разгръщам gaming (АСО) → $GAMING_DIR…"
  command -v docker >/dev/null || { warn "gaming: липсва docker — пропускам."; deploy_failed=1; return; }
  # `|| { … }` не е украса: под `set -euo pipefail` ненулев изход би убил целия autodeploy.
  DEPLOY_DIR="$GAMING_DIR" bash "$d/infra/autodeploy.sh" \
    || { warn "gaming: деплоят не мина (скриптът на продукта е върнал предишната версия, ако е имало такава)."; deploy_failed=1; return; }
  ok "gaming: жив — https://${GAMING_DOMAIN:-gaming.carbonstealth.eu}"
}

# ── 3й) korpora — Docker Compose (db + app); стъпките са в korpora/deploy/deploy.sh ──
# Кодовете на deploy.sh: 0 — жив; 3 — няма .env (машината още не е настроена: пропуск, не провал,
# както при piuma); 4 — контейнерите са сменени, но Korpora не отговаря → откат; друго — спрян
# преди смяната на контейнерите (работещите не са пипани).
deploy_korpora() {
  local d="$SRC/korpora" rc=0
  [ -d "$d" ] || { warn "Няма korpora/ в архива — пропускам."; return; }
  [ -f "$d/deploy/deploy.sh" ] || { warn "korpora: няма deploy/deploy.sh в архива — пропускам."; return; }
  log "Разгръщам korpora (Docker Compose)…"
  # `|| rc=$?`, не голо извикване: под `set -e` ненулев изход тук би убил ЦЕЛИЯ autodeploy.
  bash "$d/deploy/deploy.sh" || rc=$?
  case "$rc" in
    0)
      # Истинският път (без symlink-ове): с него чистенето в т. 4 разпознава release-а и не го трие.
      install -d -m 700 "$(dirname "$KORPORA_LAST_GOOD")"
      printf '%s\n' "$(readlink -f "$d")" > "$KORPORA_LAST_GOOD.tmp" && mv -f "$KORPORA_LAST_GOOD.tmp" "$KORPORA_LAST_GOOD"
      ;;
    3) warn "korpora: тази машина още не е настроена (няма .env) — пропускам, не е провал." ;;
    4)
      deploy_failed=1
      if korpora_migration_failed "$d"; then
        korpora_migration_help
      else
        korpora_rollback "$d" || true
      fi
      ;;
    *) deploy_failed=1; warn "korpora: деплоят спря преди смяната на контейнерите (код $rc) — работи предишният код." ;;
  esac
}

# Провалена миграция личи по кода на Prisma в лога на app: P3018 при самия опит, P3009 при всеки
# следващ старт. Тогава откат само на кода не помага — entrypoint-ът на стария release пуска същия
# `prisma migrate deploy` и спира на P3009 (Prisma отказва, докато в базата има неуредена миграция).
korpora_migration_failed() {
  docker compose -f "$1/docker-compose.yml" logs --no-color --tail 300 app 2>/dev/null | grep -qE 'P3009|P3018'
}

# Базата не се пипа автоматично: възстановяването от бекъп е решение на човек. Тук само казваме кой
# дъмп е отпреди миграцията и къде е процедурата.
korpora_migration_help() {
  local dump good
  dump="$(ls -1t "$KORPORA_SHARED/backups"/pre-deploy-*.sql.gz 2>/dev/null | head -n 1 || true)"
  good="$(head -n 1 "$KORPORA_LAST_GOOD" 2>/dev/null || true)"
  warn "korpora: миграцията на базата се провали — откат само на кода не помага (старият код спира на P3009)."
  warn "korpora: бекъпът отпреди миграцията: ${dump:-(няма — виж $KORPORA_SHARED/backups)}"
  # Първо а): PostgreSQL връща паднала миграция цялата, затова възстановяването (б) не е обичайният път.
  warn "korpora: нужен е човек — korpora/DEPLOY.md, „Провалена миграция“, от ${good:-папката на последния работещ release}:"
  warn "korpora:   а) данните са цели (обичайното): migrate resolve --rolled-back <миграцията>;"
  warn "korpora:   б) данните трябва да се върнат: възстановяване от бекъпа по-горе;"
  warn "korpora:   после deploy.sh оттам с KORPORA_SKIP_BACKUP=1."
}

# Откат САМО на кода: deploy.sh на последния release, който е отговорил, вдига неговия код със същото
# compose име. Миграциите са адитивни по правило (skill prisma-migrate), значи старият код работи с
# базата — освен ако миграцията се е провалила (виж korpora_migration_failed; тогава не стигаме дотук).
# Кандидат: пътят от KORPORA_LAST_GOOD; `current` само ако памет още няма (първи деплой по autodeploy
# след ръчен) — непроверен код не се вдига „за откат“. Никога провалилият се release.
# KORPORA_SKIP_BACKUP=1: откатът не прави нов дъмп — иначе всеки провал гори слот от ротацията и
# изтласква дъмпа отпреди счупената миграция.
korpora_rollback() {
  local failed prev="" cand
  failed="$(readlink -f "$1" || true)"
  if [ -f "$KORPORA_LAST_GOOD" ]; then
    cand="$(cat "$KORPORA_LAST_GOOD" 2>/dev/null || true)"
  else
    cand="$CURRENT_LINK/korpora"
  fi
  if [ -n "$cand" ] && [ -f "$cand/deploy/deploy.sh" ] && [ "$(readlink -f "$cand" || true)" != "$failed" ]; then
    prev="$cand"
  fi
  if [ -z "$prev" ]; then
    warn "korpora: няма предишен работещ release за откат — нужен е човек (cd $1 && docker compose logs app)."
    return 1
  fi
  warn "korpora: връщам предишния код ($prev)…"
  if KORPORA_SKIP_BACKUP=1 bash "$prev/deploy/deploy.sh"; then
    ok "korpora: предишният код отговаря."
  else
    warn "korpora: откатът не тръгна — нужен е човек (cd $prev && docker compose logs app)."
    return 1
  fi
}

# ── 3й-бис) rilievi — Docker Compose (db + app); стъпките са в rilievi/deploy/deploy.sh ──
# Кодовете са като на korpora: 0 — жив; 3 — няма .env (машината не е настроена: пропуск, не провал);
# 4 — контейнерите са сменени, но Rilievi не отговаря → откат на кода; друго — спрян преди смяната.
deploy_rilievi() {
  local d="$SRC/rilievi" rc=0
  [ -d "$d" ] || { warn "Няма rilievi/ в архива — пропускам."; return; }
  [ -f "$d/deploy/deploy.sh" ] || { warn "rilievi: няма deploy/deploy.sh в архива — пропускам."; return; }
  log "Разгръщам rilievi (Docker Compose)…"
  # `|| rc=$?`, не голо извикване: под `set -e` ненулев изход тук би убил ЦЕЛИЯ autodeploy.
  bash "$d/deploy/deploy.sh" || rc=$?
  case "$rc" in
    0)
      install -d -m 700 "$(dirname "$RILIEVI_LAST_GOOD")"
      printf '%s\n' "$(readlink -f "$d")" > "$RILIEVI_LAST_GOOD.tmp" && mv -f "$RILIEVI_LAST_GOOD.tmp" "$RILIEVI_LAST_GOOD"
      ;;
    3) warn "rilievi: тази машина още не е настроена (няма .env) — пропускам, не е провал (rilievi/DEPLOY.md, т. 1)." ;;
    4)
      deploy_failed=1
      if docker compose -f "$d/docker-compose.yml" logs --no-color --tail 300 app 2>/dev/null | grep -qE 'P3009|P3018'; then
        warn "rilievi: миграцията на базата се провали — откат само на кода не помага. Бекъпът отпреди нея е в $RILIEVI_SHARED/backups; процедурата — rilievi/DEPLOY.md, „Провалена миграция“."
      else
        rilievi_rollback "$d" || true
      fi
      ;;
    *) deploy_failed=1; warn "rilievi: деплоят спря преди смяната на контейнерите (код $rc) — работи предишният код." ;;
  esac
}

# Откат САМО на кода към последния release, който е отговорил (никога провалилият се). Без нов дъмп:
# иначе всеки провал гори слот от ротацията и изтласква дъмпа отпреди деплоя.
rilievi_rollback() {
  local failed prev="" cand
  failed="$(readlink -f "$1" || true)"
  cand="$(cat "$RILIEVI_LAST_GOOD" 2>/dev/null || true)"
  if [ -n "$cand" ] && [ -f "$cand/deploy/deploy.sh" ] && [ "$(readlink -f "$cand" || true)" != "$failed" ]; then
    prev="$cand"
  fi
  if [ -z "$prev" ]; then
    warn "rilievi: няма предишен работещ release за откат — нужен е човек (cd $1 && docker compose logs app)."
    return 1
  fi
  warn "rilievi: връщам предишния код ($prev)…"
  if RILIEVI_SKIP_BACKUP=1 bash "$prev/deploy/deploy.sh"; then
    ok "rilievi: предишният код отговаря."
  else
    warn "rilievi: откатът не тръгна — нужен е човек (cd $prev && docker compose logs app)."
    return 1
  fi
}

# ── 3й-тер) fakturist — Docker Compose (db + app); стъпките са в fakturist/deploy/deploy.sh ──
# Кодовете са като на rilievi: 0 — жив; 3 — няма .env (машината не е настроена: пропуск, не провал);
# 4 — контейнерите са сменени, но Фактурист не отговаря → откат на кода; друго — спрян преди смяната.
deploy_fakturist() {
  local d="$SRC/fakturist" rc=0
  [ -d "$d" ] || { warn "Няма fakturist/ в архива — пропускам."; return; }
  [ -f "$d/deploy/deploy.sh" ] || { warn "fakturist: няма deploy/deploy.sh в архива — пропускам."; return; }
  log "Разгръщам fakturist (Docker Compose)…"
  # `|| rc=$?`, не голо извикване: под `set -e` ненулев изход тук би убил ЦЕЛИЯ autodeploy.
  bash "$d/deploy/deploy.sh" || rc=$?
  case "$rc" in
    0)
      install -d -m 700 "$(dirname "$FAKTURIST_LAST_GOOD")"
      printf '%s\n' "$(readlink -f "$d")" > "$FAKTURIST_LAST_GOOD.tmp" && mv -f "$FAKTURIST_LAST_GOOD.tmp" "$FAKTURIST_LAST_GOOD"
      fakturist_indexnow   # търсачките — само към работещ release
      ;;
    3) warn "fakturist: тази машина още не е настроена (няма .env) — пропускам, не е провал (fakturist/deploy/setup-env.sh)." ;;
    4)
      deploy_failed=1
      if docker compose -f "$d/docker-compose.yml" logs --no-color --tail 300 app 2>/dev/null | grep -qE 'P3009|P3018'; then
        warn "fakturist: миграцията на базата се провали — откат само на кода не помага (старият код спира на P3009). Бекъпът отпреди нея е в $FAKTURIST_SHARED/backups; нужен е човек: migrate resolve --rolled-back <миграцията> или възстановяване от дъмпа, после deploy.sh с FAKTURIST_SKIP_BACKUP=1."
      else
        fakturist_rollback "$d" || true
      fi
      ;;
    *) deploy_failed=1; warn "fakturist: деплоят спря преди смяната на контейнерите (код $rc) — работи предишният код." ;;
  esac
}

# IndexNow след зелен деплой (правилото на репото; собственикът, 25.11.2026: „да праща към търсачките“) —
# Bing, Yandex, Seznam, Naver, Yep с едно подаване; Google не участва (там — sitemap и Search Console).
# Ключът е fakturist/public/indexnow-key.txt; приложението го сервира на /indexnow-key.txt и /<ключ>.txt,
# адресите идват от sitemap.xml на живия сайт. Не е фатално: при провал минава при следващия деплой.
# FAKTURIST_INDEXNOW=0 го спира (напр. деплой на тестов домейн, който не бива да се индексира).
fakturist_indexnow() {
  [ "${FAKTURIST_INDEXNOW:-1}" = "1" ] || return 0
  local keyfile="$SRC/fakturist/public/indexnow-key.txt" key site
  site="https://${FAKTURIST_DOMAIN:-fakturist.carbonstealth.eu}"
  [ -f "$keyfile" ] || { warn "fakturist: няма public/indexnow-key.txt — пропускам IndexNow."; return 0; }
  command -v node >/dev/null 2>&1 || { warn "fakturist: няма node на хоста — пропускам IndexNow."; return 0; }
  key="$(tr -d '[:space:]' < "$keyfile")"
  if ( cd "$SRC" && node tools/seo/indexnow.mjs "$site" --key-file "$keyfile" --key-location "$site/${key}.txt" ); then
    ok "fakturist: IndexNow уведоми Bing/Yandex/Seznam/Naver/Yep."
  else
    warn "fakturist: IndexNow подаването пропадна — не е фатално, минава при следващия деплой."
  fi
}

# Откат САМО на кода към последния release, който е отговорил (никога провалилият се). Без нов дъмп:
# иначе всеки провал гори слот от ротацията и изтласква дъмпа отпреди деплоя.
fakturist_rollback() {
  local failed prev="" cand
  failed="$(readlink -f "$1" || true)"
  cand="$(cat "$FAKTURIST_LAST_GOOD" 2>/dev/null || true)"
  if [ -n "$cand" ] && [ -f "$cand/deploy/deploy.sh" ] && [ "$(readlink -f "$cand" || true)" != "$failed" ]; then
    prev="$cand"
  fi
  if [ -z "$prev" ]; then
    warn "fakturist: няма предишен работещ release за откат — нужен е човек (cd $1 && docker compose logs app)."
    return 1
  fi
  warn "fakturist: връщам предишния код ($prev)…"
  if FAKTURIST_SKIP_BACKUP=1 bash "$prev/deploy/deploy.sh"; then
    ok "fakturist: предишният код отговаря."
  else
    warn "fakturist: откатът не тръгна — нужен е човек (cd $prev && docker compose logs app)."
    return 1
  fi
}

# ── 3й-пента) rotta — Docker Compose (db + app + worker); стъпките са в rotta/deploy/deploy.sh ──
# Кодовете са като на fakturist: 0 — жив; 3 — няма .env (машината не е настроена: пропуск, не провал);
# 4 — контейнерите са сменени, но Rotta не отговаря → откат на кода; друго — спрян преди смяната.
deploy_rotta() {
  local d="$SRC/rotta" rc=0
  [ -d "$d" ] || { warn "Няма rotta/ в архива — пропускам."; return; }
  [ -f "$d/deploy/deploy.sh" ] || { warn "rotta: няма deploy/deploy.sh в архива — пропускам."; return; }
  log "Разгръщам rotta (Docker Compose)…"
  # `|| rc=$?`, не голо извикване: под `set -e` ненулев изход тук би убил ЦЕЛИЯ autodeploy.
  bash "$d/deploy/deploy.sh" || rc=$?
  case "$rc" in
    0)
      install -d -m 700 "$(dirname "$ROTTA_LAST_GOOD")"
      printf '%s\n' "$(readlink -f "$d")" > "$ROTTA_LAST_GOOD.tmp" && mv -f "$ROTTA_LAST_GOOD.tmp" "$ROTTA_LAST_GOOD"
      rotta_indexnow   # търсачките — само към работещ release
      ;;
    3) warn "rotta: тази машина още не е настроена (няма .env) — пропускам, не е провал (rotta/deploy/setup-env.sh)." ;;
    4)
      deploy_failed=1
      if docker compose -f "$d/docker-compose.yml" logs --no-color --tail 300 app 2>/dev/null | grep -qE 'P3009|P3018'; then
        warn "rotta: миграцията на базата се провали — откат само на кода не помага. Бекъпът отпреди нея е в $ROTTA_SHARED/backups; нужен е човек: migrate resolve --rolled-back <миграцията> или възстановяване от дъмпа, после deploy.sh с ROTTA_SKIP_BACKUP=1."
      else
        rotta_rollback "$d" || true
      fi
      ;;
    *) deploy_failed=1; warn "rotta: деплоят спря преди смяната на контейнерите (код $rc) — работи предишният код." ;;
  esac
}

# IndexNow след зелен деплой (правилото на репото): ключът е rotta/web/public/indexnow-key.txt, приложението
# го сервира на /indexnow-key.txt и /<ключ>.txt (SPEC инв. 76); адресите — от sitemap.xml на живия сайт.
# Не е фатално. ROTTA_INDEXNOW=0 го спира (тестов домейн).
rotta_indexnow() {
  [ "${ROTTA_INDEXNOW:-1}" = "1" ] || return 0
  local keyfile="$SRC/rotta/web/public/indexnow-key.txt" key site
  site="https://${ROTTA_DOMAIN:-rotta.carbonstealth.eu}"
  [ -f "$keyfile" ] || { warn "rotta: няма web/public/indexnow-key.txt — пропускам IndexNow."; return 0; }
  command -v node >/dev/null 2>&1 || { warn "rotta: няма node на хоста — пропускам IndexNow."; return 0; }
  key="$(tr -d '[:space:]' < "$keyfile")"
  if ( cd "$SRC" && node tools/seo/indexnow.mjs "$site" --key-file "$keyfile" --key-location "$site/${key}.txt" ); then
    ok "rotta: IndexNow уведоми Bing/Yandex/Seznam/Naver/Yep."
  else
    warn "rotta: IndexNow подаването пропадна — не е фатално, минава при следващия деплой."
  fi
}

# Откат САМО на кода към последния release, който е отговорил (никога провалилият се), без нов дъмп.
rotta_rollback() {
  local failed prev="" cand
  failed="$(readlink -f "$1" || true)"
  cand="$(cat "$ROTTA_LAST_GOOD" 2>/dev/null || true)"
  if [ -n "$cand" ] && [ -f "$cand/deploy/deploy.sh" ] && [ "$(readlink -f "$cand" || true)" != "$failed" ]; then
    prev="$cand"
  fi
  if [ -z "$prev" ]; then
    warn "rotta: няма предишен работещ release за откат — нужен е човек (cd $1 && docker compose logs app)."
    return 1
  fi
  warn "rotta: връщам предишния код ($prev)…"
  if ROTTA_SKIP_BACKUP=1 bash "$prev/deploy/deploy.sh"; then
    ok "rotta: предишният код отговаря."
  else
    warn "rotta: откатът не тръгна — нужен е човек (cd $prev && docker compose logs app)."
    return 1
  fi
}

# ── 3й-кватер) semki — Docker Compose (db + app); стъпките са в semki/deploy/deploy.sh ──
# Кодовете са като на rilievi: 0 — жив; 3 — няма .env (машината не е настроена: пропуск, не провал);
# 4 — контейнерите са сменени, но Semki не отговаря → откат на кода; друго — спрян преди смяната.
deploy_semki() {
  local d="$SRC/semki" rc=0
  [ -d "$d" ] || { warn "Няма semki/ в архива — пропускам."; return; }
  [ -f "$d/deploy/deploy.sh" ] || { warn "semki: няма deploy/deploy.sh в архива — пропускам."; return; }
  log "Разгръщам semki (Docker Compose)…"
  # `|| rc=$?`, не голо извикване: под `set -e` ненулев изход тук би убил ЦЕЛИЯ autodeploy.
  bash "$d/deploy/deploy.sh" || rc=$?
  case "$rc" in
    0)
      install -d -m 700 "$(dirname "$SEMKI_LAST_GOOD")"
      printf '%s\n' "$(readlink -f "$d")" > "$SEMKI_LAST_GOOD.tmp" && mv -f "$SEMKI_LAST_GOOD.tmp" "$SEMKI_LAST_GOOD"
      ;;
    3) warn "semki: тази машина още не е настроена (няма .env) — пропускам, не е провал (semki/DEPLOY.md, т. 2)." ;;
    4)
      deploy_failed=1
      if docker compose -f "$d/docker-compose.yml" logs --no-color --tail 300 app 2>/dev/null | grep -qE 'P3009|P3018'; then
        warn "semki: миграцията на базата се провали — откат само на кода не помага. Бекъпът отпреди нея е в $SEMKI_SHARED/backups; процедурата — semki/DEPLOY.md, „Провалена миграция“."
      else
        semki_rollback "$d" || true
      fi
      ;;
    *) deploy_failed=1; warn "semki: деплоят спря преди смяната на контейнерите (код $rc) — работи предишният код." ;;
  esac
}

# Откат САМО на кода към последния release, който е отговорил (никога провалилият се). Без нов дъмп.
semki_rollback() {
  local failed prev="" cand
  failed="$(readlink -f "$1" || true)"
  cand="$(cat "$SEMKI_LAST_GOOD" 2>/dev/null || true)"
  if [ -n "$cand" ] && [ -f "$cand/deploy/deploy.sh" ] && [ "$(readlink -f "$cand" || true)" != "$failed" ]; then
    prev="$cand"
  fi
  if [ -z "$prev" ]; then
    warn "semki: няма предишен работещ release за откат — нужен е човек (cd $1 && docker compose logs app)."
    return 1
  fi
  warn "semki: връщам предишния код ($prev)…"
  if SEMKI_SKIP_BACKUP=1 bash "$prev/deploy/deploy.sh"; then
    ok "semki: предишният код отговаря."
  else
    warn "semki: откатът не тръгна — нужен е човек (cd $prev && docker compose logs app)."
    return 1
  fi
}

# ── 3н) erp-ascensori — Docker Compose ────────────────────────────────────────
deploy_erp_ascensori() {
  local d="$SRC/erp-ascensori"
  [ -d "$d" ] || { warn "Няма erp-ascensori/ в архива — пропускам."; return; }
  log "Разгръщам erp-ascensori (Docker Compose)…"

  # Тайните живеят на сървъра, не в архива — и на СТАБИЛЕН път.
  #
  # Преди .env се четеше САМО от `current`. Но първото разгръщане пада по
  # конструкция (APP_URL е още примерният), а при провал `current` не се мести —
  # тоест .env-ът, който човек редактира, остава в издание, което никой не чете.
  # Следващият пуск генерираше НОВИ тайни, падаше пак на APP_URL, и така в
  # кръг. Каноничният файл е `$SHARED_DIR/erp-ascensori/.env`: там се
  # редактира, оттам се пренася.
  local env_shared="$SHARED_DIR/erp-ascensori/.env"

  # Пълният пробег (без изричен PROJECTS) само ОБНОВЯВА инсталирано ERP. Сървър без .env и без
  # том на базата няма ERP — първата инсталация тук би паднала на APP_URL и би спряла `current`
  # за всички проекти. Том БЕЗ .env не е „няма ERP", а счупена инсталация — тя продължава надолу
  # и пада гласно (отказът за нови тайни върху стара база).
  if [ -z "${PROJECTS_IZRICHNI:-}" ] && [ ! -f "$env_shared" ] \
    && [ ! -f "$CURRENT_LINK/erp-ascensori/.env" ] && [ ! -f "$d/.env" ] \
    && ! docker volume inspect erp-ascensori_db-data >/dev/null 2>&1; then
    # skip_project: не проваля пробега и казва на fetch-deploy.sh да НЕ записва ref за ERP-то.
    skip_project erp-ascensori "не е инсталиран на този сървър; първа инсталация (изрично):" \
      "sudo REF=main PROJECTS=\"erp-ascensori\" bash /opt/few-few/current/deploy/fetch-deploy.sh"
    return
  fi

  carry_env erp-ascensori "$d"

  # Пръв деплой: генерирай тайните с продуктовия скрипт (идемпотентен, mode 600).
  # НЕ пускаме демо seed-а — той има публично известна парола. Първият MASTER се
  # създава изрично, с показана веднъж случайна парола.
  local primo=0
  if [ ! -f "$d/.env" ]; then
    # НОВИ ТАЙНИ ВЪРХУ СТАРА БАЗА СА ПО-ЛОШИ ОТ НИКАКВИ. Томът на базата помни
    # паролата от първото вдигане; нов AUDIT_HMAC_KEY прави всеки подпис в
    # одита невалиден, нов SESSION_SECRET — всички сесии. Ако томът е тук, а
    # .env-ът не е, липсва ФАЙЛ, не инсталация: отказваме и казваме къде да го
    # върне.
    if docker volume inspect erp-ascensori_db-data >/dev/null 2>&1; then
      warn "erp-ascensori: томът erp-ascensori_db-data съществува, но .env липсва."
      warn "  НЕ генерирам нови тайни (стара база + нова парола = паднал гестионал,"
      warn "  нов AUDIT_HMAC_KEY = невалидни подписи в одита). Върни .env в $env_shared."
      deploy_failed=1
      return
    fi
    primo=1
    warn "Няма erp-ascensori/.env — генерирам тайните."
    # ПРОВАЛЪТ ТУК Е ПРОВАЛ НА ЕДИН ПРОЕКТ, НЕ НА ДЕПЛОЯ.
    #
    # `setup-env.sh` излиза с 1 по КОНСТРУКЦИЯ при първо пускане (APP_URL е още
    # примерният — от него се печатат стикерите по уредбите). Под
    # `set -euo pipefail` необработеният ненулев изход прекратява ЦЕЛИЯ скрипт
    # ПРЕДИ стъпка 4: `current` не се пренасочва към новото издание. А всеки
    # пренос на тайни чете `$CURRENT_LINK/<проект>/.env` — тоест следващият
    # деплой генерира НОВИ тайни за всички проекти и сваля сесиите навсякъде.
    # И всичко това без нито един ред грешка от самия autodeploy.
    #
    # Генерираното се записва на стабилния път ДОРИ при провал: тайните вече са
    # попълнени, остава само APP_URL — и човекът трябва да го зададе във
    # файла, който следващият пуск ще прочете.
    local setup_ok=1
    ( cd "$d" && bash scripts/setup-env.sh ) || setup_ok=0
    [ -f "$d/.env" ] && install -D -m 600 "$d/.env" "$env_shared"
    if [ "$setup_ok" = "0" ]; then
      warn "erp-ascensori: настройката на средата не мина — задай APP_URL в $env_shared и пусни пак."
      deploy_failed=1
      return
    fi
    warn "Задай TRUSTED_PROXY_HOPS и BACKUP_AGE_RECIPIENT в $env_shared."
  fi

  # ОБНОВЕНАТА ИНСТАЛАЦИЯ ПОЛУЧАВА И НОВИТЕ КЛЮЧОВЕ. `setup-env.sh` само ДОБАВЯ липсващ ключ
  # (`riempi`) — зададена стойност не се пипа никога. Дотук се викаше само при първа инсталация
  # и CHIAVE_CIFRATURA (връзката с Rilievi) не стигна до работещото ERP (2.12.2026), макар
  # DEPLOY.md да го обещава. Провалът тук НЕ спира обновяването: функцията без ключа е
  # изключена, не счупена.
  # Прегледът на #582: скриптът дописва ключа ПРЕДИ проверките, които могат да паднат (примерен
  # APP_URL, еднакви ключове). При провал изданието се връща към СПОДЕЛЕНИЯ .env — иначе тръгва с
  # ключ, който следващият пуск не знае, ражда друг, и шифрованото с първия става нечетимо.
  # Примерната POSTGRES_PASSWORD („CAMBIAMI") скриптът сменя само във ФАЙЛА, не в базата —
  # тогава не го пускаме изобщо.
  if [ "$primo" = "0" ]; then
    if grep -q '^POSTGRES_PASSWORD="CAMBIAMI"' "$d/.env"; then
      warn "erp-ascensori: POSTGRES_PASSWORD е още примерната — setup-env.sh би я сменил само във файла, не в базата; не го пускам. Задай паролата на базата в $env_shared."
    elif ( cd "$d" && bash scripts/setup-env.sh ); then
      install -D -m 600 "$d/.env" "$env_shared"
    else
      [ -f "$env_shared" ] && install -m 600 "$env_shared" "$d/.env"
      warn "erp-ascensori: scripts/setup-env.sh не мина върху съществуващия .env — новите ключове не са добавени."
    fi
  fi
  chmod 600 "$d/.env" 2>/dev/null || true

  # БЕКЪПИТЕ ИЗЛИЗАТ ОТ ПАПКАТА НА ИЗДАНИЕТО.
  #
  # `docker-compose.yml` монтира `./backup`, тоест при този поток бекъпите се
  # пишат ВЪТРЕ в `/opt/few-few/releases/<час>/erp-ascensori/`. Прочистването
  # по-долу пази последните $KEEP_RELEASES издания — на шестото разгръщане
  # цялата история от дъмпове и архиви на файловете изчезва. Същият symlink
  # решава същия проблем при zabobovdol.
  local backups="$SHARED_DIR/erp-ascensori/backups"
  mkdir -p "$backups"
  chmod 700 "$backups"
  if [ -d "$d/backup" ] && [ ! -L "$d/backup" ]; then
    # Ако разгръщането е минало веднъж без symlink, пренасяме намереното.
    cp -an "$d/backup/." "$backups/" 2>/dev/null || true
    rm -rf "$d/backup"
  fi
  ln -sfnT "$backups" "$d/backup"
  ok "erp-ascensori/backup -> $backups"

  # ТОЧКА ЗА ВРЪЩАНЕ ПРЕДИ МИГРАЦИИТЕ. Те се прилагат при старта на новия
  # контейнер, а нощният дъмп може да е на 23 часа — миграция, която се провали
  # по средата или изтрие колона, без свеж дъмп значи загубен работен ден по
  # фискален регистър. Дъмпът се прави от ВЕЧЕ работещия `backup` контейнер:
  # той има `age`, паролата и същите добавки за RLS като нощния. Провален дъмп
  # спира ТОЗИ продукт — миграция без точка за връщане не се пуска.
  if ( cd "$d" && docker compose ps --status running --services 2>/dev/null | grep -qx backup ); then
    local pg_user pg_db
    pg_user="$(sed -n 's/^POSTGRES_USER=//p' "$d/.env" | head -1 | tr -d "\"'")"
    pg_db="$(sed -n 's/^POSTGRES_DB=//p' "$d/.env" | head -1 | tr -d "\"'")"
    # shellcheck disable=SC2016  # $F и $BACKUP_AGE_RECIPIENT са на контейнера
    if ( cd "$d" && docker compose exec -T -e U="$pg_user" -e D="${pg_db:-erp_ascensori}" backup sh -c '
          F=/backup/pre-deploy-$(date +%Y%m%d-%H%M%S).dump
          PGOPTIONS="-c app.tenant_id=*" pg_dump --enable-row-security -h db -U "$U" -d "$D" -Fc -f "$F" || { rm -f "$F"; exit 1; }
          if [ -n "$BACKUP_AGE_RECIPIENT" ]; then
            age -r "$BACKUP_AGE_RECIPIENT" -o "$F.age" "$F"; e=$?; rm -f "$F"; [ $e -eq 0 ] || exit 1
          fi
          find /backup -name "pre-deploy-*" -mtime +31 -delete
          exit 0' ); then
      ok "erp-ascensori: дъмп преди миграциите в $backups"
    else
      warn "erp-ascensori: дъмпът преди миграциите НЕ мина — не пускам новото издание."
      deploy_failed=1; return
    fi
  elif docker volume inspect erp-ascensori_db-data >/dev/null 2>&1; then
    # Базата СЪЩЕСТВУВА, а backup не върви (спрян стек, `apk add` в цикъл): миграции без точка за
    # връщане не се пускат — човек вдига backup, после деплой (прегледът на VPS-аджията, #558).
    warn "erp-ascensori: базата съществува, но backup контейнерът не върви — без дъмп не пускам миграции."
    warn "  cd $d && docker compose up -d backup && docker compose logs --tail=50 backup — после пусни пак."
    deploy_failed=1; return
  else
    warn "erp-ascensori: пръв деплой (няма база) — няма какво да се дъмпне преди миграциите."
  fi

  # Миграциите се прилагат от docker-entrypoint.sh при старта на контейнера.
  # `|| { …; return; }` НЕ е украса — същото правило като при zabobovdol: под
  # `set -euo pipefail` неуспешен билд без него убива ЦЕЛИЯ autodeploy и
  # следващите проекти в $PROJECTS остават неразгърнати. Провал на един
  # продукт е провал на ЕДИН продукт.
  ( cd "$d" && docker compose up -d --build ) || {
    warn "erp-ascensori: docker compose up не мина — виж 'docker compose logs' в $d."
    deploy_failed=1; return
  }

  if [ "$primo" = "1" ]; then
    warn "Първо разгръщане: създай MASTER акаунта с"
    warn "  cd $d && docker compose run --rm -e MASTER_EMAIL=<адрес> app node scripts/crea-master.mjs"
  fi

  # Портът е от APP_PORT в .env (както в compose), маркерът — тялото на /api/readyz.
  local port url
  port="$(sed -n 's/^APP_PORT=//p' "$d/.env" 2>/dev/null | head -1 | tr -dc '0-9' || true)"
  url="${ERP_HEALTH_URL:-http://127.0.0.1:${port:-3050}/api/readyz}"
  # health() вижда ~30 s, а entrypoint-ът пуска миграциите ПРЕДИ сървъра (start_period 40 s). Падне ли
  # сондата, първо се чака healthcheck-ът на контейнера да излезе от `starting` — иначе откатът би спрял
  # app по средата на `migrate deploy` (третият преглед на #558).
  if ! health "$url" "erp-ascensori" '"pronto":true'; then
    erp_wait_settled "$d"
    health "$url" "erp-ascensori" '"pronto":true' || { deploy_failed=1; erp_rollback "$d" || true; return; }
  fi

  # ГЕЙТ НА ИЗДАНИЕТО, НЕ НА ТРАФИКА. `pronto` казва само „пускай ли трафик"
  # (база + схема + ключове) — нарочно, за да не свали пълен диск целия
  # гестионал в цикъл от рестарти. Но ново издание НЯМА право да тръгне с
  # непримонтиран том (качените сертификати изчезват при следващото
  # пресъздаване на контейнера) или с неактивна RLS (втората линия на
  # изолацията между фирмите става украса). Това чете `rilascio`.
  #
  # Токенът минава през --config на стандартния вход, НЕ като аргумент:
  # аргументите се виждат в `ps` от всеки локален потребител.
  local token corpo
  token="$(sed -n 's/^HEALTH_TOKEN=//p' "$d/.env" 2>/dev/null | head -1 || true)"
  # `setup-env.sh` пише стойностите В КАВИЧКИ; Compose ги маха, sed — не.
  # С кавичките токенът никога не съвпадаше и изданието „не минаваше" винаги.
  token="${token%\"}"; token="${token#\"}"; token="${token%\'}"; token="${token#\'}"
  if [ -z "$token" ]; then
    # Fail-closed: непроверено издание (архив, RLS) не остава да обслужва (прегледът на #558).
    warn "erp-ascensori: няма HEALTH_TOKEN в $SHARED_DIR/erp-ascensori/.env — изданието не може да се провери (архив/RLS)."
    deploy_failed=1; erp_rollback "$d" || true; return
  fi
  # Here-string вместо printf | curl: стойността пак минава по stdin (не в `ps`), а deploy-check
  # (ред по ред) не го чете като печат на тайна в лога.
  # До 3 опита: временен таймаут не бива да води до откат (третият преглед на #558).
  local opit
  for opit in 1 2 3; do
    corpo="$(curl -fsS --max-time 5 --config - "$url" <<<"header = \"x-health-token: $token\"" || true)"
    case "$corpo" in *'"rilascio":true'*) break ;; esac
    [ "$opit" = 3 ] || sleep 5
  done
  case "$corpo" in
    *'"rilascio":true'*)
      ok "erp-ascensori: изданието минава (архив записваем, RLS активна, номерацията уникална)."
      # Целта на отката (prune_releases пази всеки $SHARED_DIR/*/last-good). Истинският път, без symlink.
      install -d -m 700 "$SHARED_DIR/erp-ascensori"
      printf '%s\n' "$(readlink -f "$d")" >"$SHARED_DIR/erp-ascensori/last-good.tmp" &&
        mv -f "$SHARED_DIR/erp-ascensori/last-good.tmp" "$SHARED_DIR/erp-ascensori/last-good"
      ;;
    *)
      warn "erp-ascensori: изданието НЕ минава."
      warn "  архив: том за прикачените файлове монтиран и записваем?"
      warn "  RLS:   ролята на приложението не бива да е суперпотребител."
      warn "  уникалност: приложени ли са миграциите (не \`db push\`)? Виж unicitaMotivo в /api/readyz."
      deploy_failed=1
      erp_rollback "$d" || true
      ;;
  esac
}

# Откат на ERP след провалена сонда или гейт на изданието (прегледът на #558). Целта е last-good —
# последното издание, минало гейта; никога провалилото се. Ако новото издание е приложило миграции,
# които last-good не познава, стар код върху нова схема НЕ се вдига: app и automatismi спират и се вика
# човек с пътя на дъмпа отпреди миграциите.
erp_rollback() {
  local d="$1" good nuove="" m
  good="$(head -n 1 "$SHARED_DIR/erp-ascensori/last-good" 2>/dev/null || true)"
  if [ -z "$good" ] || [ ! -f "$good/docker-compose.yml" ] || [ "$(readlink -f "$good")" = "$(readlink -f "$d")" ]; then
    warn "erp-ascensori: няма предишно издание, минало гейта — новото остава; нужен е човек (cd $d && docker compose logs app)."
    return 1
  fi
  for m in "$d"/prisma/migrations/*/; do
    [ -d "$m" ] || continue
    m="$(basename "$m")"
    [ -d "$good/prisma/migrations/$m" ] || nuove="$nuove $m"
  done
  if [ -n "$nuove" ]; then
    ( cd "$d" && docker compose stop app automatismi ) >/dev/null 2>&1 || true
    warn "erp-ascensori: новото издание е приложило миграции ($nuove ) — стар код върху нова схема не се вдига."
    warn "  app и automatismi са спрени; дъмпът отпреди миграциите: $SHARED_DIR/erp-ascensori/backups/pre-deploy-*. Нужен е човек (DEPLOY.md)."
    return 1
  fi
  warn "erp-ascensori: връщам предишното издание ($good)…"
  # Каноничната конфигурация е в $SHARED_DIR — копието в стария release може да е отпреди промяна
  # (BACKUP_AGE_RECIPIENT празен = некриптирани дъмпове).
  if [ -f "$SHARED_DIR/erp-ascensori/.env" ]; then
    install -m 600 "$SHARED_DIR/erp-ascensori/.env" "$good/.env"
  fi
  if ( cd "$good" && docker compose up -d --build ); then
    ok "erp-ascensori: предишното издание е вдигнато."
  else
    warn "erp-ascensori: откатът не тръгна — нужен е човек (cd $good && docker compose logs app)."
    return 1
  fi
}

# Чака healthcheck-ът на контейнера app да излезе от `starting` (миграциите в entrypoint-а), с таван
# ERP_SETTLE_WAIT секунди (по подразбиране 240 = start_period 40 s + 5 опита по 30 s и запас).
erp_wait_settled() {
  local d="$1" cid st waited=0 cap="${ERP_SETTLE_WAIT:-240}"
  cid="$( cd "$d" && docker compose ps -q app 2>/dev/null | head -n 1 )" || cid=""
  [ -n "$cid" ] || return 0
  while [ "$waited" -lt "$cap" ]; do
    st="$(docker inspect -f '{{.State.Health.Status}}' "$cid" 2>/dev/null || true)"
    [ "$st" = starting ] || return 0
    log "erp-ascensori: app още стартира (миграции?) — чакам…"
    sleep 5
    waited=$((waited + 5))
  done
}

# ── 3к) chatchat — Docker Compose (db + clamav + app); стъпките са в chatchat/deploy/deploy.sh ──
# Същите кодове като korpora: 0 — жив; 3 — няма .env (пропуск, не провал); 4 — контейнерите са сменени,
# но ChatChat не отговаря → откат; друго — спрян преди смяната на контейнерите (работещите не са пипани).
deploy_chatchat() {
  local d="$SRC/chatchat" rc=0
  [ -d "$d" ] || { warn "Няма chatchat/ в архива — пропускам."; return; }
  [ -f "$d/deploy/deploy.sh" ] || { warn "chatchat: няма deploy/deploy.sh в архива — пропускам."; return; }
  log "Разгръщам chatchat (Docker Compose)…"
  # `|| rc=$?`, не голо извикване: под `set -e` ненулев изход тук би убил ЦЕЛИЯ autodeploy.
  CHATCHAT_SHARED="$CHATCHAT_SHARED" CHATCHAT_LAST_GOOD="$CHATCHAT_LAST_GOOD" bash "$d/deploy/deploy.sh" || rc=$?
  case "$rc" in
    0)
      # Истинският път (без symlink-ове): с него чистенето в т. 4 разпознава release-а и не го трие.
      install -d -m 700 "$(dirname "$CHATCHAT_LAST_GOOD")"
      printf '%s\n' "$(readlink -f "$d")" > "$CHATCHAT_LAST_GOOD.tmp" && mv -f "$CHATCHAT_LAST_GOOD.tmp" "$CHATCHAT_LAST_GOOD"
      ;;
    3) warn "chatchat: тази машина още не е настроена (няма .env) — пропускам, не е провал." ;;
    4)
      deploy_failed=1
      if chatchat_migration_failed "$d"; then
        chatchat_migration_help
      else
        chatchat_rollback "$d" || true
      fi
      ;;
    *) deploy_failed=1; warn "chatchat: деплоят спря преди смяната на контейнерите (код $rc) — работи предишният код." ;;
  esac
}

# Провалена миграция личи по кода на Prisma в лога на app (P3018 при опита, P3009 при всеки следващ старт)
# — тогава откатът само на кода не помага: entrypoint-ът на стария release спира на същото.
chatchat_migration_failed() {
  docker compose -f "$1/docker-compose.yml" logs --no-color --tail 300 app 2>/dev/null | grep -qE 'P3009|P3018'
}

chatchat_migration_help() {
  local dump good
  # дъмпът е в шифрования том на базата, щом тя е там (chatchat/deploy/pgdata-encrypt.sh), иначе — в backups/
  dump="$(ls -1t "$CHATCHAT_SHARED/backups"/pre-deploy-*.sql.gz "$CHATCHAT_SHARED/pgdata/pre-deploy"/pre-deploy-*.sql.gz 2>/dev/null | head -n 1 || true)"
  good="$(head -n 1 "$CHATCHAT_LAST_GOOD" 2>/dev/null || true)"
  warn "chatchat: миграцията на базата се провали — откат само на кода не помага (старият код спира на P3009)."
  warn "chatchat: бекъпът отпреди миграцията: ${dump:-(няма — виж $CHATCHAT_SHARED/backups)}"
  warn "chatchat: нужен е човек — chatchat/DEPLOY.md, т. 7, от ${good:-папката на последния работещ release}:"
  warn "chatchat:   а) данните са цели (обичайното): migrate resolve --rolled-back <миграцията>;"
  warn "chatchat:   б) данните трябва да се върнат: възстановяване от бекъпа по-горе;"
  warn "chatchat:   после deploy.sh оттам с CHATCHAT_SKIP_BACKUP=1."
}

# Откат САМО на кода — като korpora_rollback: deploy.sh на последния release, който е отговорил, без нов
# дъмп (CHATCHAT_SKIP_BACKUP=1). Кандидат: CHATCHAT_LAST_GOOD; `current` само ако памет още няма. Никога
# провалилият се release. Допълнително: щом базата вече е на pgvector (маркерът от deploy.sh), release
# със стария образ (postgres:16-alpine, musl) НЕ се вдига автоматично — индексите по текст, построени
# наново под glibc, там пак биха били невалидни (DEPLOY.md, т. 11).
chatchat_rollback() {
  local failed prev="" cand
  failed="$(readlink -f "$1" || true)"
  if [ -f "$CHATCHAT_LAST_GOOD" ]; then
    cand="$(cat "$CHATCHAT_LAST_GOOD" 2>/dev/null || true)"
  else
    cand="$CURRENT_LINK/chatchat"
  fi
  if [ -n "$cand" ] && [ -f "$cand/deploy/deploy.sh" ] && [ "$(readlink -f "$cand" || true)" != "$failed" ]; then
    prev="$cand"
  fi
  if [ -z "$prev" ]; then
    warn "chatchat: няма предишен работещ release за откат — нужен е човек (cd $1 && docker compose logs app)."
    return 1
  fi
  # REINDEX е започнат, но не е минал (маркерът .pending от deploy.sh): част от индексите вече са под glibc —
  # никакъв автоматичен откат, следващият деплой или човек довършва REINDEX (прегледът на VPS-аджията, #556).
  if [ -f "$CHATCHAT_SHARED/.db-pgvector.pending" ]; then
    warn "chatchat: смяната на базата към pgvector спря преди края на REINDEX — НЕ връщам стар код автоматично."
    warn "chatchat: нужен е човек (chatchat/DEPLOY.md, т. 11; cd $1 && docker compose logs db)."
    return 1
  fi
  if [ -f "$CHATCHAT_SHARED/.db-pgvector" ] && ! grep -q 'pgvector/pgvector' "$prev/docker-compose.yml" 2>/dev/null; then
    warn "chatchat: предишният release ($prev) е отпреди pgvector, а базата вече е минала — НЕ го вдигам автоматично."
    warn "chatchat: нужен е човек (chatchat/DEPLOY.md, т. 11; cd $1 && docker compose logs app)."
    return 1
  fi
  warn "chatchat: връщам предишния код ($prev)…"
  if CHATCHAT_SHARED="$CHATCHAT_SHARED" CHATCHAT_LAST_GOOD="$CHATCHAT_LAST_GOOD" CHATCHAT_SKIP_BACKUP=1 bash "$prev/deploy/deploy.sh"; then
    ok "chatchat: предишният код отговаря."
  else
    warn "chatchat: откатът не тръгна — нужен е човек (cd $prev && docker compose logs app)."
    return 1
  fi
}

# ── 3л) chatchat-staging — staging на ChatChat; стъпките са в chatchat/deploy/staging.sh ───────────
# Кодовете: 0 — жив и оценката (evals/) е зелена; 4 — контейнерите на staging са сменени, но не отговаря →
# откат към last-good на staging; 5 — жив, но оценката е червена (нарушение на безопасността): провал БЕЗ
# откат — остава за преглед, last-good не се мести; 3 — не е настроен (пропуск); друго — спрян преди
# смяната. Продукцията (проект chatchat, CHATCHAT_SHARED, 4330) не се пипа в нито един от тях.
deploy_chatchat_staging() {
  local d="$SRC/chatchat" rc=0
  [ -d "$d" ] || { warn "Няма chatchat/ в архива — пропускам staging."; return; }
  [ -f "$d/deploy/staging.sh" ] || { warn "chatchat-staging: няма deploy/staging.sh в архива — пропускам."; return; }
  log "Разгръщам chatchat-staging (Docker Compose, проект chatchat-staging)…"
  # `|| rc=$?`, не голо извикване: под `set -e` ненулев изход тук би убил ЦЕЛИЯ autodeploy.
  CHATCHAT_STAGING_SHARED="$CHATCHAT_STAGING_SHARED" CHATCHAT_PROD_SHARED="$CHATCHAT_SHARED" \
    bash "$d/deploy/staging.sh" || rc=$?
  case "$rc" in
    0) ok "chatchat-staging: жив, оценката е зелена." ;;
    3) warn "chatchat-staging: не е настроен — пропускам, не е провал." ;;
    4)
      deploy_failed=1
      if chatchat_staging_migration_failed; then
        warn "chatchat-staging: миграцията се провали (P3018/P3009) — откат само на кода не помага."
        warn "chatchat-staging: данните са тестови; бекъпът отпреди миграцията е в $CHATCHAT_STAGING_SHARED/backups (chatchat/DEPLOY.md, „Staging“)."
      else
        chatchat_staging_rollback || true
      fi
      ;;
    5) deploy_failed=1; warn "chatchat-staging: оценката е червена — staging НЕ е годен за продукция (отчетът: $CHATCHAT_STAGING_SHARED/eval-runs)." ;;
    *) deploy_failed=1; warn "chatchat-staging: деплоят спря преди смяната на контейнерите (код $rc) — работи предишният staging." ;;
  esac
}

# Опитът е в работното копие, което staging.sh е записал (last-attempt); проектът е изричен.
chatchat_staging_migration_failed() {
  local attempt
  attempt="$(head -n 1 "$CHATCHAT_STAGING_SHARED/last-attempt" 2>/dev/null || true)"
  [ -n "$attempt" ] && [ -f "$attempt/docker-compose.yml" ] || return 1
  docker compose -p chatchat-staging -f "$attempt/docker-compose.yml" logs --no-color --tail 300 app 2>/dev/null | grep -qE 'P3009|P3018'
}

# Откат САМО на кода на staging: staging.sh от последното работно копие, минало оценката, на място (без
# ново копие), без нов дъмп и без нова оценка. Никога провалилият се опит; без last-good — вика човек.
chatchat_staging_rollback() {
  local prev="" attempt
  attempt="$(readlink -f "$(head -n 1 "$CHATCHAT_STAGING_SHARED/last-attempt" 2>/dev/null || true)" 2>/dev/null || true)"
  prev="$(head -n 1 "$CHATCHAT_STAGING_LAST_GOOD" 2>/dev/null || true)"
  if [ -z "$prev" ] || [ ! -f "$prev/deploy/staging.sh" ] || [ "$(readlink -f "$prev" || true)" = "$attempt" ]; then
    warn "chatchat-staging: няма предишен работещ staging за откат — нужен е човек (cd ${attempt:-$CHATCHAT_STAGING_SHARED/releases/…} && docker compose logs app)."
    return 1
  fi
  warn "chatchat-staging: връщам предишния код ($prev)…"
  if CHATCHAT_STAGING_SHARED="$CHATCHAT_STAGING_SHARED" CHATCHAT_PROD_SHARED="$CHATCHAT_SHARED" \
    CHATCHAT_SKIP_BACKUP=1 STAGING_SKIP_EVAL=1 bash "$prev/deploy/staging.sh"; then
    ok "chatchat-staging: предишният код отговаря."
  else
    warn "chatchat-staging: откатът не тръгна — нужен е човек (cd $prev && docker compose logs app)."
    return 1
  fi
}

# ── 3и) vps-dashboard — systemd (Node, нула runtime зависимости) ──────────────
# Панелът обслужва себе си (public/ статика + src/ API). Деплоят е rsync на кода +
# рестарт. Конфигът (/etc/vps-dashboard/config.json) и state (/var/lib/vps-dashboard)
# се ИЗКЛЮЧВАТ — живеят извън release-а и оцеляват. Ако конфигът липсва (пръв деплой),
# услугата няма да тръгне: пусни веднъж deploy/install.sh за да го създаде. Health +
# rollback като medqr/mastilko. is-active 401 брои за „жив" (ping иска сесия).
deploy_vpsdashboard() {
  local d="$SRC/vpsdash"
  [ -d "$d" ] || { warn "Няма vpsdash/ в архива — пропускам."; return; }
  log "Разгръщам vps-dashboard (systemd, Node, нула зависимости)…"
  command -v node >/dev/null || die "Липсва node — инсталирай Node.js ≥ 20."
  command -v rsync >/dev/null || { apt-get update -y && apt-get install -y rsync; }

  # Пръв деплой без конфиг: НЕ пускаме услугата да гърми в loop — install.sh я
  # вдига след като създаде тайните. Само разполагаме кода и предупреждаваме.
  if [ ! -f /etc/vps-dashboard/config.json ]; then
    warn "Няма /etc/vps-dashboard/config.json — това е пръв деплой."
    warn "Пусни веднъж: sudo bash $d/deploy/install.sh (създава конфиг + тайни + вдига услугата)."
    ( cd "$d" && bash deploy/install.sh </dev/null ) || warn "install.sh не мина автоматично — пусни го ръчно."
    health "$VPSDASH_HEALTH_URL" "vps-dashboard" \
      || [ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "$VPSDASH_HEALTH_URL" 2>/dev/null)" = "401" ] \
      || deploy_failed=1
    return
  fi

  # Бекъп на текущия код (конфигът и state са извън тази папка → непокътнати).
  [ -d "$VPSDASH_DIR" ] && cp -a "$VPSDASH_DIR" "${VPSDASH_DIR}.bak-$TS"
  mkdir -p "$VPSDASH_DIR"
  # `deploy/desktop/desktop.env` е ТАЙНА вътре в дървото на кода (живее до compose
  # файла) — `--delete` я трие при всеки деплой и панелът пак иска DESKTOP_PASSWORD.
  # Тихата регресия изглежда като пропусната стъпка от инсталацията.
  rsync -a --delete --exclude .state/ --exclude node_modules/ \
    --exclude deploy/desktop/desktop.env "$d"/ "$VPSDASH_DIR"/
  # systemd unit — самоинсталиращ се/обновяващ се при всеки деплой.
  install -m 644 "$VPSDASH_DIR/deploy/vps-dashboard.service" /etc/systemd/system/${VPSDASH_SERVICE}.service
  systemctl daemon-reload
  systemctl enable "$VPSDASH_SERVICE" >/dev/null 2>&1 || true

  # ── Самодеплой: панелът обновява САМИЯ СЕБЕ СИ ──────────────────────────────
  # Когато този скрипт е пуснат ОТ панела, той върви в cgroup-а на
  # vps-dashboard.service. `systemctl restart` праща SIGTERM на целия cgroup
  # (KillMode=control-group по подразбиране) → скриптът се самоубива тук и НИКОГА
  # не стига до health/rollback, до `current` symlink-а и до чистенето. Затова при
  # самодеплой рестартът се отлага в отделна преходна единица: скриптът довършва
  # цикъла, панелът се вдига след няколко секунди.
  if [ -n "${CSD_SELF_DEPLOY:-}" ] && command -v systemd-run >/dev/null; then
    # Синтактична проверка на новия код ПРЕДИ да рестартираме (евтин предпазител —
    # няма билд стъпка, но счупен файл не бива да сваля панела).
    if ! ( cd "$VPSDASH_DIR" && node --check server.js ); then
      deploy_failed=1
      warn "vps-dashboard: новият код не минава node --check — НЕ рестартирам. Старият панел остава жив."
      return
    fi
    systemd-run --quiet --on-active=5 --unit="csd-selfrestart-$TS" \
      systemctl restart "$VPSDASH_SERVICE" \
      && ok "vps-dashboard: рестартът е отложен с 5s (самодеплой) — панелът ще се вдигне сам." \
      || { deploy_failed=1; warn "vps-dashboard: не успях да отложа рестарта."; }
    return
  fi

  # Провал на рестарта решава пробата долу (тя води до отката) — иначе set -e
  # прекратява целия пробег ПРЕДИ отката.
  systemctl restart "$VPSDASH_SERVICE" || warn "vps-dashboard: restart върна грешка — решава пробата."
  sleep 2
  # /api/ping без сесия връща 401 → това е „жив". health() приема само 2xx/3xx,
  # затова третираме 401 отделно като успех.
  # 403 също е „жив", но САМО с нашия текст: при включен списък с адреси (allowIps)
  # пробата от 127.0.0.1 се отказва ПРЕДИ рутера. Без това всеки деплой на възел,
  # достъпен само за съседа, връщаше панела към предишния код — тихо, с „health
  # провал (403)". Текстът доказва, че отговаря НАШИЯТ нов процес, не нещо друго
  # на порта.
  local code body
  body="$(curl -s -w '\n%{http_code}' --max-time 5 "$VPSDASH_HEALTH_URL" 2>/dev/null || true)"
  code="${body##*$'\n'}"
  case "$code" in [0-9][0-9][0-9]) ;; *) code=000 ;; esac
  if [ "$code" = "403" ] && printf '%s' "$body" | grep -q 'Достъпът от този адрес не е разрешен'; then
    code="403 (allowIps)"
  fi
  # 401/200 се броят само с маркера на панела: иначе всяко приложение с вход на
  # този порт минава за „vps-dashboard е жив" (поука на Наблюдателя). Изисква се
  # САМО когато разгърнатият код го носи — връщане назад към release отпреди
  # маркера (1.18) иначе винаги би „паднало" и панелът не би се върнал никога.
  if grep -q "app: 'vps-dashboard'" "$VPSDASH_DIR/src/routes.js" 2>/dev/null; then
    case "$code" in
      401|200) printf '%s' "$body" | grep -q '"app":"vps-dashboard"' || code="$code (без маркера на панела — отговаря нещо друго)" ;;
    esac
  fi
  if [ "$code" = "401" ] || [ "$code" = "200" ] || [ "$code" = "403 (allowIps)" ]; then
    ok "vps-dashboard е жив ($VPSDASH_HEALTH_URL → $code)"
    rm -rf "${VPSDASH_DIR}.bak-$TS"
    ls -1dt "${VPSDASH_DIR}".bak-* 2>/dev/null | tail -n +3 | xargs -r rm -rf || true
  else
    deploy_failed=1
    warn "vps-dashboard health провал ($code) — връщам предишния код."
    systemctl stop "$VPSDASH_SERVICE" || true
    if [ -d "${VPSDASH_DIR}.bak-$TS" ]; then
      rsync -a --delete --exclude .state/ "${VPSDASH_DIR}.bak-$TS"/ "$VPSDASH_DIR"/ \
        && systemctl restart "$VPSDASH_SERVICE" \
        || warn "vps-dashboard: и откатът не тръгна — иска ръчна намеса (SSH)."
    fi
  fi
}

# ── 3h) adblock — ЧИСТ СТАТИЧЕН сайт зад Caddy (без билд/Node/база) ────────────
# Копира само трите обслужвани файла в /var/www/adblock и инсталира/обновява
# Caddy сайт-блока (adblock/server/Caddyfile → /etc/caddy/sites/adblock.caddy,
# import в главния Caddyfile). Валидира преди reload → нула downtime. Идемпотентно:
# повторно пускане само презаписва файловете и презарежда конфига. Няма тайни.

# IndexNow ключ на adblock (adblock/server/indexnow_key.txt) → www root на ДВА адреса с едно и също
# съдържание: /<key>.txt — keyLocation, който indexnow_ping подава след деплоя (схемата от
# спецификацията на IndexNow), и /indexnow-key.txt — адресът, който tools/seo/indexnow.mjs ползва по
# подразбиране (стандартът на репото). Без втория ръчният пинг подаваше keyLocation с 404 и
# търсачките отхвърлят такова подаване при проверката на ключа. Ключ извън [A-Za-z0-9-]{8,128}
# (форматът на IndexNow) не се публикува — името на файла идва от ключа, затова „../“ никога не
# става път. Слага INKEY за indexnow_ping; празен INKEY = без пинг.
adblock_indexnow_key() {
  local f="$1" www="$2" key
  INKEY=""
  [ -f "$f" ] || return 0
  key=$(tr -d '[:space:]' < "$f")
  if [[ ! "$key" =~ ^[A-Za-z0-9-]{8,128}$ ]]; then
    warn "adblock: $f не е валиден IndexNow ключ — не го публикувам и пропускам пинга."
    return 0
  fi
  printf '%s' "$key" > "$www/$key.txt"
  printf '%s' "$key" > "$www/indexnow-key.txt"
  INKEY="$key"
}

# Ежедневните филтри: генераторът, таймерът и подписването (deploy/adblock-filters/). Работното копие е в
# /opt/adblock-filters, не в release: таймерът тича и след като старите release-и се изчистят. Връща 0 само
# ако точно генерираният файл е публикуван с подпис; иначе deploy_adblock продължава по стария път.
# Услугата подписва с ключа по подразбиране; друг ключ се задава на ръка в /etc/default/adblock-filters.
adblock_live_filters() {
  local a="$SRC/adblock" u="$SRC/deploy/adblock-filters" app="${ADBLOCK_FILTERS_APP:-/opt/adblock-filters}" started=1 timer=1
  [ -d "$u" ] && [ -f "$a/tools/live_filters.mjs" ] || return 1
  command -v systemctl >/dev/null && command -v node >/dev/null || { warn "adblock: няма node или systemd на хоста — филтрите не се обновяват всеки ден."; return 1; }
  rm -rf "$app.new" || return 1
  mkdir -p "$app.new/tools" "$app.new/lib" "$app.new/scriptlets" "$app.new/server" "$app.new/rules" || return 1
  cp "$a/manifest.json" "$a/background.js" "$app.new/" || return 1
  cp "$a/tools/live_filters.mjs" "$app.new/tools/" || return 1
  cp "$a/lib/abp2dnr.js" "$app.new/lib/" || return 1
  cp "$a/scriptlets/policy.js" "$app.new/scriptlets/" || return 1
  cp "$a/server/filters.json" "$app.new/server/" || return 1
  cp "$a"/rules/*.json "$app.new/rules/" || return 1
  chown -R root:root "$app.new" || return 1
  chmod -R u=rwX,go=rX "$app.new" || return 1
  # спрян на ръка таймер (откатът в deploy/README.md) остава спрян и след следващия деплой
  if [ -f /etc/systemd/system/adblock-filters.timer ] && ! systemctl is-enabled --quiet adblock-filters.timer; then timer=0; fi
  install -m 755 "$u/publish.sh" /usr/local/sbin/adblock-filters-publish || return 1
  install -m 644 "$u/adblock-filters.service" /etc/systemd/system/adblock-filters.service || return 1
  install -m 644 "$u/adblock-filters.timer" /etc/systemd/system/adblock-filters.timer || return 1
  if [ ! -f /etc/default/adblock-filters ]; then printf 'ADBLOCK_WWW=%s\n' "$ADBLOCK_WWW" > /etc/default/adblock-filters || return 1; fi
  rm -rf "$app.old" || return 1
  if [ -d "$app" ]; then mv "$app" "$app.old" || return 1; fi
  mv "$app.new" "$app" || return 1
  rm -rf "$app.old"
  systemctl daemon-reload || return 1
  if [ "$timer" = 1 ]; then systemctl enable --now adblock-filters.timer >/dev/null 2>&1 || warn "adblock: adblock-filters.timer не тръгна"
  else warn "adblock: adblock-filters.timer е спрян на ръка — оставям го спрян; филтрите се обновяват само при деплой."; fi
  # restart, не start: ако таймерът тъкмо я е пуснал, start само би изчакал пуск със старите ръчни полета.
  systemctl restart adblock-filters.service || started=0
  # Истината е публикуваният файл: услугата е failed и когато листите не са се свалили, а ръчните полета са минали.
  if cmp -s /var/lib/adblock-filters/filters.json "$ADBLOCK_WWW/filters.json" \
     && node "$app/tools/live_filters.mjs" --check "$ADBLOCK_WWW/filters.json" --sig "$ADBLOCK_WWW/filters.json.sig"; then
    [ "$started" = 1 ] || warn "adblock: листите не се обновиха — journalctl -u adblock-filters -n 20"
    return 0
  fi
  journalctl -u adblock-filters -n 8 --no-pager 2>/dev/null | sed 's/^/    /' || true
  return 1
}
# Версията във filters.json (0, ако я няма).
adblock_filters_version() { local v; v="$(sed -n 's/^ *"version": *\([0-9][0-9]*\).*/\1/p' "$1" 2>/dev/null | head -n1 || true)"; echo "${v:-0}"; }

deploy_adblock() {
  local d="$SRC/adblock/server"
  [ -d "$d" ] || { warn "Няма adblock/server/ в архива — пропускам."; return; }
  log "Разгръщам adblock (статичен сайт зад Caddy)…"
  command -v rsync >/dev/null || { apt-get update -y && apt-get install -y rsync; }

  # 1) Обслужвани файлове → www root. Копираме избрани файлове (без README/конфиг),
  # затова не ползваме --delete: други файлове в root-а (ако има) остават непокътнати.
  mkdir -p "$ADBLOCK_WWW"
  # filters.json НЕ е тук: той се публикува ЗАЕДНО с подписа си (стъпка 1а).
  for f in index.html privacy.html support.html youtube-ad-blocker.html cookie-banner-blocker.html bye.html \
           status.html accessibility.html for-it-admins.html ublock-origin-alternative.html press.html how-we-measure.html test.html \
           permissions.html block-youtube-shorts.html pop-up-blocker.html malware-protection.html block-trackers.html manifest-v3-ad-blockers.html twitch-ad-blocker.html compare.html vs-ghostery.html vs-adguard.html vs-adblock-plus.html \
           robots.txt sitemap.xml llms.txt \
           og.png favicon-48.png apple-touch-icon.png icon-512.png shield-380.webp shield-96.webp popup-shot.webp; do
    [ -f "$d/$f" ] && rsync -a "$d/$f" "$ADBLOCK_WWW"/
  done
  # Езиковите страници (adblock/tools/site_lang.mjs): /<език>/index.html.
  for l in bg de it es fr pt-br; do
    [ -f "$d/$l/index.html" ] || continue
    mkdir -p "$ADBLOCK_WWW/$l"
    rsync -a "$d/$l/index.html" "$ADBLOCK_WWW/$l/"
    chmod 755 "$ADBLOCK_WWW/$l"; chmod 644 "$ADBLOCK_WWW/$l/index.html"
  done
  # server/img/: иконите на страниците (PNG маски — adblock/tools/ui_icons.mjs); страниците ги викат като /img/<име>.png
  if [ -d "$d/img" ]; then
    mkdir -p "$ADBLOCK_WWW/img"
    rsync -a --delete "$d/img/" "$ADBLOCK_WWW/img/"
    chmod 755 "$ADBLOCK_WWW/img"
    find "$ADBLOCK_WWW/img" -maxdepth 1 -type f -exec chmod 644 {} +
  fi
  # favicon.svg беше старото лого (заменено с бранд щита) — да не остане да виси.
  rm -f "$ADBLOCK_WWW/favicon.svg"
  # Точните текстове на вградените филтър-листи (по SHA-256 — THIRD_PARTY_NOTICES.txt ги сочи):
  # GPL/AGPL/MPL искат изходният вид да е достъпен, докато версията се разпространява. БЕЗ --delete:
  # текстовете на по-стари версии остават, имената са хешове и никога не се презаписват.
  if [ -d "$d/sources" ]; then
    mkdir -p "$ADBLOCK_WWW/sources"
    rsync -a "$d/sources/" "$ADBLOCK_WWW/sources/"
    chmod 755 "$ADBLOCK_WWW/sources"
    find "$ADBLOCK_WWW/sources" -maxdepth 1 -type f -exec chmod 644 {} +
  fi
  # /test: пробите на демонстрационната страница (server/test/*.js) — само собствени файлове
  if [ -d "$d/test" ]; then
    mkdir -p "$ADBLOCK_WWW/test"
    rsync -a --delete "$d/test/" "$ADBLOCK_WWW/test/"
    chmod 755 "$ADBLOCK_WWW/test"
    find "$ADBLOCK_WWW/test" -maxdepth 1 -type f -exec chmod 644 {} +
  fi
  # .well-known/ (security.txt и др.)
  if [ -d "$d/.well-known" ]; then
    mkdir -p "$ADBLOCK_WWW/.well-known"
    rsync -a "$d/.well-known/" "$ADBLOCK_WWW/.well-known/"
  fi
  # IndexNow ключ: двата адреса в www root (adblock_indexnow_key); слага INKEY за indexnow_ping.
  adblock_indexnow_key "$d/indexnow_key.txt" "$ADBLOCK_WWW"
  chmod 755 "$ADBLOCK_WWW"
  find "$ADBLOCK_WWW" -maxdepth 1 -type f -exec chmod 644 {} +
  # Собственик като другите статични пътища: caddy юзъра ако съществува, иначе root
  # (файловете и без това са world-readable — уеб сървърът ги чете).
  if id caddy >/dev/null 2>&1; then chown -R caddy:caddy "$ADBLOCK_WWW"; fi
  ok "adblock файлове → $ADBLOCK_WWW"

  # 1а) filters.json + Ed25519 подпис, публикувани като ДВОЙКА.
  # Разширението (Chrome 137+) ИЗИСКВА валиден подпис: липсващ .sig → „no
  # signature", стар .sig към нов filters.json → „bad signature" — и в двата случая
  # всички live ъпдейти се отхвърлят, включително аварийният стоп
  # (disableRequestFlags). Затова: подписваме в staging и публикуваме двойката
  # чак след успешен подпис; без ключ или при провал СТАРАТА (съвпадаща) двойка
  # остава на място. Ключът живее САМО на сървъра (adblock/server/README.md).
  # Обичайният път е услугата adblock-filters (домейните от листите + ръчните полета от репото, два пъти на ден);
  # файлът от репото се публикува направо само без нея и никога върху по-нова версия — разширенията помнят
  # последната видяна и отказват по-стара.
  local daily=1
  adblock_live_filters || { daily=0; deploy_failed=1; warn "adblock: ежедневните филтри НЕ работят — публикувам по стария път (само файла от репото)."; }
  if [ "$daily" = 1 ]; then
    ok "adblock: filters.json версия $(adblock_filters_version "$ADBLOCK_WWW/filters.json") е публикуван с подпис; обновява се два пъти на ден (adblock-filters.timer)"
  elif [ "$(adblock_filters_version "$ADBLOCK_WWW/filters.json")" -gt "$(adblock_filters_version "$d/filters.json")" ]; then
    warn "adblock: публикуваната версия $(adblock_filters_version "$ADBLOCK_WWW/filters.json") остава — файлът от репото е по-стар. Виж: journalctl -u adblock-filters -n 20"
  elif [ -f "$d/filters.json" ]; then
    local stage; stage="$(mktemp -d)"
    cp "$d/filters.json" "$stage/filters.json"
    if [ -f "$ADBLOCK_SIGNING_KEY" ] \
       && openssl pkeyutl -sign -inkey "$ADBLOCK_SIGNING_KEY" -rawin -in "$stage/filters.json" 2>/dev/null \
            | base64 -w0 > "$stage/filters.json.sig" \
       && [ -s "$stage/filters.json.sig" ]; then
      install -m 644 "$stage/filters.json.sig" "$ADBLOCK_WWW/filters.json.sig.new"
      install -m 644 "$stage/filters.json" "$ADBLOCK_WWW/filters.json.new"
      mv -f "$ADBLOCK_WWW/filters.json.new" "$ADBLOCK_WWW/filters.json"
      mv -f "$ADBLOCK_WWW/filters.json.sig.new" "$ADBLOCK_WWW/filters.json.sig"
      if id caddy >/dev/null 2>&1; then chown caddy:caddy "$ADBLOCK_WWW/filters.json" "$ADBLOCK_WWW/filters.json.sig"; fi
      ok "adblock: filters.json + filters.json.sig публикувани като подписана двойка"
    elif [ -f "$ADBLOCK_WWW/filters.json" ] && [ -f "$ADBLOCK_WWW/filters.json.sig" ] && cmp -s "$stage/filters.json" "$ADBLOCK_WWW/filters.json"; then
      # Същият текст → публикуваният подпис е за точно него: нищо за подписване, нищо не е счупено.
      ok "adblock: filters.json е непроменен — публикуваната подписана двойка остава вярна (без ключ този път)."
    elif [ -f "$ADBLOCK_WWW/filters.json" ] && [ -f "$ADBLOCK_WWW/filters.json.sig" ]; then
      warn "adblock: НЯМА подпис (ключ: $ADBLOCK_SIGNING_KEY) — оставям предишната подписана двойка filters.json/.sig; новият filters.json НЕ е публикуван."
      deploy_failed=1
    else
      install -m 644 "$stage/filters.json" "$ADBLOCK_WWW/filters.json"
      rm -f "$ADBLOCK_WWW/filters.json.sig"
      warn "adblock: НЯМА ключ за подпис ($ADBLOCK_SIGNING_KEY) — filters.json е публикуван НЕПОДПИСАН; Chrome 137+ ще отхвърля live ъпдейтите, докато не сложиш ключа и не деплойнеш пак."
      deploy_failed=1
    fi
    rm -rf "$stage"
  fi

  # 2) Уеб сървър. Предпочитаме Caddy (авто-TLS); на сървъри с Nginx (моделът на
  # останалите продукти тук) инсталираме Nginx vhost + certbot. Без нито един —
  # файловете остават на място с предупреждение (не чупим другите проекти).
  if ! command -v caddy >/dev/null && command -v nginx >/dev/null; then
    local nsite="/etc/nginx/sites-available/adblock.conf" nbak=""
    if [ -f "$nsite" ]; then nbak="${nsite}.bak-$TS"; cp -a "$nsite" "$nbak"; fi
    install -m 644 "$d/nginx.conf" "$nsite"
    ln -sf "$nsite" /etc/nginx/sites-enabled/adblock.conf
    if nginx -t >/dev/null 2>&1; then
      systemctl reload nginx 2>/dev/null || nginx -s reload
      ok "adblock: Nginx vhost инсталиран и презареден ($ADBLOCK_DOMAIN)."
      # TLS през certbot при ВСЕКИ деплой: нашият vhost темплейт е само HTTP и всеки деплой го
      # презаписва, затова SSL блокът трябва да се върне. Има ли вече сертификат — само
      # `certbot install` (без Let's Encrypt, без rate limits); иначе издаване.
      # ЗАСЯЧЕНО НА ЖИВО (25.10.2026): certbot падна, HTTP шаблонът остана сам и HTTPS изчезна —
      # Privacy/Support адресите от листинга и ъпдейтите на филтрите. Затова бекъпът с HTTPS се
      # пази до успешен certbot и се връща, ако той не мине; изходът на certbot вече се вижда.
      # Сървърът има ДВА акаунта при Let's Encrypt: без --account неинтерактивният certbot спира на
      # „Please choose an account“ (това беше причината на 25.10.2026). Акаунтът на сертификата е в
      # renewal конфига му.
      local tls_ok=0 clog="/var/log/few-few-certbot-adblock.log" acct=""
      acct="$(sed -n 's/^account *= *//p' "/etc/letsencrypt/renewal/$ADBLOCK_DOMAIN.conf" 2>/dev/null | head -n1 || true)"
      if command -v certbot >/dev/null; then
        if [ -s "/etc/letsencrypt/live/$ADBLOCK_DOMAIN/fullchain.pem" ]; then
          certbot install --nginx --cert-name "$ADBLOCK_DOMAIN" -n --redirect >"$clog" 2>&1 && tls_ok=1
        fi
        [ "$tls_ok" = 1 ] || { certbot --nginx -d "$ADBLOCK_DOMAIN" -n --agree-tos --redirect --keep-until-expiring \
          ${acct:+--account "$acct"} >>"$clog" 2>&1 && tls_ok=1; }
      fi
      if [ "$tls_ok" = 1 ]; then
        systemctl reload nginx 2>/dev/null || nginx -s reload
        ok "adblock: TLS активен (certbot върна SSL конфига)."
      else
        deploy_failed=1
        warn "adblock: certbot не успя — последните редове от $clog:"
        [ -f "$clog" ] && tail -n 8 "$clog" | sed 's/^/    /'
        if [ -n "$nbak" ] && grep -q "ssl_certificate" "$nbak"; then
          cp -a "$nbak" "$nsite"
          if nginx -t >/dev/null 2>&1; then
            systemctl reload nginx 2>/dev/null || nginx -s reload
            warn "adblock: върнах предишния vhost с HTTPS — новите файлове са в $ADBLOCK_WWW, само новите nginx правила чакат. Оправи certbot и деплойни пак."
          else
            warn "adblock: и предишният vhost не минава nginx -t — HTTPS остава изключен. Ръчно: certbot --nginx -d $ADBLOCK_DOMAIN"
          fi
        else
          warn "adblock: няма предишен vhost с HTTPS за връщане. Ръчно: certbot --nginx -d $ADBLOCK_DOMAIN"
        fi
      fi
      rm -f "$nbak"
    else
      deploy_failed=1
      warn "adblock: nginx -t провал — връщам стария vhost, НЕ презареждам."
      if [ -n "$nbak" ]; then mv -f "$nbak" "$nsite"; else rm -f "$nsite" /etc/nginx/sites-enabled/adblock.conf; fi
      return
    fi
    if curl -fsS -o /dev/null --max-time 5 "$ADBLOCK_HEALTH_URL"; then
      ok "adblock е жив ($ADBLOCK_HEALTH_URL)"
    else
      warn "adblock: публичният health още не минава ($ADBLOCK_HEALTH_URL) — провери DNS A запис към този VPS."
    fi
    indexnow_ping "${INKEY:-}"
    return
  fi
  if ! command -v caddy >/dev/null; then
    warn "adblock: няма нито caddy, нито nginx — файловете са в $ADBLOCK_WWW, но сайтът не е публикуван."
    return
  fi
  mkdir -p "$CADDY_SITES_DIR"
  local site="$CADDY_SITES_DIR/adblock.caddy"
  # Бекъп на текущия сайт-блок (ако има) за rollback при невалиден конфиг.
  [ -f "$site" ] && cp -a "$site" "${site}.bak-$TS"
  install -m 644 "$d/Caddyfile" "$site"
  # Увери се, че главният Caddyfile import-ва sites/ (идемпотентно). import е
  # относителен спрямо Caddyfile-а → sites/*.caddy = $CADDY_SITES_DIR/*.caddy.
  if [ -f "$CADDY_MAIN" ]; then
    grep -q 'import sites/\*' "$CADDY_MAIN" \
      || printf '\n# Сайт-блокове по подразбиране (adblock и др.)\nimport sites/*.caddy\n' >> "$CADDY_MAIN"
  else
    printf '# Главен Caddyfile\nimport sites/*.caddy\n' > "$CADDY_MAIN"
  fi

  # 3) Валидирай ПРЕДИ reload — невалиден конфиг не стига до живия Caddy.
  if ! caddy validate --config "$CADDY_MAIN" --adapter caddyfile >/dev/null 2>&1; then
    deploy_failed=1
    warn "adblock: caddy validate провал — връщам стария сайт-блок, НЕ презареждам."
    if [ -f "${site}.bak-$TS" ]; then mv -f "${site}.bak-$TS" "$site"; else rm -f "$site"; fi
    return
  fi
  rm -f "${site}.bak-$TS"

  # 4) Reload без downtime (graceful). Предпочитаме systemd, иначе caddy reload.
  if command -v systemctl >/dev/null && systemctl list-unit-files 2>/dev/null | grep -q "^${CADDY_SERVICE}.service"; then
    systemctl reload "$CADDY_SERVICE" || systemctl restart "$CADDY_SERVICE"
  else
    caddy reload --config "$CADDY_MAIN" --adapter caddyfile
  fi
  ok "adblock: Caddy сайт-блок инсталиран и презареден ($ADBLOCK_DOMAIN)."

  # 5) Health (best-effort): публичният HTTPS минава само след като DNS A/AAAA
  # сочи VPS-а и Caddy издаде TLS сертификат — това е РЪЧНА стъпка на собственика.
  # Затова провалът тук е предупреждение, не блокира деплоя на другите проекти.
  if curl -fsS -o /dev/null --max-time 5 "$ADBLOCK_HEALTH_URL"; then
    ok "adblock е жив ($ADBLOCK_HEALTH_URL)"
  else
    warn "adblock: публичният health още не минава ($ADBLOCK_HEALTH_URL). Файловете и Caddy конфигът са на място — провери DNS A/AAAA към VPS-а и TLS сертификата."
  fi
  indexnow_ping "${INKEY:-}"
}

# Проверка за живот. Трети аргумент (по избор) е низ, който ТРЯБВА да се среща в
# отговора — иначе „200" доказва само, че нещо слуша на този порт, а на споделена
# машина това може да е съвсем друго приложение (реален случай: ERP на 3100 даваше
# зелено за vizitka и rollback-ът никога не се задействаше).
health() {
  local url="$1" name="$2" expect="${3:-}" i out code body diag=""
  for i in 1 2 3 4 5 6 7 8 9 10; do
    if out="$(curl -fsS --max-time 5 -w '\n%{http_code}' "$url" 2>/dev/null)"; then
      code="${out##*$'\n'}"
      body="${out%$'\n'*}"
      if [ -z "$expect" ]; then ok "$name е жив ($url)"; return 0; fi
      case "$code" in
        2*)
          if printf '%s' "$body" | grep -q "$expect"; then ok "$name е жив ($url)"; return 0; fi
          diag="код $code без маркера „$expect“ — на порта отговаря ДРУГО приложение"
          ;;
        *)
          # Реален инцидент: приложението пренасочваше /healthz с 308 към https
          # (prod middleware пред маршрута), а `curl` без `-L` брои 3xx за успех.
          # Тялото е „Moved Permanently…“, маркера го няма → гейтът обявяваше
          # живото приложение за чуждо. 3xx НЕ е доказателство за живот.
          diag="код $code (пренасочване) — сондата не стига до самото приложение"
          ;;
      esac
    else
      diag=""
    fi
    sleep 3
  done
  # Присъдата е по КРАЯ на цикъла, не по първия отговор: докато новият процес
  # вдига, порта го държи старият код (той маркера няма) — падането на първия
  # мисматч обявяваше успешен деплой за провален.
  if [ -n "$diag" ]; then warn "$name: $diag ($url)"; else warn "$name НЕ отговаря на $url"; fi
  return 1
}

# IndexNow: уведомява Bing/Yandex/Seznam/Naver с един POST (api.indexnow.org
# ги разпраща). Ключът е публичен (hostнат като <key>.txt). Best-effort.
indexnow_ping() {
  local key="$1"; [ -n "$key" ] || return 0
  local base="https://$ADBLOCK_DOMAIN"
  local body='{"host":"'"$ADBLOCK_DOMAIN"'","key":"'"$key"'","keyLocation":"'"$base/$key.txt"'","urlList":["'"$base/"'","'"$base/youtube-ad-blocker"'","'"$base/cookie-banner-blocker"'","'"$base/support"'","'"$base/privacy"'","'"$base/status"'","'"$base/accessibility"'","'"$base/for-it-admins"'","'"$base/ublock-origin-alternative"'","'"$base/press"'","'"$base/how-we-measure"'","'"$base/test"'","'"$base/permissions"'","'"$base/block-youtube-shorts"'","'"$base/pop-up-blocker"'","'"$base/malware-protection"'","'"$base/block-trackers"'","'"$base/manifest-v3-ad-blockers"'","'"$base/twitch-ad-blocker"'","'"$base/compare"'","'"$base/vs-ghostery"'","'"$base/vs-adguard"'","'"$base/vs-adblock-plus"'","'"$base/bg/"'","'"$base/de/"'","'"$base/it/"'","'"$base/es/"'","'"$base/fr/"'","'"$base/pt-br/"'"]}'
  if curl -fsS -m 10 -H "Content-Type: application/json" -d "$body" https://api.indexnow.org/indexnow >/dev/null 2>&1; then
    ok "adblock: IndexNow уведоми Bing/Yandex/Seznam (submit)."
  else
    warn "adblock: IndexNow ping не мина (сайтът трябва да е публично достъпен с $key.txt)."
  fi
}

# Преди КОЙТО И ДА Е проект: огледай тайните на Supreme от `current` в shared.
# Този пробег може да е за друг продукт и след малко да премести `current` —
# редакция, направена в текущия release, не бива да остане назад в стар release.
# `|| true`: съхраняването на тайни никога не проваля деплой на друг продукт.
supreme_persist_env "$CURRENT_LINK/SupremeDiscordBot" || true

# ── 3g') fivem — Docker Compose ───────────────────────────────────────────────
# Продуктовата логика (бекъп → up → миграции → първоначално напълване) е в
# FiveM/scripts/deploy.sh, за да живее при продукта. Тук е само това, което е
# работа на оркестратора: пренасяне на .env, стабилен път за бекъпите и здраве.
# IndexNow след зелена здравна проба. ИЗПУСНАТА при сливането с main
# (пресглобих файла от три парчета и тази четвърта функция остана навън) —
# `deploy_fivem` я вика на пътя на УСПЕХА, а под `set -e` недефинирана функция
# е exit 127: деплоят умираше СЛЕД здравната проба, `current` не се местеше и
# старите releases не се чистеха. Хванато от червения екип, не от `bash -n`
# (той не лови липсваща функция). Затова и `command -v` спирач по-долу.
fivem_indexnow() {
  local keyfile="$SRC/FiveM/public/indexnow-key.txt"
  [ -f "$keyfile" ] || { warn "fivem: няма public/indexnow-key.txt — пропускам IndexNow."; return 0; }
  command -v node >/dev/null 2>&1 || { warn "fivem: няма node на хоста — пропускам IndexNow."; return 0; }
  if node "$SRC/tools/seo/indexnow.mjs" "https://$FIVEM_DOMAIN" --key-file "$keyfile" >/dev/null 2>&1; then
    ok "fivem: IndexNow уведоми Bing/Yandex/Seznam/Naver/Yep."
  else
    warn "fivem: IndexNow ping не мина (сайтът трябва да е публичен с /indexnow-key.txt)."
  fi
}

# Непразен BREVO_API_KEY в .env (без празните кавички, които readEnv брои за празни).
fivem_has_brevo_key() {
  [ -r "$1" ] || return 1
  grep -qE "^BREVO_API_KEY=[\"']?[^\"'[:space:]]" "$1" 2>/dev/null
}

deploy_fivem() {
  local d="$SRC/FiveM"
  [ -d "$d" ] || { warn "Няма FiveM/ в архива — пропускам."; return; }
  log "Разгръщам fivem (Docker Compose)…"

  # Тайните живеят на СТАБИЛЕН път извън releases и се симлинкват в release-а
  # (моделът на nexus). Държани в самата release папка, те се губеха при
  # прекъснат пробег: следващият генерираше НОВ `POSTGRES_PASSWORD` върху вече
  # инициализиран том, а Postgres игнорира паролата при непразен PGDATA —
  # `pg_isready` не се удостоверява, значи чакането светеше зелено и чак
  # миграцията падаше с auth грешка.
  mkdir -p "$FIVEM_STATE_DIR"
  chmod 700 "$FIVEM_STATE_DIR"

  # Еднократна миграция от стария модел: .env още в текущия release.
  if [ ! -f "$FIVEM_STATE_DIR/.env" ] && [ -f "$CURRENT_LINK/FiveM/.env" ] && [ ! -L "$CURRENT_LINK/FiveM/.env" ]; then
    cp -a "$CURRENT_LINK/FiveM/.env" "$FIVEM_STATE_DIR/.env"
    chmod 600 "$FIVEM_STATE_DIR/.env"
    ok "Преместих FiveM/.env в $FIVEM_STATE_DIR"
  fi

  # Пръв деплой: генерирай, каквото може да се генерира.
  if [ ! -f "$FIVEM_STATE_DIR/.env" ]; then
    warn "Няма FiveM/.env — генерирам с random тайни."
    local dbp adp hash
    # ВНИМАНИЕ: под `set -e` присвояване от командна замяна НАСЛЕДЯВА нейния
    # изход и убива скрипта — проверката на следващия ред е недостижима.
    # Затова всяко от тези присвоявания носи `|| true`.
    dbp="$(openssl rand -base64 32 | tr -dc 'A-Za-z0-9' || true)"
    adp="$(openssl rand -base64 24 | tr -dc 'A-Za-z0-9' || true)"
    [ -n "$dbp" ] && [ -n "$adp" ] || die "openssl не даде случайни стойности — спирам, вместо да пиша слаби тайни."

    # Хешът се смята с ЧИСТ node, не с `npx tsx`: на този етап образът още не е
    # строен, `node_modules` в release папката НЯМА, а `npx --yes` би дърпал от
    # мрежата насред деплой. Паролата минава през ОКОЛНАТА СРЕДА, не през
    # аргументи — argv се чете от всеки през `ps`.
    hash=""
    if command -v node >/dev/null 2>&1; then
      hash="$(ADM="$adp" node -e '
        const { randomBytes, scryptSync } = require("node:crypto");
        const salt = randomBytes(16).toString("hex");
        process.stdout.write(salt + ":" + scryptSync(process.env.ADM, salt, 64).toString("hex"));
      ' 2>/dev/null || true)"
    fi
    if [ -z "$hash" ]; then
      warn "Няма node на хоста — ADMIN_PASSWORD_HASH остава празен, панелът е ЗАТВОРЕН."
      warn "Генерирай го после с: cd $d && npm run admin:hash -- \"дълга парола\""
    fi

    # Файлът се създава ПРАЗЕН и с права 600 ПРЕДИ да влезе съдържание —
    # иначе стои 644 в прозореца между записа и `chmod`.
    install -m 600 /dev/null "$FIVEM_STATE_DIR/.env"
    cat > "$FIVEM_STATE_DIR/.env" <<EOF
POSTGRES_PASSWORD=${dbp}
DATABASE_URL=postgresql://fivem:${dbp}@db:5432/fivem
PUBLIC_BASE_URL=https://${FIVEM_DOMAIN}
ADMIN_PASSWORD_HASH=${hash}
TRUST_PROXY_IP_HEADER=x-real-ip
# Без BREVO_API_KEY уведомленията по чл. 16 и чл. 17 DSA НЕ тръгват —
# липсата се логва, но обещанието остава неизпълнено. Попълни го (Brevo → SMTP & API → API keys).
BREVO_API_KEY=
EMAIL_FROM=Thraex PVP <no-reply@${FIVEM_DOMAIN}>
# По избор — без тях съответната платформа просто се пропуска.
TWITCH_CLIENT_ID=
TWITCH_CLIENT_SECRET=
KICK_CLIENT_ID=
KICK_CLIENT_SECRET=
KICK_CATEGORY_ID=
YOUTUBE_API_KEY=
FIVEM_PING_TIMEOUT_MS=4000
FIVEM_PING_CONCURRENCY=6
EOF
    [ -n "$hash" ] && warn "Админ парола за FiveM: ${adp} — запиши я в password manager СЕГА, не се показва пак."
    warn "Попълни BREVO_API_KEY в $FIVEM_STATE_DIR/.env, иначе решенията по DSA не се изпращат."
  fi
  chmod 600 "$FIVEM_STATE_DIR/.env" 2>/dev/null || true
  # Имейлите минават през Brevo (собственикът, 25.11.2026). Новият код праща САМО през Brevo: без ключ
  # уведомленията по чл. 16/17 DSA спират ТИХО, а health остава зелен (преглед на PR #489). Затова без
  # BREVO_API_KEY FiveM НЕ се обновява — върви предишният release, който още праща писма, а политиката
  # му още назовава стария доставчик. Пръв деплой: .env току-що е създаден — попълни ключа и пусни пак.
  if ! fivem_has_brevo_key "$FIVEM_STATE_DIR/.env"; then
    skip_project fivem "няма BREVO_API_KEY в $FIVEM_STATE_DIR/.env. Добави ключа (Brevo → SMTP & API → API keys), потвърди подателя в Brevo и пусни пак. RESEND_API_KEY махни едва след като новият release праща писма."; return
  fi
  # `-T`: без него, ако `$d/.env` вече е ДИРЕКТОРИЯ, връзката се създава ВЪТРЕ
  # в нея (`.env/.env`) и приложението тръгва без тайни, без грешка.
  ln -sfnT "$FIVEM_STATE_DIR/.env" "$d/.env"

  # Бекъпите също са на стабилен път — иначе умират с прочистването на releases.
  mkdir -p "$FIVEM_STATE_DIR/backups"
  rm -rf "$d/backups"
  ln -sfnT "$FIVEM_STATE_DIR/backups" "$d/backups"
  ok "FiveM/.env и backups → $FIVEM_STATE_DIR"

  # ── Дневниците на nginx: подпапка + ротация, ИДЕМПОТЕНТНО при всеки деплой ──
  # Правният одит го извади: `/privacy` обявява 14 дни, а изпълнителят беше
  # ръчна стъпка в DEPLOY.md. По-лошо — откакто дневниците са в подпапка
  # (заради `duplicate log entry` с пакетния конфиг), глобът `/var/log/nginx/*.log`
  # НЕ ги хваща, значи без нашия файл срокът е БЕЗКРАЕН, не „твърде дълъг“.
  # Обявен срок по чл. 5, ал. 1, б. „д“ ОРЗД, който виси на памет, не е срок.
  # `install -d` като root СЛЕДВА симлинк и сменя собственика на целта
  # (CWE-59, възпроизведено от червения екип). Предусловието иска запис в
  # `/var/log/nginx` (root:root 755), тоест е далечно — но отказът струва един
  # ред, а тихият chown на чужда папка струва много повече.
  if [ -L /var/log/nginx/fivembulgaria ]; then
    warn "/var/log/nginx/fivembulgaria е СИМЛИНК — отказвам да пипам правата му; провери ръчно."
  else
    install -d -o www-data -g adm -m 0755 /var/log/nginx/fivembulgaria 2>/dev/null \
      || warn "не мога да създам /var/log/nginx/fivembulgaria — nginx няма да тръгне с новия конфиг."
  fi
  if [ -f "$d/deploy/logrotate.conf" ]; then
    install -m 0644 "$d/deploy/logrotate.conf" /etc/logrotate.d/fivembulgaria \
      || warn "не мога да инсталирам /etc/logrotate.d/fivembulgaria — 14-те дни НЕ са гарантирани."
    # `grep -c`, НЕ `grep -q`: с `-q` grep затваря рано, logrotate получава
    # SIGPIPE (141) и под `pipefail` условието е лъжливо ТОЧНО когато има дубъл.
    # Същият клас грешка вече ни спря деплоя веднъж (бекъп гардът).
    if command -v logrotate >/dev/null 2>&1; then
      local dups
      dups="$(logrotate -d /etc/logrotate.conf 2>&1 | grep -ci 'duplicate log entry' || true)"
      [ "${dups:-0}" -gt 0 ] \
        && warn "logrotate: два конфига се бият за един дневник (duplicate log entry) — обявените 14 дни не са гарантирани."
    fi
  fi

  # Гардът НЕ е стилов: под `set -e` провалът на този subshell прекратява ЦЕЛИЯ
  # autodeploy, тоест всеки продукт СЛЕД fivem остава неразгърнат — при това
  # мълчаливо, защото последното на екрана е нормален изход от предния продукт.
  # `scripts/deploy.sh` спира нарочно при празен бекъп, значи този път се минава
  # редовно, а не само при рядка авария.
  ( cd "$d" && bash scripts/deploy.sh ) || {
    warn "FiveM/scripts/deploy.sh се провали — продължавам с останалите продукти."
    deploy_failed=1
    return
  }
  if health "$FIVEM_HEALTH_URL" "fivem"; then
    # Директорията се мени при всяко откриване → sitemap-ът остарява бързо.
    fivem_indexnow
  else
    deploy_failed=1
  fi
}

# ── 3g'') linketto — Docker Compose ───────────────────────────────────────────
# Продуктовата логика е в linketto/scripts/deploy.sh (кодове: 0 жив · 2 спрян преди смяната ·
# 4 миграцията падна, работи старият код · 5 новият не отговаря). Тук: тайните на стабилен път,
# бекъпите и снимките извън releases, дневниците на nginx, таймерите, откатът и IndexNow.
linketto_indexnow() {
  [ "$LINKETTO_INDEXNOW" = "1" ] || return 0
  local keyfile="$SRC/linketto/public/indexnow-key.txt"
  [ -f "$keyfile" ] || { warn "linketto: няма public/indexnow-key.txt — пропускам IndexNow."; return 0; }
  command -v node >/dev/null 2>&1 || { warn "linketto: няма node на хоста — пропускам IndexNow."; return 0; }
  if node "$SRC/tools/seo/indexnow.mjs" "https://$LINKETTO_DOMAIN" --key-file "$keyfile" >/dev/null 2>&1; then
    ok "linketto: IndexNow уведоми Bing/Yandex/Seznam/Naver/Yep."
  else
    warn "linketto: IndexNow ping не мина (нормално преди DNS/TLS — сайтът трябва да е публичен с /indexnow-key.txt)."
  fi
}

# Таймерите от DEPLOY.md §9 (планове на всеки час, отчет дневно, сроковете дневно). Идемпотентно:
# всеки деплой презаписва скрипта и unit-ите от release-а. CRON_SECRET остава във файла с тайните.
linketto_install_cron() {
  local d="$1" t
  command -v systemctl >/dev/null 2>&1 || { warn "linketto: няма systemd — таймерите НЕ са инсталирани (cron §9 не върви)."; return 0; }
  [ -f "$d/deploy/linketto-cron.sh" ] || { warn "linketto: липсва deploy/linketto-cron.sh — таймерите НЕ са инсталирани."; return 0; }
  install -m 700 "$d/deploy/linketto-cron.sh" /usr/local/sbin/linketto-cron
  install -m 644 "$d/deploy/systemd/linketto-cron@.service" /etc/systemd/system/linketto-cron@.service
  # Пътят до тайните следва LINKETTO_STATE_DIR, ако е сменен.
  install -d -m 755 /etc/systemd/system/linketto-cron@.service.d
  # ReadWritePaths: единственото място, където cron пише — базата IP → държава
  # (отделна папка на root, монтирана :ro в контейнера; не data/, която е на app).
  install -d -m 755 -o root -g root "$LINKETTO_STATE_DIR/geoip"
  # И шифрованите дневни бекъпи (linketto-cron backup) — 700, само root.
  install -d -m 700 -o root -g root "$LINKETTO_STATE_DIR/backups/daily"
  printf '[Service]\nEnvironment=LINKETTO_ENV=%s/.env\nReadWritePaths=-%s/geoip\nReadWritePaths=-%s/backups/daily\n' \
    "$LINKETTO_STATE_DIR" "$LINKETTO_STATE_DIR" "$LINKETTO_STATE_DIR" \
    > /etc/systemd/system/linketto-cron@.service.d/env.conf
  for t in plans digest retention geoip backup; do
    install -m 644 "$d/deploy/systemd/linketto-cron-$t.timer" "/etc/systemd/system/linketto-cron-$t.timer"
  done
  systemctl daemon-reload >/dev/null 2>&1 \
    || { warn "linketto: systemctl daemon-reload не мина — таймерите НЕ са активни (cron §9 не върви)."; return 0; }
  local bad=0
  for t in plans digest retention geoip backup; do
    systemctl enable --now "linketto-cron-$t.timer" >/dev/null 2>&1 \
      || { bad=1; warn "linketto: linketto-cron-$t.timer не се активира — виж systemctl status linketto-cron-$t.timer"; }
  done
  [ "$bad" = "0" ] && ok "linketto: таймери активни (планове :17 всеки час · отчет 08:10 · срокове 03:40 · бекъп 02:50 · IP база месечно)."
  # Бекъпът е fail-closed: без age или без публичен ключ unit-ът пада всяка нощ (видимо в
  # `systemctl --failed`), вместо да пише нешифровани дъмпове.
  command -v age >/dev/null 2>&1 \
    || warn "linketto: няма age (apt-get install -y age) — дневният шифрован бекъп ще пада (DEPLOY.md §7, „Бекъпи“)."
  grep -qE '^BACKUP_AGE_RECIPIENTS=age1' "$LINKETTO_STATE_DIR/.env" \
    || warn "linketto: BACKUP_AGE_RECIPIENTS е празен — дневният бекъп ще пада, докато не сложиш ПУБЛИЧНИЯ age ключ (DEPLOY.md §7)."
  # Езикът по държава иска базата IP → държава — при първи деплой я сваляме веднага
  # (иначе чака таймера до 3-то число). Без нея сайтът работи, езикът пада към браузъра.
  if [ ! -s "$LINKETTO_STATE_DIR/geoip/dbip-country-lite.mmdb" ]; then
    if systemctl start linketto-cron@geoip.service >/dev/null 2>&1; then
      ok "linketto: базата IP → държава е свалена (езикът по държава работи)."
    else
      warn "linketto: базата IP → държава не се свали — виж journalctl -u linketto-cron@geoip (езикът засега е по браузъра)."
    fi
  fi
  return 0
}

# Откат САМО на кода към последния release, който е отговорил. Базата не се пипа — миграциите са
# адитивни, старият код работи с новата схема. Без нов дъмп (не гори слот от ротацията).
linketto_rollback() {
  local failed prev
  failed="$(readlink -f "$1" || true)"
  prev="$(cat "$LINKETTO_LAST_GOOD" 2>/dev/null || true)"
  if [ -z "$prev" ] || [ ! -f "$prev/docker-compose.yml" ] || [ "$(readlink -f "$prev" || true)" = "$failed" ]; then
    warn "linketto: няма предишен работещ release за откат — нужен е човек (cd $1 && docker compose logs app)."
    return 1
  fi
  warn "linketto: връщам предишния код ($prev)…"
  if ( cd "$prev" && LINKETTO_DATA_HOST="$LINKETTO_STATE_DIR/data" docker compose up -d --build app ) \
     && health "$LINKETTO_HEALTH_URL" "linketto (откат)" '"app":"linketto"'; then
    ok "linketto: предишният код отговаря."
  else
    warn "linketto: откатът не тръгна — нужен е човек (cd $prev && docker compose logs app)."
    return 1
  fi
}

deploy_linketto() {
  local d="$SRC/linketto" rc=0 k
  [ -d "$d" ] || { warn "Няма linketto/ в архива — пропускам."; return; }
  [ -f "$d/scripts/deploy.sh" ] || { warn "linketto: няма scripts/deploy.sh в архива — пропускам."; return; }
  log "Разгръщам linketto (Docker Compose)…"

  install -d -m 700 "$LINKETTO_STATE_DIR"

  # Пръв деплой: генерирай САМО генерируемите тайни. Ключовете на Revolut/Brevo/Gemini и
  # админ имейлите не се измислят — остават празни и се попълват ръчно (DEPLOY.md §7).
  if [ ! -f "$LINKETTO_STATE_DIR/.env" ]; then
    # Том без .env = загубени тайни, не пръв деплой: нова парола върху инициализиран PGDATA
    # Postgres я игнорира и всичко пада чак на миграцията. Спираме, вместо да генерираме.
    if command -v docker >/dev/null 2>&1 && docker volume ls -q 2>/dev/null | grep -qx 'linketto_db'; then
      warn "linketto: томът linketto_db съществува, а $LINKETTO_STATE_DIR/.env липсва — НЕ генерирам нови тайни."
      warn "  Върни .env от бекъп/предишен release (mode 600) и пусни деплоя пак."
      deploy_failed=1
      return
    fi
    warn "Няма $LINKETTO_STATE_DIR/.env — генерирам генерируемите тайни (пръв деплой)."
    local dbp cron
    # `|| true`: под `set -e` провал в командната замяна убива скрипта преди проверката.
    # hex — без / ? # %, които чупят DATABASE_URL.
    dbp="$(openssl rand -hex 24 || true)"
    cron="$(openssl rand -hex 32 || true)"
    [ "${#dbp}" -ge 32 ] && [ "${#cron}" -ge 24 ] \
      || { warn "linketto: openssl не даде случайни стойности — спирам, вместо да пиша слаби тайни."; deploy_failed=1; return; }
    # Празен файл с 600 ПРЕДИ съдържанието — иначе стои 644 в прозореца до chmod.
    install -m 600 /dev/null "$LINKETTO_STATE_DIR/.env"
    cat > "$LINKETTO_STATE_DIR/.env" <<EOF
# Linketto — тайни (mode 600). Генериран от deploy/autodeploy.sh. Пълен списък: linketto/DEPLOY.md §2.
# Собственикът на базата (миграции, бекъп). app НЕ я получава — той е с ролята linketto_app и
# APP_DB_PASSWORD (scripts/deploy.sh я генерира; DATABASE_URL на app се сглобява в docker-compose.yml).
POSTGRES_PASSWORD=${dbp}
# Само за откат към release отпреди ролите (неговият compose чете DATABASE_URL оттук); текущият
# docker-compose.yml го подменя с ролята на приложението.
DATABASE_URL=postgresql://linketto:${dbp}@db:5432/linketto
PUBLIC_BASE_URL=https://${LINKETTO_DOMAIN}
# Път В КОНТЕЙНЕРА; на хоста е ${LINKETTO_STATE_DIR}/data (извън releases).
DATA_DIR=/data
CRON_SECRET=${cron}
# Портът на хоста (127.0.0.1). 4340–4342 са заети на живия сървър (rilievi/semki/fakturist).
HTTP_PORT=4350
PROFILE_HOST=
# sandbox НАРОЧНО: production едва след зеления приемен тест (DEPLOY.md §8).
REVOLUT_ENV=sandbox
REVOLUT_SECRET_KEY=
REVOLUT_WEBHOOK_SECRET=
BREVO_API_KEY=
EMAIL_FROM=
ADMIN_EMAILS=
GEMINI_API_KEY=
GEMINI_MODEL=gemini-2.5-flash
# 1 само за ПЛАТЕН акаунт с DPA; празно = AI функциите са изключени (fail-closed).
GEMINI_PAID_TIER=
# ПУБЛИЧНИЯТ age ключ на собственика (age1…; няколко — със запетая) за дневния бекъп. Частният
# ключ НИКОГА не е на сървъра. Празно = бекъпът пада (fail-closed), DEPLOY.md §7 „Бекъпи“.
BACKUP_AGE_RECIPIENTS=
EOF
    ok "linketto: $LINKETTO_STATE_DIR/.env създаден (600)."
  fi
  chmod 600 "$LINKETTO_STATE_DIR/.env" 2>/dev/null || true
  # Главният ключ за шифрованите тайни (2FA секрети, ключове на доставчици) —
  # генерира се веднъж, ако липсва; НЕ се сменя после (загубен ключ = 2FA и
  # шифрованите настройки стават нечетими). Бекъпни .env извън сървъра.
  # Пазач (VPS-аджията/Стражата): празен ред SETTINGS_KEY="" е „липсващ“; ако
  # преди е имало ключ (отпечатък sha256 — не самият ключ), нов НЕ се генерира;
  # смяна е позволена само със стария в SETTINGS_KEY_OLD (ротация).
  local sk sk_old fp_file fp_cur fp_prev
  sk="$(sed -n 's/^SETTINGS_KEY=//p' "$LINKETTO_STATE_DIR/.env" | tail -1 | tr -d "\"' \r")"
  sk_old="$(sed -n 's/^SETTINGS_KEY_OLD=//p' "$LINKETTO_STATE_DIR/.env" | tail -1 | tr -d "\"' \r")"
  fp_file="$LINKETTO_STATE_DIR/settings-key.sha256"
  fp_prev="$(cat "$fp_file" 2>/dev/null || true)"
  if [ -z "$sk" ]; then
    if [ -n "$fp_prev" ]; then
      warn "linketto: SETTINGS_KEY липсва, а преди е имало ключ ($fp_file) — НЕ генерирам нов."
      warn "  Върни SETTINGS_KEY от копието на .env (иначе 2FA и шифрованите ключове стават нечетими)."
      deploy_failed=1
      return
    fi
    sk="$(openssl rand -base64 32 || true)"
    if [ "${#sk}" -ge 40 ]; then
      sed -i '/^SETTINGS_KEY=/d' "$LINKETTO_STATE_DIR/.env"
      printf '\n# Главен ключ за шифрованите тайни (2FA, ключове на доставчици). НЕ го сменяй; пази копие офлайн.\nSETTINGS_KEY=%s\n' "$sk" >> "$LINKETTO_STATE_DIR/.env"
      ok "linketto: SETTINGS_KEY е генериран (пази копие на .env офлайн)."
    else
      sk=""
      warn "linketto: openssl не даде SETTINGS_KEY — 2FA и шифрованите настройки остават изключени."
    fi
  fi
  if [ -n "$sk" ]; then
    fp_cur="$(printf '%s' "$sk" | sha256sum | cut -c1-64)"
    if [ -n "$fp_prev" ] && [ "$fp_prev" != "$fp_cur" ]; then
      if [ -n "$sk_old" ] && [ "$(printf '%s' "$sk_old" | sha256sum | cut -c1-64)" = "$fp_prev" ]; then
        ok "linketto: ротация на SETTINGS_KEY (старият е в SETTINGS_KEY_OLD — дръж го, докато всичко се прешифрова)."
      else
        warn "linketto: SETTINGS_KEY е сменен без стария в SETTINGS_KEY_OLD — шифрованите данни биха станали нечетими."
        warn "  Върни стария SETTINGS_KEY или го сложи в SETTINGS_KEY_OLD и пусни деплоя пак."
        deploy_failed=1
        return
      fi
    fi
    ( umask 077; printf '%s\n' "$fp_cur" > "$fp_file" )
  fi
  # Портът — от .env (същото чете docker-compose.yml); изричният LINKETTO_HEALTH_URL побеждава.
  local port
  port="$(sed -n 's/^HTTP_PORT=//p' "$LINKETTO_STATE_DIR/.env" 2>/dev/null | tail -1 | tr -dc '0-9' || true)"
  port="${port:-4350}"
  [ -n "$LINKETTO_HEALTH_URL" ] || LINKETTO_HEALTH_URL="http://127.0.0.1:${port}/api/health"
  # Празните ръчни ключове — напомняне при всеки деплой, докато не се попълнят (стойности не се печатат).
  for k in ADMIN_EMAILS BREVO_API_KEY EMAIL_FROM REVOLUT_SECRET_KEY REVOLUT_WEBHOOK_SECRET; do
    grep -qE "^${k}=.+" "$LINKETTO_STATE_DIR/.env" \
      || warn "linketto: $k е празен в $LINKETTO_STATE_DIR/.env — попълни го (DEPLOY.md §2)."
  done
  grep -qE '^GEMINI_PAID_TIER=1' "$LINKETTO_STATE_DIR/.env" \
    || warn "linketto: GEMINI_PAID_TIER не е 1 — AI функциите са изключени (само платен Gemini акаунт с DPA)."
  grep -qE '^REVOLUT_ENV=production' "$LINKETTO_STATE_DIR/.env" \
    || warn "linketto: REVOLUT_ENV не е production — плащанията са в Sandbox (нарочно до приемния тест, DEPLOY.md §8)."

  # `-T`: ако `$d/.env` е директория, без него връзката се създава ВЪТРЕ в нея.
  ln -sfnT "$LINKETTO_STATE_DIR/.env" "$d/.env"
  install -d -m 700 "$LINKETTO_STATE_DIR/backups"
  rm -rf "$d/backups"
  ln -sfnT "$LINKETTO_STATE_DIR/backups" "$d/backups"
  ok "linketto/.env и backups → $LINKETTO_STATE_DIR"

  # Дневниците на nginx: подпапка (без сблъсък с /etc/logrotate.d/nginx) + 7-дневна ротация.
  # Симлинк не се следва като root (CWE-59) — отказ и човек.
  if [ -L /var/log/nginx/linketto ]; then
    warn "/var/log/nginx/linketto е СИМЛИНК — отказвам да пипам правата му; провери ръчно."
  else
    install -d -o www-data -g adm -m 0755 /var/log/nginx/linketto 2>/dev/null \
      || warn "не мога да създам /var/log/nginx/linketto — nginx няма да тръгне с vhost-а на linketto."
  fi
  # Кешът на vhost-а (proxy_cache_path в linketto/deploy/nginx.conf): nginx прави само ПОСЛЕДНАТА
  # папка, не родителите — без /var/cache/nginx `nginx -t` пада. Същият пазач срещу симлинк.
  if [ -L /var/cache/nginx/linketto ]; then
    warn "/var/cache/nginx/linketto е СИМЛИНК — отказвам да пипам правата му; провери ръчно."
  else
    install -d -m 0755 /var/cache/nginx 2>/dev/null \
      && install -d -o www-data -g www-data -m 0700 /var/cache/nginx/linketto 2>/dev/null \
      || warn "не мога да създам /var/cache/nginx/linketto — nginx -t ще падне с vhost-а на linketto."
  fi
  if [ -f "$d/deploy/logrotate.conf" ]; then
    install -m 0644 "$d/deploy/logrotate.conf" /etc/logrotate.d/linketto \
      || warn "не мога да инсталирам /etc/logrotate.d/linketto — 7-те дни НЕ са гарантирани."
  fi

  # `|| rc=$?`: голо извикване под `set -e` би убило ЦЕЛИЯ autodeploy и продуктите след linketto.
  LINKETTO_DATA_HOST="$LINKETTO_STATE_DIR/data" LINKETTO_HEALTH_URL="$LINKETTO_HEALTH_URL" \
    bash "$d/scripts/deploy.sh" || rc=$?
  case "$rc" in
    0)
      if health "$LINKETTO_HEALTH_URL" "linketto" '"app":"linketto"'; then
        printf '%s\n' "$(readlink -f "$d")" > "$LINKETTO_LAST_GOOD.tmp" && mv -f "$LINKETTO_LAST_GOOD.tmp" "$LINKETTO_LAST_GOOD"
        linketto_install_cron "$d" || warn "linketto: таймерите не се инсталираха — виж по-горе."
        [ -e /etc/nginx/sites-enabled/linketto ] \
          || warn "linketto: няма /etc/nginx/sites-enabled/linketto — сайтът върви само на 127.0.0.1:${port} (linketto/DEPLOY.md §7)."
        linketto_indexnow
      else
        deploy_failed=1
        linketto_rollback "$d" || true
      fi
      ;;
    2) deploy_failed=1; warn "linketto: деплоят спря преди смяната на app — работи предишният код." ;;
    4)
      deploy_failed=1
      warn "linketto: миграцията падна — работи предишният код. Бекъпът отпреди нея е в $LINKETTO_STATE_DIR/backups;"
      warn "  процедурата — linketto/DEPLOY.md §7, „Провалена миграция“."
      ;;
    *) deploy_failed=1; warn "linketto: новият app не отговаря (код $rc)."; linketto_rollback "$d" || true ;;
  esac
}

# ── liftcon — сайт (статичен, Nginx) + приложение (Docker Compose: db + api); стъпките: liftcon/deploy/deploy.sh ──
# deploy.sh е идемпотентен и сам връща предишното състояние при провал (връзката current на сайта, Nginx
# конфига, образа на приложението); бекъп на базата и на снимките преди смяната. Първият път генерира
# тайните (.env, права 600) и пита в терминала за имейл и парола на администратора — пуска се от човек в SSH.
# Още не е в PROJECTS по подразбиране: първото пускане е изрично (PROJECTS="liftcon"), след DNS на liftcon.it.
deploy_liftcon() {
  local d="$SRC/liftcon" rc=0
  [ -d "$d" ] || { warn "Няма liftcon/ в архива — пропускам."; return; }
  [ -f "$d/deploy/deploy.sh" ] || { warn "liftcon: няма deploy/deploy.sh в архива — пропускам."; return; }
  log "Разгръщам liftcon (сайт + Docker Compose)…"
  # `|| rc=$?`, не голо извикване: под `set -e` ненулев изход тук би убил ЦЕЛИЯ autodeploy.
  DOMAIN="${LIFTCON_DOMAIN:-liftcon.it}" INDEXNOW="${LIFTCON_INDEXNOW:-1}" bash "$d/deploy/deploy.sh" || rc=$?
  if [ "$rc" -eq 0 ]; then
    ok "liftcon: жив — https://${LIFTCON_DOMAIN:-liftcon.it} (health 200: /, /health, /admin/login)."
  else
    deploy_failed=1
    warn "liftcon: деплоят спря (код $rc); deploy.sh е върнал предишното състояние. Логове: docker logs --tail 200 liftcon-api"
  fi
}

for p in $PROJECTS; do
  case "$p" in
    zabobovdol) deploy_zabobovdol ;;
    medqr)      deploy_medqr ;;
    vizitka)    deploy_vizitka ;;
    panev)      deploy_panev ;;
    ospedali)   deploy_ospedali ;;
    nexus)      deploy_nexus ;;
    mastilko)   deploy_mastilko ;;
    SupremeDiscordBot)    deploy_supreme ;;
    eternaltouch)         deploy_eternaltouch ;;
    piuma)      deploy_piuma ;;
    korpora)   deploy_korpora ;;
    chatchat)  deploy_chatchat ;;
    chatchat-staging) deploy_chatchat_staging ;;
    gaming|Gaming|aso) deploy_gaming ;;
    rilievi)    deploy_rilievi ;;
    fakturist)  deploy_fakturist ;;
    semki)      deploy_semki ;;
    adblock)    deploy_adblock ;;
    vpsdash|vps-dashboard|vpsdashboard) deploy_vpsdashboard ;;
    fivem|FiveM)          deploy_fivem ;;
    linketto)   deploy_linketto ;;
    liftcon)    deploy_liftcon ;;
    erp-ascensori) deploy_erp_ascensori ;;
    rotta)      deploy_rotta ;;
    *)          warn "Непознат проект: $p" ;;
  esac
done

# ── 3z) Самолечение на TLS сертификатите (всички продукти на машината) ───────────
# При всеки деплой (идемпотентно): cert-watch таймер + deploy hook за nginx. Без тях
# сертификатът на vizitka-bg.com изтече на 10.10.2026 — webroot подновяването падаше
# зад http→https пренасочването, а успешно подновен сертификат и без това не стигаше
# до nginx без reload. Подробно: deploy/cert-watch/cert-watch.sh. Не пипа сертификати
# сам — само инсталира; самото подновяване е работа на таймера.
install_cert_watch() {
  local cw="$SRC/deploy/cert-watch"
  [ -d "$cw" ] || return 0
  command -v certbot >/dev/null || return 0
  command -v systemctl >/dev/null || return 0
  # Под `install_cert_watch || warn` bash изключва set -e в цялото тяло — всяка стъпка сама връща
  # грешката, иначе провален install (пълен диск) пак би завършил с „активно“ (VPS-аджията, #550).
  install -m 755 "$cw/cert-watch.sh" /usr/local/sbin/cert-watch || return 1
  install -D -m 755 "$cw/reload-nginx.sh" /etc/letsencrypt/renewal-hooks/deploy/reload-nginx.sh || return 1
  install -m 644 "$cw/cert-watch.service" /etc/systemd/system/cert-watch.service || return 1
  install -m 644 "$cw/cert-watch.timer" /etc/systemd/system/cert-watch.timer || return 1
  systemctl daemon-reload || return 1
  systemctl enable --now cert-watch.timer >/dev/null 2>&1 || { warn "cert-watch.timer не тръгна"; return 1; }
  # Таймерът на самия certbot (от пакета) — ако по някаква причина е изключен.
  systemctl enable --now certbot.timer >/dev/null 2>&1 || true
  ok "cert-watch: ежедневно самолечение на сертификатите е активно"
}
install_cert_watch || warn "cert-watch не се инсталира — сертификатите се подновяват само от certbot.timer"

# ── 3я) Тайните на Supreme във ВСЕКИ release, преди `current` да се премести ──────
# След цикъла: ако пробегът деплойва Supreme, deploy_supreme вече е пренесъл и проверил
# файловете (тук нищо не се пипа); ако е за друг продукт — release-ът пак ги получава,
# защото бекъпът и репетицията на Supreme вървят от `current` (инцидент 17.12.2026).
supreme_env_into_release "$SRC/SupremeDiscordBot" || warn "Supreme: не пренесох всички .env в $SRC/SupremeDiscordBot — провери ги (бекъпът на Supreme върви от current)."

# ── 4) Маркирай текущия release + почисти старите ─────────────────────────────
# Само УСПЕШЕН пробег става `current`.
#
# Дотук symlink-ът се вдигаше безусловно: провалил се деплой пак ставаше
# „текущият", тоест следващият откат сочеше към счупеното, а човек, който гледа
# `current`, вижда версия, която никога не е тръгнала. (VPS-аджията, 07.08.2026)
# Само staging в пробега (PROJECTS="chatchat-staging", от main) → `current` остава: той сочи
# кода на продукцията, а оттам се вземат fetch-deploy.sh, тайните „от current“ и командите в DEPLOY.md.
only_staging=1
for p in $PROJECTS; do
  case "$p" in chatchat-staging) ;; *) only_staging=0 ;; esac
done
if [ "$deploy_failed" = "0" ] && [ "$only_staging" = "1" ]; then
  ok "Само staging — current остава: $(readlink -f "$CURRENT_LINK" 2>/dev/null || echo '(няма)')"
elif [ "$deploy_failed" = "0" ]; then
  ln -sfn "$SRC" "$CURRENT_LINK"
  ok "current → $SRC"
else
  warn "current НЕ е преместен — $SRC се разгърна с грешки."
  warn "Текущ: $(readlink -f "$CURRENT_LINK" 2>/dev/null || echo '(няма)')"
fi
# Пази последните KEEP_RELEASES, НО никога не трий този, който току-що разгърнахме
# (при rollback към стар release той може да е извън най-новите — иначе си трием
# кода изпод краката, точно докато current сочи натам).
# Пази ДВЕ неща, не едно: това, което току-що разгърнахме ($SRC), И това, което
# `current` реално сочи. При провал те се разминават — symlink-ът остава на
# стария release, а той може да е достатъчно назад, за да попадне под ножа. Тогава
# щяхме да изтрием кода, който в момента обслужва продукцията.
# (VPS-аджията, одит 07.08.2026)
# Третото: release-ът, към който сочи паметта на Korpora за последния работещ (KORPORA_LAST_GOOD).
# Без него няколко деплоя без korpora (PROJECTS="piuma") изтриваха целта на отката и той падаше към
# код, който никога не е разгръщан за Korpora. Същото за Rilievi (RILIEVI_LAST_GOOD): там е и
# docker-compose.yml, от който тече дневният бекъп. И за Фактурист (FAKTURIST_LAST_GOOD) и Semki (SEMKI_LAST_GOOD).
# Още една защита (инцидент 11.10.2026, zabobovdol 502): release-ите, от които контейнер МОНТИРА файлове.
# Compose стекът помни абсолютния път на release-а, от който е вдигнат последно (./nginx/*.conf,
# ./scripts). zabobovdol беше вдигнат от release на 18.09, следващите деплои пускаха само други
# продукти и prune изтри папката. При рестарт на контейнерите nginx (код 127, „not a directory“)
# и backup (код 2) не намериха файловете си → 502 за целия сайт. Затова всеки Mounts.Source под
# $RELEASES_DIR пази своя release. Docker недостъпен → изход 1 и prune не трие НИЩО (fail closed):
# по-добре малко повече диск, отколкото код, изтрит изпод жив контейнер.
release_mount_sources() {
  command -v docker >/dev/null 2>&1 || return 0
  local ids
  # timeout: увиснал демон не бива да задържа деплоя завинаги (провал → fail closed, нищо не се трие).
  ids="$(timeout 20 docker ps -aq 2>/dev/null)" || return 1
  [ -n "$ids" ] || return 0
  # shellcheck disable=SC2086
  timeout 30 docker inspect --format '{{range .Mounts}}{{.Source}}{{"\n"}}{{end}}' $ids 2>/dev/null || return 1
}

# Още една защита (23.10.2026): release, от който върви compose проект (етикетът working_dir — и на
# спрелите контейнери), дори без монтирани файлове оттам. Деплои без zabobovdol триеха папката
# изпод работещия стек; откатът и `docker compose` командите от DEPLOY.md сочат натам.
compose_workdirs() {
  command -v docker >/dev/null 2>&1 || return 0
  local ids
  ids="$(timeout 20 docker ps -aq 2>/dev/null)" || return 1
  [ -n "$ids" ] || return 0
  # shellcheck disable=SC2086 # ID-тата са едно-словни; разделянето е нарочно
  timeout 30 docker inspect --format '{{index .Config.Labels "com.docker.compose.project.working_dir"}}' $ids 2>/dev/null || return 1
}

# Преди триене: .env, който живее САМО в този release (няма го в shared и в никой друг release), се
# спасява в $SHARED_DIR/<продукт>/.env (600). На 11.10.2026 единственото копие на zabobovdol/.env
# беше в изтрития release — спаси ни само това, че стойностите още живееха в контейнерите.
# Никога не презаписва съществуващ shared файл. prune обхожда от най-стария към най-новия, затова
# спасеното е най-новото копие, а не някое застаряло. Обхват: <release>/<обвивка>/<продукт>/.env —
# плосък release (без обвивка) и вложени .env (напр. SupremeDiscordBot/backend) не се виждат;
# Supreme има свой стабилен дом (SUPREME_ENV_DIR).
rescue_release_env() {
  # rc трупа провалите: статусът на while е само този на последната итерация, а провал в средна
  # итерация (ENOSPC при пълен диск) иначе се губеше и release-ът се триеше с единственото копие.
  local old="${1%/}" envf proj shared other rc=0
  while IFS= read -r envf; do
    proj="$(basename "$(dirname "$envf")")"
    shared="$SHARED_DIR/$proj/.env"
    [ -f "$shared" ] && continue
    other="$(find "$RELEASES_DIR" -mindepth 4 -maxdepth 4 -path "*/$proj/.env" -type f ! -path "$old/*" -print -quit 2>/dev/null || true)"
    [ -n "$other" ] && continue
    if install -D -m 600 "$envf" "$shared"; then
      warn "Спасих $proj/.env от изтриван release → $shared"
    else
      warn "НЕ успях да спася $proj/.env от $old"; rc=1
    fi
  done < <(find "$old" -mindepth 3 -maxdepth 3 -path '*/*/.env' -type f 2>/dev/null)
  return "$rc"
}

prune_releases() {
  local keep_rel live_rel lg_rel lg_ril lg_fak lg_lnk lg_semki old old_real keep protected mounts m lg lg_any="" workdirs wd
  keep_rel="$(cd "$SRC" && pwd -P)"
  live_rel="$(readlink -f "$CURRENT_LINK" 2>/dev/null || true)"
  lg_rel="$(readlink -f "$(cat "$KORPORA_LAST_GOOD" 2>/dev/null || true)" 2>/dev/null || true)"
  lg_ril="$(readlink -f "$(cat "$RILIEVI_LAST_GOOD" 2>/dev/null || true)" 2>/dev/null || true)"
  lg_fak="$(readlink -f "$(cat "$FAKTURIST_LAST_GOOD" 2>/dev/null || true)" 2>/dev/null || true)"
  # Целта на отката на linketto: без нея деплоите на други продукти я изтриваха изпод отката.
  lg_lnk="$(readlink -f "$(cat "$LINKETTO_LAST_GOOD" 2>/dev/null || true)" 2>/dev/null || true)"
  lg_semki="$(readlink -f "$(cat "$SEMKI_LAST_GOOD" 2>/dev/null || true)" 2>/dev/null || true)"
  # Целта на отката на ВСЕКИ продукт със $SHARED_DIR/<продукт>/last-good — и на такъв, когото този
  # autodeploy.sh не познава (ChatChat, 11.10.2026: разгърнат от свой клон, после деплой на друг
  # продукт от main изтри папката, към която сочеха и откатът, и командите от DEPLOY.md).
  for lg in "${SHARED_DIR:-/opt/few-few/shared}"/*/last-good; do
    [ -f "$lg" ] || continue
    lg_any="$lg_any$(readlink -f "$(head -n 1 "$lg" 2>/dev/null || true)" 2>/dev/null || true)"$'\n'
  done
  if ! mounts="$(release_mount_sources)"; then
    warn "Docker не отговаря — не трия стари releases (не мога да видя кои монтират контейнерите)."
    return 0
  fi
  mounts="$(printf '%s\n' "$mounts" | grep -F "$RELEASES_DIR/" || true)"
  if ! workdirs="$(compose_workdirs)"; then
    warn "Docker не отговаря — не трия стари releases (не мога да видя кои compose проекти вървят оттам)."
    return 0
  fi
  # От най-стария към най-новия (tac) — виж rescue_release_env.
  while read -r old; do
    [ -n "$old" ] || continue
    old_real="$(cd "$old" 2>/dev/null && pwd -P || true)"
    [ -n "$old_real" ] || continue
    keep=0
    for protected in "$keep_rel" "$live_rel" "$lg_rel" "$lg_ril" "$lg_fak" "$lg_lnk" "$lg_semki"; do
      [ -n "$protected" ] || continue
      case "$protected" in
        "$old_real"|"$old_real"/*) keep=1 ;;
      esac
    done
    while IFS= read -r protected; do
      [ -n "$protected" ] || continue
      case "$protected" in
        "$old_real"|"$old_real"/*) keep=1 ;;
      esac
    done <<< "$lg_any"
    while IFS= read -r wd; do
      [ -n "$wd" ] || continue
      case "$wd" in
        "${old%/}"|"${old%/}"/*|"$old_real"|"$old_real"/*) keep=1 ;;
      esac
    done <<< "$workdirs"
    while IFS= read -r m; do
      [ -n "$m" ] || continue
      case "$m" in
        "${old%/}"/*|"$old_real"/*) keep=1 ;;
      esac
    done <<< "$mounts"
    if [ "$keep" = "1" ]; then
      [ -n "$mounts" ] && printf '%s\n' "$mounts" | grep -qF "${old%/}/" \
        && log "Пазя $(basename "${old%/}") — контейнер монтира файлове от него."
      continue
    fi
    rescue_release_env "$old" || { warn "Пазя $(basename "${old%/}") — .env не е спасен"; continue; }
    rm -rf "$old"
  done < <(ls -1dt "$RELEASES_DIR"/*/ 2>/dev/null | tail -n +$((KEEP_RELEASES + 1)) | tac)
}
prune_releases

if [ "${#SKIPPED[@]}" -gt 0 ]; then
  warn "Пропуснати (не са обновени — работи предишният им код):"
  for x in "${SKIPPED[@]}"; do warn "  · $x"; done
fi
SKIPPED_NOTE=""
if [ "${#SKIPPED[@]}" -gt 0 ]; then SKIPPED_NOTE=" · пропуснати: ${#SKIPPED[@]} (виж по-горе)"; fi
# Връщане назад → записът „коя версия върви“ получава комита на върнатия release (ref-ът остава: пазачът
# в fetch-deploy.sh гледа него). Пропуснат продукт не се пипа — той върви на предишния си код.
record_rollback_commit() {
  local sha p k f ref s refs="${REF_STATE_DIR:-/opt/few-few/shared/deploy-refs}"
  [ -n "${RELEASE_DIR:-}" ] || return 0
  sha="$(head -n 1 "$SRC/.commit" 2>/dev/null || true)"
  [[ "$sha" =~ ^[0-9a-f]{40}$ ]] || sha=""   # стар release без комит → „не знам“, не старата стойност
  for p in $PROJECTS; do
    for s in "${SKIPPED[@]}"; do [ "${s%% — *}" = "$p" ] && continue 2; done
    k="$(printf '%s' "$p" | tr 'A-Z' 'a-z')"
    case "$k" in aso) k=gaming ;; vps-dashboard|vpsdashboard) k=vpsdash ;; esac
    f="$refs/$k"
    [ -f "$f" ] || continue
    read -r ref _ < "$f" || true
    printf '%s %s %s\n' "$ref" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$sha" > "$f"
  done
}
if [ "$deploy_failed" = "0" ]; then
  record_rollback_commit
  ok "Деплой готов ($TS). Проекти: $PROJECTS${SKIPPED_NOTE}"
else
  die "Деплой завърши с грешки — виж изхода по-горе (направен е опит за rollback)."
fi
