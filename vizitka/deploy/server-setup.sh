#!/usr/bin/env bash
# Vizitka — еднократна подготовка на сървъра (Ubuntu/Debian, като root).
#
# Прави наведнъж всичко, което НЕ е автоматизирано от репото: системен
# потребител + директории, /etc/vizitka/vizitka.env с ГЕНЕРИРАНИ тайни,
# systemd unit, nginx vhost, TLS през certbot и криптиран бекъп cron.
# Идемпотентен е — пуснат повторно НЕ презаписва вече генерирани тайни и не
# дублира ред в crontab. Кодът се качва отделно (deploy/autodeploy.sh).
#
# Употреба (от корена на разопакования архив ИЛИ от vizitka/):
#   sudo bash vizitka/deploy/server-setup.sh
#   # по желание — предварително зададени стойности (иначе пита с default):
#   sudo DOMAIN=vizitka-bg.com ADMIN_EMAIL=ti@example.com \
#        AGE_RECIPIENT=age1... bash vizitka/deploy/server-setup.sh
#
# След него: `sudo PROJECTS="vizitka" bash deploy/autodeploy.sh` качва кода.

set -euo pipefail

[[ $EUID -eq 0 ]] || { echo "Пусни като root (sudo)." >&2; exit 1; }

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"   # .../vizitka/deploy
APP_USER=vizitka
APP_HOME=/opt/vizitka
ENV_DIR=/etc/vizitka
ENV_FILE="$ENV_DIR/vizitka.env"

DOMAIN="${DOMAIN:-vizitka-bg.com}"
ADMIN_EMAIL="${ADMIN_EMAIL:-}"   # без default: реален имейл не стои в репото
MASTILKO_URL="${MASTILKO_URL:-https://mastilko-bg.com}"

say() { printf '\n\033[1;36m▸ %s\033[0m\n' "$*"; }
ask() { # ask VAR "Подкана" "default"
  local __v=$1 __p=$2 __d=${3:-} __in
  read -rp "$__p${__d:+ [$__d]}: " __in </dev/tty || true
  printf -v "$__v" '%s' "${__in:-$__d}"
}
asksecret() { # asksecret VAR "Подкана" "default" — тих вход, без показване на default
  local __v=$1 __p=$2 __d=${3:-} __in
  read -rsp "$__p${__d:+ (Enter = запази текущата)}: " __in </dev/tty || true
  echo >/dev/tty
  printf -v "$__v" '%s' "${__in:-$__d}"
}

# ── 0. Пакети ────────────────────────────────────────────────────────────────
say "Проверявам пакети (nginx, certbot, sqlite3, age, openssl)"
need_pkg=()
command -v nginx   >/dev/null || need_pkg+=(nginx)
command -v certbot >/dev/null || need_pkg+=(certbot python3-certbot-nginx)
command -v sqlite3 >/dev/null || need_pkg+=(sqlite3)
command -v age     >/dev/null || need_pkg+=(age)
command -v openssl >/dev/null || need_pkg+=(openssl)   # нужен за .pkpass подписа по време на изпълнение
command -v node    >/dev/null || echo "  ! Node.js не е намерен — инсталирай Node ≥20 преди autodeploy."
if ((${#need_pkg[@]})); then
  apt-get update -qq
  DEBIAN_FRONTEND=noninteractive apt-get install -y "${need_pkg[@]}"
fi

# ── 1. Потребител и директории ──────────────────────────────────────────────
say "Системен потребител и директории"
id -u "$APP_USER" >/dev/null 2>&1 || useradd --system --home "$APP_HOME" --shell /usr/sbin/nologin "$APP_USER"
mkdir -p "$APP_HOME/data/uploads" "$ENV_DIR"
chown -R "$APP_USER:$APP_USER" "$APP_HOME"

# ── 2. Тайни + env файл (не презаписва вече генерирани) ──────────────────────
say "Конфигурация с тайни: $ENV_FILE"
gen_hex() { node -e "console.log(require('crypto').randomBytes($1).toString('hex'))"; }

# Ако файлът съществува, запази вече зададените тайни (идемпотентност).
prev() { [[ -f "$ENV_FILE" ]] && sed -n "s/^$1=//p" "$ENV_FILE" | head -n1 || true; }
PRINT_API_SECRET="$(prev PRINT_API_SECRET)"; PRINT_API_SECRET="${PRINT_API_SECRET:-$(gen_hex 32)}"
# Ключ за шифроване на 2FA тайните (src/totp.js). Пази се между пусканията — смяна
# би обезсилила всички включени двуфакторни влизания.
ACCOUNT_SECRET="$(prev ACCOUNT_SECRET)"; ACCOUNT_SECRET="${ACCOUNT_SECRET:-$(gen_hex 32)}"
INDEXNOW_KEY="$(prev INDEXNOW_KEY)";         INDEXNOW_KEY="${INDEXNOW_KEY:-$(gen_hex 16)}"
# ПОРТЪТ също се пази между пусканията. Беше зачукан на 3100 и всяко повторно
# пускане го нулираше — а живо vizitka слуша на 3105, защото 3100 е зает от друг
# проект на машината. Резултат: услугата не вдига (EADDRINUSE) и nginx праща
# vizitka-bg.com към ЧУЖДОТО приложение.
PORT_VAL="$(prev PORT)"; PORT_VAL="${PORT_VAL:-${PORT:-3105}}"

# Запази вече конфигурираните портфейл редове (коментирани или не) — идемпотентност.
# Вкл. WALLET_AUTH_SECRET: без него токените на вече запазените Apple карти (HMAC)
# стават невалидни при повторно пускане и устройствата спират да се обновяват.
WALLET_LINES="$([[ -f "$ENV_FILE" ]] && grep -E '^#? *(APPLE_|GOOGLE_WALLET_|WALLET_AUTH_SECRET)' "$ENV_FILE" || true)"

# Домейн/админ. Админ имейлът няма default в репото — при повторно пускане се
# предлага вече записаният в $ENV_FILE (първият от ADMIN_EMAILS).
ADMIN_EMAIL="${ADMIN_EMAIL:-$(prev ADMIN_EMAILS | cut -d, -f1)}"
ask DOMAIN      "Домейн" "$DOMAIN"
ask ADMIN_EMAIL "Админ имейл (достъп до /admin)" "$ADMIN_EMAIL"
[[ "$ADMIN_EMAIL" == *@* ]] || { echo "Нужен е админ имейл (ADMIN_EMAIL=… или въведи го)." >&2; exit 1; }

# SMTP за „забравена парола" — по избор. Без SMTP_HOST писмата само се логват.
say "SMTP за нулиране на парола (Enter пропуска — писмата ще се само логват)"
SMTP_HOST="$(prev SMTP_HOST)"; ask SMTP_HOST "SMTP хост" "$SMTP_HOST"
SMTP_USER="$(prev SMTP_USER)"; SMTP_PASS="$(prev SMTP_PASS)"
MAIL_FROM="$(prev MAIL_FROM)"; MAIL_FROM="${MAIL_FROM:-Vizitka <no-reply@$DOMAIN>}"
if [[ -n "$SMTP_HOST" ]]; then
  ask SMTP_USER "SMTP потребител" "$SMTP_USER"
  asksecret SMTP_PASS "SMTP парола" "$SMTP_PASS"
  ask MAIL_FROM "Подател (From)"  "$MAIL_FROM"
fi

umask 077
{
  echo "NODE_ENV=production"
  echo "PORT=$PORT_VAL"
  echo "PUBLIC_BASE_URL=https://$DOMAIN"
  echo "ADMIN_EMAILS=$ADMIN_EMAIL"
  echo "MASTILKO_URL=$MASTILKO_URL"
  echo "PRINT_API_SECRET=$PRINT_API_SECRET"
  echo "ACCOUNT_SECRET=$ACCOUNT_SECRET"
  echo "INDEXNOW_KEY=$INDEXNOW_KEY"
  echo "MAIL_FROM=$MAIL_FROM"
  if [[ -n "$SMTP_HOST" ]]; then
    echo "SMTP_HOST=$SMTP_HOST"
    echo "SMTP_PORT=587"
    echo "SMTP_SECURE=false"
    echo "SMTP_USER=$SMTP_USER"
    echo "SMTP_PASS=$SMTP_PASS"
  fi
  # Портфейли (Apple/Google) — попълни при готовност (виж DEPLOY.md, секция 7).
  if [[ -n "$WALLET_LINES" ]]; then
    echo "$WALLET_LINES"
  else
    echo "# APPLE_TEAM_ID="
    echo "# APPLE_PASS_TYPE_ID=pass.eu.carbonstealth.vizitka"
    echo "# APPLE_PASS_CERT=/etc/vizitka/apple/signerCert.pem"
    echo "# APPLE_PASS_KEY=/etc/vizitka/apple/signerKey.pem"
    echo "# APPLE_PASS_KEY_PASSPHRASE="
    echo "# APPLE_WWDR_CERT=/etc/vizitka/apple/wwdr.pem"
    echo "# APPLE_APNS_KEY=/etc/vizitka/apple/AuthKey.p8"
    echo "# APPLE_APNS_KEY_ID="
    echo "# GOOGLE_WALLET_ISSUER_ID="
    echo "# GOOGLE_WALLET_SA_KEY=/etc/vizitka/google/service-account.json"
  fi
} > "$ENV_FILE"
chmod 600 "$ENV_FILE"
chown "$APP_USER:$APP_USER" "$ENV_FILE"

# ── 3. systemd unit ──────────────────────────────────────────────────────────
say "systemd unit"
cp "$HERE/systemd/vizitka.service" /etc/systemd/system/vizitka.service
# Drop-in отклоненията (seccomp наказание, netlink за DNS, лимити) — вече в репото,
# за да не живеят само на диска на машината и да не изчезнат при следващ setup.
if [ -d "$HERE/systemd/vizitka.service.d" ]; then
  install -d -m 755 /etc/systemd/system/vizitka.service.d
  cp "$HERE/systemd/vizitka.service.d/"*.conf /etc/systemd/system/vizitka.service.d/
fi
systemctl daemon-reload
systemctl enable vizitka >/dev/null

# ── 4. nginx vhost + TLS ─────────────────────────────────────────────────────
say "nginx vhost + TLS (certbot)"
# Ако домейнът е различен от vizitka-bg.com, подмени server_name.
sed -e "s/vizitka-bg\.com/$DOMAIN/g" \
    -e "s|127\.0\.0\.1:3105|127.0.0.1:$PORT_VAL|g" \
    "$HERE/nginx/vizitka.conf" > /etc/nginx/sites-available/vizitka.conf

# Webroot-ът на ACME трябва да съществува ВИНАГИ, не само при първото издаване: certbot.timer
# подновява през същия път, а постоянният vhost го сервира на порт 80 (виж vizitka.conf).
mkdir -p /var/www/html

if [[ ! -d "/etc/letsencrypt/live/$DOMAIN" ]]; then
  # Chicken-and-egg: пълният vhost сочи още несъществуващ сертификат и чупи `nginx -t`
  # (значи и `certbot --nginx`). Затова първо вдигаме временен HTTP-only блок само за
  # ACME проверката, вземаме сертификата през webroot, после активираме пълния 443 vhost.
  cat > /etc/nginx/sites-available/vizitka-acme.conf <<NG
server {
    listen 80;
    listen [::]:80;
    server_name $DOMAIN www.$DOMAIN;
    root /var/www/html;
    location /.well-known/acme-challenge/ { allow all; }
}
NG
  rm -f /etc/nginx/sites-enabled/vizitka.conf
  ln -sf ../sites-available/vizitka-acme.conf /etc/nginx/sites-enabled/vizitka-acme.conf
  nginx -t && systemctl reload nginx
  certbot certonly --webroot -w /var/www/html -d "$DOMAIN" -d "www.$DOMAIN" --non-interactive --agree-tos -m "$ADMIN_EMAIL" || {
    echo "  ! certbot се провали (провери, че DNS за $DOMAIN сочи този сървър)."
    echo "    Оправи DNS и пусни пак този скрипт."
  }
  rm -f /etc/nginx/sites-enabled/vizitka-acme.conf
fi

# Активирай пълния vhost (443) само когато вече има сертификат — иначе nginx няма да стартира.
if [[ -d "/etc/letsencrypt/live/$DOMAIN" ]]; then
  ln -sf ../sites-available/vizitka.conf /etc/nginx/sites-enabled/vizitka.conf
  mkdir -p /var/www/html
  nginx -t && systemctl reload nginx
  # Стар сертификат само за голия домейн → разшири го с www. Без това
  # https://www.$DOMAIN показва грешка за сертификата, а Google отчита www като чужда
  # страница. Идемпотентно: при вече покрит www нищо не прави.
  if ! openssl x509 -noout -ext subjectAltName -in "/etc/letsencrypt/live/$DOMAIN/fullchain.pem" 2>/dev/null \
      | grep -q "DNS:www.$DOMAIN"; then
    say "Разширявам сертификата с www.$DOMAIN"
    certbot certonly --webroot -w /var/www/html --cert-name "$DOMAIN" --expand \
      -d "$DOMAIN" -d "www.$DOMAIN" --non-interactive --agree-tos -m "$ADMIN_EMAIL" \
      && nginx -t && systemctl reload nginx \
      || echo "  ! Разширяването падна — провери, че DNS за www.$DOMAIN сочи този сървър."
  fi
else
  echo "  ! Няма сертификат за $DOMAIN — пълният HTTPS vhost НЕ е активиран. Пусни пак след DNS."
fi

# ── 5. Криптиран бекъп (age) + logrotate ─────────────────────────────────────
say "Криптиран бекъп cron"
AGE_RECIPIENT="${AGE_RECIPIENT:-}"
if [[ -z "$AGE_RECIPIENT" ]]; then
  echo "  Няма зададен AGE_RECIPIENT (публичен age ключ)."
  ask GEN "  Да генерирам ли age двойка тук? Частният ключ ще се покаже ВЕДНЪЖ — запази го извън сървъра (y/N)" "N"
  if [[ "${GEN,,}" == y ]]; then
    KEYFILE="$(mktemp)"
    age-keygen -o "$KEYFILE" >/dev/null 2>&1
    # -y извежда recipient-а надеждно от самия ключ (не разчита на stderr формата).
    AGE_RECIPIENT="$(age-keygen -y "$KEYFILE")"
    echo "  ┌─ ЧАСТЕН age КЛЮЧ (копирай СЕГА, няма да се покаже пак) ─────────"
    sed 's/^/  │ /' "$KEYFILE"
    echo "  └────────────────────────────────────────────────────────────────"
    echo "  Публичен (recipient): $AGE_RECIPIENT"
    shred -u "$KEYFILE" 2>/dev/null || rm -f "$KEYFILE"
  fi
fi
if [[ -n "$AGE_RECIPIENT" ]]; then
  # backup.sh върви като $APP_USER през cron → целевата директория трябва да е негова
  # (/var/backups е root:root 755, иначе mkdir в скрипта фейлва под set -e).
  install -d -o "$APP_USER" -g "$APP_USER" -m 700 /var/backups/vizitka
  install -o "$APP_USER" -g "$APP_USER" -m 640 /dev/null /var/log/vizitka-backup.log
  cp "$HERE/logrotate/vizitka-backup" /etc/logrotate.d/vizitka-backup
  CRON="25 3 * * * $APP_USER AGE_RECIPIENT=$AGE_RECIPIENT $APP_HOME/deploy/backup.sh >> /var/log/vizitka-backup.log 2>&1"
  echo "$CRON" > /etc/cron.d/vizitka-backup
  chmod 644 /etc/cron.d/vizitka-backup
  echo "  Бекъп cron инсталиран (дневно 03:25). Тествай restore поне веднъж!"
else
  echo "  ! Бекъпът е пропуснат (няма AGE_RECIPIENT). Задай го и пусни пак за да го включиш."
fi

# ── Готово ───────────────────────────────────────────────────────────────────
say "Подготовката приключи"
cat <<EOF

  Домейн:        https://$DOMAIN
  Env файл:      $ENV_FILE  (mode 600)
  IndexNow ключ: /$INDEXNOW_KEY.txt
  systemd:       systemctl status vizitka   (кодът се качва с autodeploy)

  Следваща стъпка — качи кода и стартирай:
    sudo PROJECTS="vizitka" bash deploy/autodeploy.sh

  После (еднократно, в браузъра):
    • Google Search Console → добави https://$DOMAIN, подай sitemap.xml
    • Bing Webmaster Tools  → добави сайта, подай sitemap.xml
EOF
