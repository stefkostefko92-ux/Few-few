#!/bin/bash
# BotPanel — Production Deploy Script
set -e

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

echo -e "${BLUE}═══════════════════════════════════════════════════${NC}"
echo -e "${BLUE}  BotPanel — Production Deploy${NC}"
echo -e "${BLUE}═══════════════════════════════════════════════════${NC}"

# ─── 1. Verify .env files exist and are filled in ────────────────────────────
echo -e "\n${YELLOW}[1/4] Checking .env files...${NC}"
MISSING=0
for f in backend/.env bot/.env frontend/.env .env; do
  if [ ! -f "$f" ]; then
    echo -e "${RED}  ✗ Missing: $f${NC}"
    MISSING=1
  else
    echo -e "${GREEN}  ✓ Found: $f${NC}"
  fi
done
if [ "$MISSING" -eq 1 ]; then
  echo -e "${RED}Create all missing .env files from .env.example before deploying.${NC}"
  echo "  cp backend/.env.example backend/.env"
  echo "  cp bot/.env.example     bot/.env"
  echo "  cp frontend/.env.example frontend/.env"
  echo "  cp .env.example          .env"
  exit 1
fi

# Critical value checks
if grep -q "PASTE_64_HEX_CHARS_HERE\|CHANGE_THIS" backend/.env 2>/dev/null; then
  echo -e "${RED}ERROR: Placeholder values still present in backend/.env${NC}"
  echo "       Fill in ENCRYPTION_KEY, SESSION_SECRET, API_SECRET, Discord OAuth keys"
  exit 1
fi
if grep -q "YOUR_DISCORD_BOT_TOKEN\|CHANGE_THIS" bot/.env 2>/dev/null; then
  echo -e "${RED}ERROR: Placeholder values still present in bot/.env${NC}"
  exit 1
fi
# frontend/.env is baked into the production bundle at build time — a leftover
# placeholder ships silently as broken invite links and as a fake data controller
# ("YourCompanyName", legal@yourdomain.com) in the legal pages. Case-insensitive:
# the old pattern missed "yourdomain" (readiness audit 14.12.2026). The build itself
# refuses these too (frontend/scripts/env-guard.mjs).
if grep -qi "YOUR_DISCORD_CLIENT_ID\|YOUR_DOMAIN\|yourdomain\|YourCompanyName" frontend/.env 2>/dev/null; then
  echo -e "${RED}ERROR: Placeholder values still present in frontend/.env${NC}"
  exit 1
fi
if grep -q "CHANGE_THIS" .env 2>/dev/null; then
  echo -e "${RED}ERROR: Placeholder database password still present in .env${NC}"
  exit 1
fi
# 3.18.0 (VP1): ENCRYPTION_KEY вече запечатва текста на тикетите и кандидатурите — без валиден ключ
# подаването на кандидатура връща 500. Форматът в .env.example е в кавички (ENCRYPTION_KEY="…");
# приемаме и без кавички. При повторен ред docker env_file взима последния — проверяваме него.
# Стойността не се печата никъде (grep -q).
if ! grep -E '^ENCRYPTION_KEY=' backend/.env 2>/dev/null | tail -n 1 \
     | grep -qE "^ENCRYPTION_KEY=(\"[0-9a-fA-F]{64}\"|'[0-9a-fA-F]{64}'|[0-9a-fA-F]{64})[[:space:]]*\$"; then
  echo -e "${RED}ERROR: ENCRYPTION_KEY в backend/.env липсва или не е точно 64 hex знака${NC}"
  echo "       Ключът на живия сървър НЕ се генерира наново — без стария шифрованите данни са загубени"
  echo "       (виж deploy/BACKUP.md, раздел за ENCRYPTION_KEY). Нов ключ само при първа инсталация: openssl rand -hex 32"
  exit 1
fi
echo -e "${GREEN}  ✓ No placeholder values found${NC}"

# ─── 2. Build and start ──────────────────────────────────────────────────────
echo -e "\n${YELLOW}[2/4] Building and starting Docker services...${NC}"
# Свежи базови образи (23.10.2026). `up -d --build` НЕ тегли по-нов
# postgres/redis и билдва върху КЕШИРАНИТЕ node/nginx — сървърът оставаше на
# образите от първия деплой и пропускаше корекциите по сигурността в Alpine,
# Postgres и Redis. Мек опит: без мрежа деплоят върви със заредените образи и
# го казва — не пада заради Docker Hub.
if docker compose pull --quiet postgres redis; then
  echo -e "${GREEN}  ✓ postgres/redis — най-новият образ за тага (16-alpine / 7-alpine)${NC}"
else
  echo -e "${YELLOW}  ⚠ postgres/redis не се изтеглиха (мрежа?) — продължавам със заредените образи${NC}"
fi
if docker compose build --pull; then
  echo -e "${GREEN}  ✓ backend/bot/frontend — билднати върху свежи базови образи${NC}"
else
  echo -e "${YELLOW}  ⚠ build --pull се провали — билдвам върху кешираните базови образи${NC}"
  docker compose build
fi
# 3.18.0 (VP1): проверка на Agency абонаментите ПРЕДИ подмяната на контейнерите. Entrypoint-ът пуска
# agency-sunset.mjs преди миграция v65 и при грешка (няма STRIPE_SECRET_KEY, отказ от Stripe) спира;
# ако това стане чак в новия контейнер, старите вече са спрени и backend/ботът остават долу.
# Режимът --check само чете (изход 0 = може, 1 = спри; редовете почват с „[agency-sunset:check]“).
# --no-deps не вдига postgres, затова го вдигаме сами: --no-recreate не пипа работещата база (дори
# да е изтеглен по-нов образ — него го сменя `up -d` по-долу), а при първа инсталация я създава;
# --wait чака healthcheck-а ѝ. Скрипт без --check би пропуснал флага и би насрочил края на
# абонаментите в Stripe — затова без маркера на режима не го пускаме изобщо (fail-closed).
if ! grep -qF 'agency-sunset:check' backend/scripts/agency-sunset.mjs 2>/dev/null; then
  echo -e "${RED}[deploy] agency-sunset.mjs няма режим --check — не го пускам (без него би променил Stripe). Старите контейнери не са пипани.${NC}"
  exit 1
fi
docker compose up -d --no-recreate --wait postgres \
  || { echo '[deploy] postgres не стана здрав — старите backend/бот контейнери не са пипани'; exit 1; }
docker compose run --rm --no-deps -T --entrypoint node backend scripts/agency-sunset.mjs --check \
  || { echo '[deploy] agency-sunset --check се провали — старите контейнери не са пипани'; exit 1; }
docker compose up -d
# Compose понякога оставя стария контейнер („Running“), макар образът да е
# пребилднат (деплой 07.10.2026: ботът остана на кода от предния ден, а
# командите се регистрираха от него → /honeypot вместо /bait). Сверяваме
# образа на всеки наш контейнер с току-що билднатия и пресъздаваме разликата.
for svc in backend bot frontend; do
  want_img="$(docker compose config --images 2>/dev/null | grep -E -- "-${svc}\$" | head -1)"
  want="$(docker image inspect -f '{{.Id}}' "$want_img" 2>/dev/null)"
  have="$(docker inspect -f '{{.Image}}' "supremebot_${svc}" 2>/dev/null)"
  if [ -n "$want" ] && [ "$want" != "$have" ]; then
    echo -e "${YELLOW}  ↻ ${svc}: контейнерът е на стар образ — пресъздавам${NC}"
    docker compose up -d --no-deps --force-recreate "$svc"
  fi
done
echo -e "${GREEN}  ✓ Services starting${NC}"

# ─── 3. Wait for backend health (migrations run automatically in entrypoint)
echo -e "\n${YELLOW}[3/4] Waiting for backend to become healthy (migrations run automatically)...${NC}"
TRIES=0
until [ "$(docker inspect -f '{{.State.Health.Status}}' supremebot_backend 2>/dev/null)" = "healthy" ]; do
  TRIES=$((TRIES+1))
  if [ $TRIES -gt 60 ]; then
    echo -e "${RED}Backend unhealthy after 2 min. Check: docker compose logs backend${NC}"
    docker compose logs --tail=30 backend
    exit 1
  fi
  echo "  Waiting... ($TRIES/60)"
  sleep 2
done
echo -e "${GREEN}  ✓ Backend healthy (schema migrated)${NC}"

# ─── 4. Register Discord slash commands ──────────────────────────────────────
echo -e "\n${YELLOW}[4/5] Registering Discord slash commands...${NC}"
docker compose exec -T bot node src/deploy-commands.js && \
  echo -e "${GREEN}  ✓ Slash commands registered${NC}" || \
  echo -e "${YELLOW}  ⚠ Slash commands failed (check BOT_TOKEN and DISCORD_CLIENT_ID)${NC}"

# ─── 5. Уведоми търсачките (IndexNow → Bing/Yandex/Seznam/Naver) ─────────────
# Автоматично при всеки deploy — свежото съдържание се индексира веднага.
# Fail-safe: неуспешен ping не проваля деплоя.
echo -e "\n${YELLOW}[5/5] Notifying search engines (IndexNow)...${NC}"
if [ "${SUPREME_SKIP_INDEXNOW:-0}" = "1" ]; then
  echo "  (пропуснато — autodeploy.sh подава след зелен smoke)"
else
  bash "$(dirname "$0")/scripts/indexnow-ping.sh" || true
fi

echo -e "\n${BLUE}═══════════════════════════════════════════════════${NC}"
echo -e "${GREEN}  ✅ Supreme Bot is live!${NC}"
echo -e "${BLUE}═══════════════════════════════════════════════════${NC}"
echo ""
echo "  Frontend available on: http://localhost:8080"
echo "  Put host nginx/Caddy in front with SSL for production"
echo ""
echo "  Next steps:"
echo "    1. Configure Stripe webhook → https://yourdomain.com/api/stripe/webhook"
echo "    2. Configure Discord OAuth redirect → https://yourdomain.com/api/auth/callback"
echo ""
echo "  Status: docker compose ps"
echo "  Logs:   docker compose logs -f"
