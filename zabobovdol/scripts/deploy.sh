#!/usr/bin/env bash
# Почти автоматичен деплой: строи и вдига стека, изчаква базата и я зарежда
# САМО при първо пускане (за да не презапише редакциите от админ панела). При
# следващите деплои добавя само новото съдържание (npm run db:content).
# Употреба:   ./scripts/deploy.sh           (нормално)
#             ./scripts/deploy.sh --seed    (принудително презареждане на данните)
set -euo pipefail

cd "$(dirname "$0")/.."

bold() { printf '\033[1m%s\033[0m\n' "$1"; }
ok()   { printf '\033[32m%s\033[0m\n' "$1"; }
warn() { printf '\033[33m%s\033[0m\n' "$1"; }

FORCE_SEED=0
[ "${1:-}" = "--seed" ] && FORCE_SEED=1

if [ ! -f ".env" ]; then
  warn "Няма .env. Пускам автоматичната настройка…"
  ./scripts/setup-env.sh
  echo
fi

# Избор на команда за compose (v2 „docker compose" или старото „docker-compose").
if docker compose version >/dev/null 2>&1; then
  DC="docker compose"
elif command -v docker-compose >/dev/null 2>&1; then
  DC="docker-compose"
else
  warn "Липсва Docker Compose. Инсталирайте Docker и опитайте пак."
  exit 1
fi

# --- Проверка за конфликт на портове (други сайтове на същия сървър) ---
read_env() { grep -E "^$1=" .env 2>/dev/null | head -1 | cut -d= -f2- | tr -d '"' | sed 's/[[:space:]].*$//'; }
HTTP_PORT="$(read_env HTTP_PORT)"; HTTP_PORT="${HTTP_PORT:-80}"

port_in_use() {
  local p="$1"
  # Проверяваме и с ss, и с lsof — ако някой от двата види слушащ порт, е зает.
  if command -v ss >/dev/null 2>&1 &&
     ss -ltn 2>/dev/null | awk '{print $4}' | grep -qE "[:.]$p\$"; then
    return 0
  fi
  if command -v lsof >/dev/null 2>&1 &&
     lsof -nP -iTCP:"$p" -sTCP:LISTEN >/dev/null 2>&1; then
    return 0
  fi
  return 1
}

# Нашият стек вече ли държи порта (при повторен деплой)?
OURS_UP=0
$DC ps 2>/dev/null | grep -i nginx | grep -qiE 'up|running' && OURS_UP=1

if [ "$OURS_UP" = "0" ] && port_in_use "$HTTP_PORT"; then
  warn "Порт $HTTP_PORT вече е ЗАЕТ от друга услуга на този сървър — спирам, за да не счупя нищо."
  echo
  echo "Какво слуша на 80 и 443:"
  if command -v ss >/dev/null 2>&1; then
    ss -ltnp 2>/dev/null | grep -E "[:.](80|443)\b" || true
  elif command -v lsof >/dev/null 2>&1; then
    lsof -nP -iTCP:80 -iTCP:443 -sTCP:LISTEN 2>/dev/null || true
  fi
  echo
  bold "Изберете едно от двете:"
  echo "  1) Ако нищо друго не е уебсайт — спрете услугата на порт $HTTP_PORT и пуснете пак."
  echo "  2) Ако има друг сайт/панел (напр. Minecraft панел) на 80/443 — НЕ го пипайте."
  echo "     Сложете в .env:   HTTP_BIND=127.0.0.1   HTTP_PORT=8080"
  echo "     и в съществуващото reverse proxy насочете zabobovdol.carbonstealth.eu"
  echo "     към http://127.0.0.1:8080 (HTTPS се поема от него; пропуснете init-letsencrypt)."
  echo "     После пуснете отново: ./scripts/deploy.sh"
  exit 1
fi
ok "Порт $HTTP_PORT е свободен."

# Тайните в .env — само за собственика (стари инсталации го имат 644).
chmod 600 .env 2>/dev/null || true

# --- Монтиранията НЕ живеят в папката на release-а ---
# При деплой през deploy/autodeploy.sh кодът е в /opt/few-few/releases/<час>/…, а
# старите release-и се чистят (KEEP_RELEASES) при деплой на ВСЕКИ продукт. Ако nginx
# монтира ./nginx/zabobovdol.conf от изтрит release, при следващия рестарт Docker
# създава празна папка на мястото на файла и контейнерът пада („not a directory“) →
# 502 (инциденти 11.10 и 11.2026). Затова конфигурацията и скриптовете се копират в
# неизменим снимък в споделената папка (адрес = хеш на съдържанието), а бекъпите
# отиват направо в споделената папка. Ръчен деплой от клонирано репо не се променя.
set_env_kv() { # KEY VALUE → .env (идемпотентно, правата остават 600)
  local tmp
  [ "$(read_env "$1")" = "$2" ] && return 0
  tmp="$(mktemp .env.XXXXXX)"
  { grep -vE "^$1=" .env || true; printf '%s=%s\n' "$1" "$2"; } > "$tmp"
  chmod 600 "$tmp" && mv -f "$tmp" .env
}
HERE="$(pwd -P)"
ZBD_SHARED_DIR="${ZBD_SHARED_DIR:-}"
case "$HERE" in
  */releases/*) [ -z "$ZBD_SHARED_DIR" ] && [ -d "${HERE%%/releases/*}/shared" ] \
                  && ZBD_SHARED_DIR="${HERE%%/releases/*}/shared/zabobovdol" ;;
esac
if [ -n "$ZBD_SHARED_DIR" ]; then
  RUNTIME_HASH="$( { sha256sum nginx/zabobovdol.conf; find scripts -maxdepth 1 -type f -exec sha256sum {} + | sort; } \
                   | sha256sum | cut -c1-16 )"
  ZBD_RUNTIME_DIR="$ZBD_SHARED_DIR/runtime/$RUNTIME_HASH"
  if [ ! -f "$ZBD_RUNTIME_DIR/nginx/zabobovdol.conf" ]; then
    tmp_rt="$ZBD_SHARED_DIR/runtime/.tmp-$$"
    rm -rf "$tmp_rt"; mkdir -p "$tmp_rt/nginx" "$tmp_rt/scripts"
    cp -p nginx/zabobovdol.conf "$tmp_rt/nginx/"
    find scripts -maxdepth 1 -type f -exec cp -p {} "$tmp_rt/scripts/" \;
    rm -rf "$ZBD_RUNTIME_DIR"; mv "$tmp_rt" "$ZBD_RUNTIME_DIR"
  fi
  touch "$ZBD_RUNTIME_DIR"
  # ACME уеб-коренът и бекъпите — общи за всички release-и.
  ZBD_CERTBOT_DIR="$ZBD_SHARED_DIR/certbot"
  ZBD_BACKUPS_DIR="$ZBD_SHARED_DIR/backups"
  mkdir -p "$ZBD_CERTBOT_DIR" "$ZBD_BACKUPS_DIR"
  # В .env, за да ги ползва и ръчно `docker compose …` от тази папка, и откатът към нея.
  set_env_kv ZBD_RUNTIME_DIR "$ZBD_RUNTIME_DIR"
  set_env_kv ZBD_CERTBOT_DIR "$ZBD_CERTBOT_DIR"
  set_env_kv ZBD_BACKUPS_DIR "$ZBD_BACKUPS_DIR"
  export ZBD_RUNTIME_DIR ZBD_CERTBOT_DIR ZBD_BACKUPS_DIR
  ok "Монтирания извън release-а: $ZBD_RUNTIME_DIR"
  # Пазим последните 10 снимки (по последно ползване) — файловете са няколко KB.
  find "$ZBD_SHARED_DIR/runtime" -mindepth 1 -maxdepth 1 -type d ! -name '.tmp-*' -printf '%T@ %p\n' 2>/dev/null \
    | sort -rn | tail -n +11 | cut -d' ' -f2- | while read -r old; do
        if [ "$old" != "$ZBD_RUNTIME_DIR" ]; then rm -rf "$old"; fi
      done
fi
BACKUPS_DIR="${ZBD_BACKUPS_DIR:-backups}"

# Нестандартен порт = зад друг reverse proxy на хоста. Тогава портът трябва да
# слуша само локално, иначе сайтът е достъпен и направо по IP:порт — без HTTPS и
# покрай заглавията на хостовия прокси.
HTTP_BIND="$(read_env HTTP_BIND)"
if [ "$HTTP_PORT" != "80" ] && [ "${HTTP_BIND:-0.0.0.0}" = "0.0.0.0" ]; then
  warn "ВНИМАНИЕ: порт $HTTP_PORT слуша на всички адреси (0.0.0.0)."
  warn "  Ако пред сайта стои Nginx на хоста, добавете в .env:  HTTP_BIND=127.0.0.1"
fi

# Място на диска: билдът на образа (Next.js + Prisma) иска няколко GB. Пълен диск
# по средата на `up --build` оставя полуизграден образ и спрян сайт.
FREE_KB="$(df -Pk . 2>/dev/null | awk 'NR==2{print $4}')"
if [ -n "$FREE_KB" ] && [ "$FREE_KB" -lt 3145728 ]; then
  warn "Свободни са само $((FREE_KB / 1024)) MB (нужни са поне 3 GB) — спирам преди билда."
  warn "  Освободете място, напр.:  docker builder prune -f && docker image prune -f"
  exit 1
fi

# --- Бекъп ПРЕДИ деплой (само ако стекът вече върви): миграциите променят
# схемата и пресен дъмп е застраховката срещу лоша миграция. ---
if $DC ps 2>/dev/null | grep -i "db" | grep -qiE 'up|running|healthy'; then
  bold "0/3 Правя бекъп на базата преди деплоя…"
  mkdir -p "$BACKUPS_DIR"
  PRE_DUMP="$BACKUPS_DIR/pre-deploy-$(date +%Y%m%d-%H%M%S).sql.gz"
  if $DC exec -T db sh -c 'pg_dump -U "${POSTGRES_USER:-zabobovdol}" "${POSTGRES_DB:-zabobovdol}"' | gzip > "$PRE_DUMP"; then
    ok "Бекъп преди деплой: $PRE_DUMP"
  else
    rm -f "$PRE_DUMP"
    warn "Бекъпът преди деплой не успя — спирам (не деплойвам без застраховка)."
    exit 1
  fi
fi

bold "1/3 Строя и вдигам стека (приложение, база, бекъп, nginx)…"
$DC up -d --build

# nginx, който не е пресъздаден, да види новия app веднага (пресъздаденият app
# може да е с нов IP). Конфигурацията и сама пита DNS-а на Docker (resolve), но
# презареждането затваря и прозореца до следващото питане. Безопасно и бързо.
if $DC ps nginx 2>/dev/null | grep -qiE 'up|running'; then
  $DC exec -T nginx nginx -s reload >/dev/null 2>&1 || warn "nginx не се презареди — проверете: $DC logs nginx"
fi

# Приложението върви като nextjs (1001), а томът със снимките може да е създаден още
# когато вървеше като root → качването пада с EACCES. Идемпотентно и бързо.
# app е без capabilities (cap_drop: ALL) — root вътре в него НЕ може chown. Затова:
# първо проверка като самото приложение; само ако не може да пише — еднократен
# контейнер със същия образ и том и единствено CAP_CHOWN.
if ! $DC exec -T app sh -c 'test -w /app/uploads' >/dev/null 2>&1 \
   && ! $DC run --rm --no-deps -T --user 0 --cap-add CHOWN --entrypoint sh app \
          -c 'chown -R 1001:1001 /app/uploads' >/dev/null 2>&1; then
  warn "Не успях да оправя собственика на /app/uploads — проверете качването на снимки."
fi

bold "2/3 Изчаквам приложението и базата да са готови…"
ready=0
for i in $(seq 1 40); do
  # Готово = СХЕМАТА е приложена (таблицата User съществува), не само „базата отговаря“:
  # входният скрипт на app пуска миграциите след старта на контейнера и при нова база
  # SELECT 1 минаваше преди тях → сийдът падаше с „table User does not exist“.
  # При ЗАРЕДЕНА база таблицата User я има и по средата на миграциите, затова чакаме и
  # самото приложение: то тръгва чак след тях (docker-entrypoint.sh).
  if $DC exec -T app node -e "const{PrismaClient}=require('@prisma/client');new PrismaClient().user.count().then(()=>process.exit(0)).catch(()=>process.exit(1))" >/dev/null 2>&1 \
     && $DC exec -T app node -e "fetch('http://localhost:3000/api/health').then((r)=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" >/dev/null 2>&1; then
    ready=1; break
  fi
  sleep 3
done
if [ "$ready" != "1" ]; then
  warn "Базата не отговори навреме. Вижте логовете:  $DC logs app"
  exit 1
fi
ok "Приложението и базата са готови."

# Има ли вече администратор (тоест заредена ли е базата)?
# Грешка при броенето НЕ е „0 потребителя“: иначе временен проблем пуска пълния сийд
# върху жива база и презаписва редакциите от админ панела. Fail closed.
if ! USERS=$($DC exec -T app node -e "const{PrismaClient}=require('@prisma/client');const p=new PrismaClient();p.user.count().then(n=>{process.stdout.write(String(n));return p.\$disconnect()}).catch(()=>process.exit(1))" 2>/dev/null); then
  warn "Не успях да преброя потребителите — НЕ зареждам данни (за да не презапиша нищо)."
  warn "  Вижте логовете:  $DC logs app"
  exit 1
fi
USERS=$(printf '%s' "$USERS" | tr -dc '0-9')
if [ -z "$USERS" ]; then
  warn "Неясен брой потребители — НЕ зареждам данни."
  exit 1
fi

if [ "$FORCE_SEED" = "1" ] || [ "$USERS" = "0" ]; then
  bold "3/3 Зареждам данните (администратор, услуги, ръководства, транспорт…)…"
  $DC exec -T app npm run db:seed:all
  ok "Данните са заредени."
else
  bold "3/3 Базата вече е заредена ($USERS потребителя) — без пълен сийд, добавям само новото съдържание…"
  # Нови уроци и поправки на остарели текстове (prisma/seed-ai.ts --once, fix-outdated-texts.ts):
  # само създава липсващото и сменя точно стария текст — редакциите от админ панела остават.
  # Провал тук НЕ е провал на деплоя: сайтът вече работи, връщане назад би било по-лошо.
  if $DC exec -T app npm run -s db:content; then
    ok "Съдържанието е обновено."
  else
    warn "Новото съдържание НЕ се добави — сайтът работи, но нови уроци може да липсват."
    warn "  Пуснете ръчно:  $DC exec app npm run db:content"
  fi
  warn "За принудително презареждане на всичко: ./scripts/deploy.sh --seed"
fi

# Хигиена на диска: старите образи от предишни билдове се трупат при всеки деплой.
docker image prune -f >/dev/null 2>&1 || true

echo
ok "Готово! Сайтът работи на порт $HTTP_PORT (http://<IP на сървъра>:$HTTP_PORT)."
echo
bold "Остава за HTTPS (когато домейнът сочи към сървъра):"
echo "   ./scripts/init-letsencrypt.sh"
echo "   после разкоментирайте 443 (скриптът показва стъпките) и: $DC up -d"
echo
bold "После влезте в админ панела на  /admin/login  и попълнете празните чернови."
