#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
# rotta/deploy/deploy.sh — разгръща Rotta от тази папка на release-а (Docker Compose).
#
#   sudo bash /opt/few-few/current/rotta/deploy/deploy.sh
#
# Ред: тайните от стабилния път → проверка → портът е наш или свободен → build → бекъп на базата преди
# миграцията → up (entrypoint-ът прилага `prisma migrate deploy`) → чака, докато на порта отговори именно
# Rotta с жива база → vhost-ът от репото и ротацията на дневника му на грешките, щом има сертификат.
#
# Изход: 0 — жив; 3 — няма .env; 4 — контейнерите са сменени, но Rotta не отговаря (откат на кода);
# 1 — спрян преди смяната (работещото не е пипано). ROTTA_SKIP_BACKUP=1 — без нов дъмп (при откат).
# Вписването в deploy/autodeploy.sh става само по команда на собственика, след merge в main.
# ─────────────────────────────────────────────────────────────────────────────
set -euo pipefail
umask 077

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SHARED="${ROTTA_SHARED:-/opt/few-few/shared/rotta}"
DOMAIN="${ROTTA_DOMAIN:-rotta.carbonstealth.eu}"
NGINX_SITE="${ROTTA_NGINX_SITE:-/etc/nginx/sites-available/rotta}"
NGINX_LINK="${ROTTA_NGINX_LINK:-/etc/nginx/sites-enabled/rotta}"
NGINX_LOG_DIR="${ROTTA_NGINX_LOG_DIR:-/var/log/nginx/rotta}"
LOGROTATE_FILE="${ROTTA_LOGROTATE_FILE:-/etc/logrotate.d/rotta}"
LE_DIR="${ROTTA_LE_DIR:-/etc/letsencrypt}"
HEALTH_WAIT="${ROTTA_HEALTH_WAIT:-120}"
KEEP_BACKUPS="${ROTTA_KEEP_BACKUPS:-7}"
SKIP_BACKUP="${ROTTA_SKIP_BACKUP:-0}"
TS="$(date +%Y%m%d-%H%M%S)"

log()  { printf '\033[1;36m▸ rotta: %s\033[0m\n' "$*"; }
ok()   { printf '\033[32m✔ rotta: %s\033[0m\n' "$*"; }
warn() { printf '\033[33m⚠ rotta: %s\033[0m\n' "$*" >&2; }
fail() { local code="$1"; shift; printf '\033[31m✘ rotta: %s\033[0m\n' "$*" >&2; exit "$code"; }

# Стойност от .env, без файлът да се изпълнява. Не се печата.
env_value() {
  local v
  v="$(sed -n "s/^$1=//p" "$APP_DIR/.env" | tail -n 1 | tr -d '\r')" || v=""
  printf '%s' "$v"
}

cd "$APP_DIR"

# 1. Тайните живеят в $SHARED/.env (mode 600) и оттам влизат във всеки release.
[ -f "$SHARED/.env" ] || fail 3 "няма $SHARED/.env — веднъж: sudo bash $APP_DIR/deploy/setup-env.sh"
install -m 600 "$SHARED/.env" "$APP_DIR/.env"
# Изданията на приложението от мастър панела (SPEC инв. 64) живеят извън release-а: не се губят при деплой.
# Собственик е потребителят node (uid 1000) в контейнера — само той пише там.
install -d -m 750 -o 1000 -g 1000 "$SHARED/releases"
grep -q '^APP_RELEASE_HOST_DIR=' "$APP_DIR/.env" || echo "APP_RELEASE_HOST_DIR=$SHARED/releases" >>"$APP_DIR/.env"

# 2. Проверка, преди да пипнем нещо.
case "$(env_value POSTGRES_PASSWORD)" in
  '') fail 1 "POSTGRES_PASSWORD е празна" ;;
  *[/?#%@]*) fail 1 "POSTGRES_PASSWORD съдържа / ? # % или @ — те чупят DATABASE_URL" ;;
esac
for k in OFFICE_JWT_SECRET DEVICE_JWT_SECRET; do
  [ "$(env_value "$k" | wc -c)" -ge 32 ] || fail 1 "$k е по-къса от 32 знака"
done
[ "$(env_value OFFICE_JWT_SECRET)" != "$(env_value DEVICE_JWT_SECRET)" ] ||
  fail 1 "OFFICE_JWT_SECRET и DEVICE_JWT_SECRET трябва да са различни"
case "$(env_value APP_ORIGIN)" in https://*) ;; *) fail 1 "APP_ORIGIN трябва да е https://…" ;; esac
PORT="$(env_value HTTP_PORT)"
PORT="${PORT:-4390}"

# 3. Портът е свободен или е нашият app контейнер.
if command -v ss >/dev/null 2>&1 && [ -n "$(ss -Htln "sport = :$PORT" 2>/dev/null)" ]; then
  [ "$(docker compose port app 4390 2>/dev/null)" = "127.0.0.1:$PORT" ] ||
    fail 1 "порт $PORT е зает от друг процес — HTTP_PORT в $SHARED/.env"
fi

# 4. Build преди всякаква смяна — провал тук не пипа работещото.
log "build"
docker compose build --pull app || fail 1 "build-ът падна — работещото не е пипано"

# 5. Бекъп ПРЕДИ миграцията. Без бекъп няма миграция. Шифрован с gpg AES-256 и ключа на нощния бекъп
#    ($SHARED/backup.pass, SPEC инв. 35); без ключ или gpg — некриптиран, в папка 700, с предупреждение.
#    Възстановяване: gpg --decrypt --passphrase-file "$SHARED/backup.pass" --pinentry-mode loopback --batch <файл> | gunzip | psql
if [ "$SKIP_BACKUP" != "1" ] && docker volume inspect rotta_db-data >/dev/null 2>&1; then
  dir="$SHARED/backups"
  pass="$SHARED/backup.pass"
  install -d -m 700 "$dir"
  docker compose up -d --no-recreate --wait db >/dev/null || fail 1 "базата не тръгна за бекъпа"
  if [ -s "$pass" ] && command -v gpg >/dev/null 2>&1; then
    file="$dir/pre-deploy-$TS.sql.gz.gpg"
    seal() {
      gpg --batch --yes --quiet --pinentry-mode loopback --passphrase-file "$pass" \
        --symmetric --cipher-algo AES256 --compress-algo none -o "$1"
    }
  else
    file="$dir/pre-deploy-$TS.sql.gz"
    seal() { cat >"$1"; }
    warn "бекъпът преди миграцията НЕ е шифрован (няма $pass или gpg) — sudo bash $APP_DIR/deploy/setup-env.sh"
  fi
  # pipefail: провал на pg_dump проваля и целия ред, дори gzip и gpg да са минали.
  if (umask 077 && docker compose exec -T db pg_dump --clean --if-exists -U rotta -d rotta |
    gzip | seal "$file.partial") && [ -s "$file.partial" ]; then
    mv -f "$file.partial" "$file"
    ok "бекъп преди миграцията → $file ($(du -h "$file" | cut -f1))"
  else
    rm -f "$file.partial"
    fail 1 "бекъпът се провали — не мигрирам без бекъп"
  fi
  find "$dir" -maxdepth 1 -name 'pre-deploy-*.sql.gz*' -printf '%T@ %p\n' | sort -rn |
    tail -n "+$((KEEP_BACKUPS + 1))" | cut -d' ' -f2- | xargs -r rm -f
else
  log "без нов бекъп (пръв деплой или откат)"
fi

# 6. Смяна.
log "up"
docker compose up -d --remove-orphans || fail 4 "compose up падна"

# 7. Сондата: отговаря именно Rotta, с жива база.
deadline=$((SECONDS + HEALTH_WAIT))
until body="$(curl -fsS --max-time 5 "http://127.0.0.1:$PORT/health" 2>/dev/null)" &&
  case "$body" in *'"app":"rotta"'*'"ok":true'*|*'"ok":true'*'"app":"rotta"'*) true ;; *) false ;; esac; do
  [ "$SECONDS" -lt "$deadline" ] || fail 4 "Rotta не отговори на 127.0.0.1:$PORT/health за ${HEALTH_WAIT}s"
  sleep 3
done
ok "жив на 127.0.0.1:$PORT"

# 8. Vhost-ът от репото, щом има сертификат (nginx -t, после reload; при грешка — старият).
if command -v nginx >/dev/null 2>&1; then
  if [ -f "$LE_DIR/live/$DOMAIN/fullchain.pem" ]; then
    conf="$APP_DIR/deploy/nginx/$DOMAIN.conf"
    [ -f "$NGINX_SITE" ] && cp -f "$NGINX_SITE" "$NGINX_SITE.bak-$TS"
    sed "s/127\.0\.0\.1:4390/127.0.0.1:$PORT/g" "$conf" >"$NGINX_SITE"
    ln -sfn "$NGINX_SITE" "$NGINX_LINK"
    # Дневникът на грешките: подпапка със собствена ротация (срокът е в договора, deploy/logrotate.conf).
    # Симлинк не се следва като root (CWE-59) — отказ, човек проверява.
    if [ -L "$NGINX_LOG_DIR" ]; then
      warn "$NGINX_LOG_DIR е симлинк — не го пипам и не слагам ротацията (15-те дни НЕ са гарантирани); провери ръчно"
    else
      # `|| warn`: контейнерите вече са сменени — провал тук не бива да връща код „спрян преди смяната“.
      install -d -o www-data -g adm -m 0755 "$NGINX_LOG_DIR" ||
        warn "не мога да създам $NGINX_LOG_DIR — nginx -t ще падне и остава старият vhost"
      install -m 0644 "$APP_DIR/deploy/logrotate.conf" "$LOGROTATE_FILE" ||
        warn "не мога да сложа $LOGROTATE_FILE — обещаните 15 дни НЕ са гарантирани"
    fi
    if nginx -t >/dev/null 2>&1; then
      systemctl reload nginx && ok "nginx: $DOMAIN"
    else
      [ -f "$NGINX_SITE.bak-$TS" ] && mv -f "$NGINX_SITE.bak-$TS" "$NGINX_SITE"
      warn "nginx -t падна — върнах стария vhost"
    fi
  else
    warn "няма сертификат за $DOMAIN — веднъж: certbot certonly --nginx -d $DOMAIN"
  fi
fi
# 9. Нощният шифрован бекъп (systemd таймер) — идемпотентно.
if command -v systemctl >/dev/null 2>&1 && [ -d /etc/systemd/system ]; then
  install -m 644 "$APP_DIR/deploy/systemd/rotta-backup.service" /etc/systemd/system/rotta-backup.service
  install -m 644 "$APP_DIR/deploy/systemd/rotta-backup.timer" /etc/systemd/system/rotta-backup.timer
  systemctl daemon-reload
  systemctl enable --now rotta-backup.timer >/dev/null 2>&1 && ok "бекъп таймер: rotta-backup.timer"
  [ -s "$SHARED/backup.pass" ] || warn "няма $SHARED/backup.pass — бекъпът няма да тръгне: sudo bash $APP_DIR/deploy/setup-env.sh"
fi
ok "готово"
