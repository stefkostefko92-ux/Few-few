#!/usr/bin/env bash
# smoke.sh — доказва, че ПРОДУКТЪТ работи, не че контейнерът слуша.
#
# ЗАЩО СЪЩЕСТВУВА (одит, 07.08.2026): `autodeploy.sh` питаше ЕДИН URL за 200 и
# обявяваше деплоя за успешен. Точно тихите провали, които гонихме цял ден,
# минават покрай такава проверка: базата може да е мигрирана наполовина, ботът
# да е паднал, Stripe да няма цени, статичните файлове да липсват — а
# фронтендът пак връща 200.
#
# Всяка проверка тук е за нещо, което ВЕЧЕ се е чупило или е било близо до това.
# Изходен код 0 = продуктът работи; 1 = не пускай това пред клиенти.
#
# Употреба:
#   bash deploy/smoke.sh                        # локални портове по подразбиране
#   BASE=https://supremebot.carbonstealth.eu bash deploy/smoke.sh
# deploy-check: allow-no-errexit — диагностичен скрипт: всяка проверка трябва
# да се изпълни и докладва; `-e` би спрял на първата и би скрил останалите.
set -uo pipefail

BASE="${BASE:-http://127.0.0.1:8080}"
# Backend-ът и ботът са `expose`, НЕ `ports` — нарочно, само фронтендът има
# публични портове (виж docker-compose.yml). Значи `127.0.0.1:3000` от хоста
# НИКОГА не отговаря, а nginx проксира `/api` към `backend:3000`.
#
# Първата версия на този файл питаше директно портовете и обяви четири здрави
# неща за счупени при реален деплой. Проверката трябва да минава оттам, откъдето
# минава и клиентът. (Поправено 07.08.2026 след фалшива тревога в продукция.)
API="${API:-$BASE}"
# Директорията с docker-compose.yml — за проверката на бота, който няма публичен
# маршрут. Изведена от мястото на този скрипт.
COMPOSE_DIR="${COMPOSE_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"
TIMEOUT="${TIMEOUT:-10}"

pass=0; fail=0
ok()   { printf '  \033[32m✓\033[0m %s\n' "$1"; pass=$((pass+1)); }
bad()  { printf '  \033[31m✗\033[0m %s\n' "$1"; fail=$((fail+1)); }
note() { printf '  \033[33m·\033[0m %s\n' "$1"; }

# `curl -s -o /dev/null -w %{http_code}` не хвърля при 4xx/5xx — точно каквото
# искаме: интересува ни КОДЪТ, не дали curl е сърдит.
# `-w %{http_code}` вече печата „000" при провал на връзката, а curl излиза
# ненулево — старото `|| echo "000"` добавяше ВТОРО „000" и изходът беше „000000".
code() { curl -s -o /dev/null -w '%{http_code}' --max-time "$TIMEOUT" "$1" 2>/dev/null; }
body() { curl -s --max-time "$TIMEOUT" "$1" 2>/dev/null || echo ""; }
# До 22.10.2026 nginx на фронтенда имаше SPA fallback за ВСЕКИ адрес
# (`try_files … /index.html`): липсващ файл или страница връщаше 200 с
# index.html. Сега непознат адрес е истински 404 (SEO одит — „Soft 404“ в
# Search Console), а index.html получава само /dashboard…. Сверяваме и
# СЪДЪРЖАНИЕТО: пререндираната страница носи собствения си canonical, файлът —
# своя Content-Type / подпис (одит на VPS-аджията 25.09.2026).
ctype() { curl -s -o /dev/null -w '%{content_type}' --max-time "$TIMEOUT" "$1" 2>/dev/null; }
# Накъде пренасочва адресът (без да го следва); относителен Location излиза абсолютен.
redirect() { curl -s -o /dev/null -w '%{redirect_url}' --max-time "$TIMEOUT" "$1" 2>/dev/null; }
# Търсене в ВЕЧЕ изтеглен текст (here-string, без pipe). `curl … | grep -q` под
# `pipefail` лъжеше: grep -q излиза при първото съвпадение, curl/echo пише
# остатъка в затворения pipe → SIGPIPE → цялата проверка „пада“, макар
# страницата да е наред. Падаха случайни страници при всеки деплой (06.10.2026:
# /privacy „липсва“, а 18/18 директни заявки я връщат с canonical).
has()  { grep -q  -- "$2" <<<"$1"; }
hasi() { grep -qi -- "$2" <<<"$1"; }
prerendered() { has "$(body "$BASE$1")" "<link rel=\"canonical\" href=\"[^\"]*$1\""; }

echo "── Smoke: $BASE ──"

# ─── 1. Фронтендът отдава ПРИЛОЖЕНИЕТО, не празна обвивка ───────────────────
c=$(code "$BASE/")
if [ "$c" = "200" ]; then
  html="$(body "$BASE/")"
  if hasi "$html" '<div id="root"'; then ok "фронтендът отдава приложението"
  else bad "фронтендът връща 200, но без React корен — счупен билд?"; fi
  # Билдът пререндира 19 маршрута; липсата им значи, че prerender стъпката е
  # пропаднала тихо и SEO-то е нула.
  if prerendered /terms; then ok "статичните маршрути са пререндирани"
  else bad "/terms не носи собствения си canonical — prerender стъпката е пропаднала"; fi
  # Непознат адрес → 404, не 200 + началната страница („Soft 404“ за Google).
  c404=$(code "$BASE/cs-smoke-no-such-page-$$")
  if [ "$c404" = "404" ]; then ok "непознат адрес връща 404"
  else bad "непознат адрес върна $c404 (очаквам 404) — върнат ли е SPA fallback-ът в nginx.conf?"; fi
  # Приложението (зад вход) още получава SPA обвивката.
  cdash=$(code "$BASE/dashboard")
  if [ "$cdash" = "200" ]; then ok "/dashboard отдава приложението"
  else bad "/dashboard върна $cdash (очаквам 200)"; fi
else
  bad "фронтендът върна $c"
fi

# ─── 2. Backend-ът е ЖИВ И вижда базата ─────────────────────────────────────
h="$(body "$API/api/health")"
if has "$h" '"database":"up"'; then ok "backend + база"
else bad "backend/база: ${h:-без отговор}"; fi

# ─── 3. Съставното състояние (база + Redis + Discord gateway) ───────────────
# `/api/status/probe` е нарочно направен за машина: празно тяло, само код.
#
# ТЪРПЕНИЕ (реален деплой, 08.08.2026): деплоят ПРЕСЪЗДАВА контейнера на бота
# при промяна в кода му, а Discord gateway-ът се свързва секунди СЛЕД старта.
# Smoke-ът тичаше веднага и хващаше точно този прозорец: „компонент е паднал"
# + „ботът не е свързан" на напълно здрав деплой. Деплоят спря, `current` не
# мръдна, а 20 секунди по-късно всичко беше зелено. Проверка на стартиращо
# нещо БЕЗ прозорец за стартиране мери момента, не системата.
c=""
for _ in $(seq 1 12); do
  c=$(code "$API/api/status/probe")
  [ "$c" = "200" ] && break
  sleep 5
done
if [ "$c" = "200" ]; then ok "всички компоненти са здрави"
elif [ "$c" = "503" ]; then bad "компонент е паднал и след 60s изчакване — виж $API/api/status"
else bad "probe върна $c след 60s изчакване"; fi

# ─── 4. Ботът е свързан с Discord ───────────────────────────────────────────
# Ботът е вътрешен (`expose: 3001`) — само backend-ът го вика. Питаме го отвътре.
if command -v docker >/dev/null && [ -f "$COMPOSE_DIR/docker-compose.yml" ]; then
  # node fetch вместо wget: busybox wget при 503 НЕ печата тялото и излиза с
  # грешка — тоест „стартирам, gateway още не е свързан" (503 degraded) беше
  # неразличимо от „контейнерът е мъртъв". Node е гарантиран в образа на бота,
  # а fetch връща тялото при всеки код. Плюс същото търпение като пробата.
  bot_health() {
    (cd "$COMPOSE_DIR" && docker compose exec -T bot node -e \
      'fetch("http://127.0.0.1:3001/health").then((r)=>r.text()).then((t)=>console.log(t)).catch(()=>process.exit(1))' \
      2>/dev/null) || echo ""
  }
  b=""
  for _ in $(seq 1 12); do
    b="$(bot_health)"
    has "$b" '"gateway":"connected"' && break
    sleep 5
  done
  if has "$b" '"gateway":"connected"'; then
    ok "ботът е свързан с Discord"
    down=$(echo "$b" | grep -o '"down":[0-9]*' | head -1 | cut -d: -f2)
    [ "${down:-0}" != "0" ] && note "паднали бранд ботове: $down (чужди токени — не блокира деплоя)"
  elif has "$b" '"gateway"'; then
    bad "ботът е жив, но gateway не се свърза за 60s: $b"
  else
    bad "ботът не отговори за 60s — контейнерът не работи (docker compose logs bot)"
  fi
else
  note "проверката на бота е пропусната (няма docker/compose от тук)"
fi

# ─── 5. Автентикацията отхвърля НЕлогнат ────────────────────────────────────
# Ако това върне 200, значи гардът е паднал — по-лошо от счупен деплой.
c=$(code "$API/api/servers")
if [ "$c" = "401" ] || [ "$c" = "403" ]; then ok "защитените маршрути искат вход"
else bad "GET /api/servers върна $c за нелогнат — гардът е паднал"; fi

# ─── 6. Плащанията през Discord са КОНФИГУРИРАНИ (v3.3) ─────────────────────
# /api/billing/config е публичен и без тайни; провайдърът трябва да е discord
# (или both), а configured=true значи DISCORD_CLIENT_ID + двете SKU са налице.
#
# НИТО ЕДНО SKU = магазинът още не е отворен: съзнателно състояние → бележка, не
# провал (решение на собственика, 22.12.2026). Дотогава искаше флаг в командата, а
# деплой от vpsdash няма как да го подаде — здрава версия оставаше „провалена“ и
# `current` не мърдаше. Половин магазин, липсващо приложение или непозната форма
# на отговора са ГРЕШКА в настройката и спират деплоя.
# Тест: tools/vps/supreme-smoke-store.test.mjs
b=$(body "$API/api/billing/config")
if has "$b" '"provider":"discord"\|"provider":"both"'; then
  if has "$b" '"configured":true'; then ok "Discord магазинът е конфигуриран (SKU + client id)"
  elif ! has "$b" '"applicationId":"[0-9]'; then bad "DISCORD_CLIENT_ID липсва в backend/.env — магазинът няма приложение, а и входът с Discord не работи"
  elif has "$b" '"skuId":null' && ! has "$b" '"skuId":"'; then note "Discord магазинът още не е отворен (няма нито едно SKU) — продажби няма, всичко друго работи"
  # Изричен изход при половин магазин, докато второто SKU чака одобрение от Discord.
  elif [ "${SMOKE_ALLOW_BILLING_UNCONFIGURED:-0}" = "1" ]; then note "Discord магазинът е настроен наполовина — допуснато изрично със SMOKE_ALLOW_BILLING_UNCONFIGURED=1"
  else bad "Discord магазинът е настроен наполовина — трябват и DISCORD_SKU_PREMIUM, и DISCORD_SKU_WHITELABEL в backend/.env (виж docs/DISCORD_MONETIZATION.md §3)"; fi
elif has "$b" '"provider":"stripe"'; then note "BILLING_PROVIDER=stripe — продажбата е през Stripe (нарочно ли?)"
else bad "GET /api/billing/config не отговори с провайдър: $b"; fi
# Легаси Stripe: маршрутите трябва да живеят (заварени абонати), 503 = няма ключ.
c=$(code "$API/api/stripe/status/000000000000000000")
if [ "$c" = "401" ] || [ "$c" = "403" ] || [ "$c" = "404" ]; then ok "Stripe (легаси) маршрутите живеят"
elif [ "$c" = "503" ]; then note "Stripe не е конфигуриран — добре, ако няма заварени абонати"
else note "Stripe статус върна $c"; fi

# ─── 7. Правните страници се отдават ────────────────────────────────────────
# Импресум/условия недостъпни = правен проблем, не UX дребулия.
legal_ok=1
for p in /privacy /cookies /eula /accessibility; do
  prerendered "$p" || { bad "$p не се отдава като собствена страница"; legal_ok=0; }
done
[ "$legal_ok" = "1" ] && ok "правните страници се отдават"

# ─── 8. SEO артефактите са на място ─────────────────────────────────────────
seo_ok=1
hasi "$(body "$BASE/robots.txt")" '^User-agent:' || { bad "/robots.txt липсва (SPA fallback)"; seo_ok=0; }
has "$(body "$BASE/sitemap.xml")" '<urlset' || { bad "/sitemap.xml липсва (SPA fallback)"; seo_ok=0; }
has "$(body "$BASE/llms.txt")" '^# Supreme Bot' || { bad "/llms.txt липсва (SPA fallback)"; seo_ok=0; }
[ "$seo_ok" = "1" ] && ok "robots/sitemap/llms са на място"

# ─── 9. Играта (v50): картинките на спътниците и страницата ѝ се отдават ─────
# Discord embed-ите сочат $FRONTEND_URL/game/companions/<id>-<stage>.jpg — ако
# nginx не ги отдава (липсваща public/ папка в билда), всяка поява е без
# картинка, а никой тест в CI не гледа живия сървър. Проверяваме един файл от
# каталога (lime-blip е първият common) и SEO страницата на функцията.
t=$(ctype "$BASE/game/companions/lime-blip-1.jpg")
case "$t" in
  image/jpeg*) ok "картинките на спътниците се отдават" ;;
  *) bad "/game/companions/lime-blip-1.jpg върна „${t:-нищо}“, не image/jpeg — embed-ите на играта са без картинки (public/game липсва в билда?)" ;;
esac
if prerendered /features/discord-leveling-game; then ok "страницата на играта е пререндирана"
else bad "/features/discord-leveling-game не е пререндирана (SPA fallback)"; fi

# ─── 10. /support пренасочва (v56) ──────────────────────────────────────────
# Бутонът „Поддръжка“ на бота, таблото и сайтът сочат към /support; backend-ът го
# пренасочва към поканата, зададена от главния акаунт в конзолата. 200 тук значи,
# че nginx не е стигнал до backend-а и човекът вижда SPA-то с „страницата не е
# намерена“ — точно дефектът, заради който адресът беше 404 на живо.
c=$(code "$BASE/support")
loc=$(redirect "$BASE/support")
if [ "$c" = "302" ]; then
  case "$loc" in
    https://discord.gg/*) ok "/support води към поканата за поддръжка" ;;
    */docs) ok "/support пренасочва"; note "покана за поддръжка още НЕ е зададена — /support води към ръководствата (конзола → System → Support server invite)" ;;
    *) bad "/support пренасочва към неочакван адрес: ${loc:-празно}" ;;
  esac
else
  bad "/support върна $c, не 302 — бутонът „Поддръжка“ на бота води в нищото (липсва location = /support в nginx?)"
fi

echo
if [ "$fail" -eq 0 ]; then
  printf '\033[32m✓ Smoke мина: %d проверки\033[0m\n' "$pass"
  exit 0
fi
printf '\033[31m✗ Smoke падна: %d от %d\033[0m — НЕ пускай това пред клиенти.\n' "$fail" "$((pass+fail))"
exit 1
