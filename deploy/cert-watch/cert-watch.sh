#!/bin/bash
# cert-watch — ежедневно самолечение на TLS сертификатите от certbot (Let's Encrypt).
#
# Защо съществува (12.10.2026): сертификатът на vizitka-bg.com ИЗТЕЧЕ на 10.10 и сайтът
# падна, макар certbot.timer да подновяваше другите сертификати на същата машина.
# Две отделни дупки, всяка достатъчна сама:
#   1. сертификатът беше взет с `--webroot`, а nginx блокът на порт 80 пренасочваше
#      ВСИЧКО към https — включително /.well-known/acme-challenge/ → Let's Encrypt не
#      намираше файла и подновяването тихо падаше (certbot.timer не крещи);
#   2. `certonly --webroot` НЕ презарежда nginx — дори успешно подновен сертификат
#      остава незабелязан, докато nginx държи стария в паметта.
#
# Какво прави за всеки сертификат в /etc/letsencrypt/live:
#   • остава ≤ ⅓ от живота му (90 дни → 30; 6-дневен → 2) → `certbot renew` за него; падне ли (както при
#     webroot зад пренасочване) → повторен опит с nginx плъгина, който сам вкарва
#     ACME пътя и работи независимо от пренасочванията (и запомня новия метод);
#   • файлът на диска е по-нов от работещия nginx → `systemctl reload nginx`;
#   • остане ли сертификат под 1/10 от живота си → изход 1: systemd маркира услугата
#     като failed — вижда се в `systemctl --failed`, journalctl и VPS таблото.
#
# Идемпотентно и безопасно за пускане по всяко време: certbot сам отказва да подновява
# сертификат, който още не е близо до изтичане.
# deploy-check: allow-no-errexit — провал при ЕДИН сертификат не бива да спира проверката на останалите; грешките се събират в alarm и изходът е 1.
set -uo pipefail

LIVE_DIR="${LIVE_DIR:-/etc/letsencrypt/live}"
# Праговете следват живота на сертификата (прегледът на #550): фиксирани дни (30/7) даваха
# постоянна тревога за краткотраен сертификат (6 дни — и току-що подновеният е „под 7“).
# RENEW_DAYS / ALARM_DAYS остават като изрично задаване в дни.
RENEW_DAYS="${RENEW_DAYS:-}"
ALARM_DAYS="${ALARM_DAYS:-}"
NOW="${CERT_WATCH_NOW:-$(date +%s)}"
NGINX_PID="${NGINX_PID:-/run/nginx.pid}"
NGINX_CONF_DIR="${NGINX_CONF_DIR:-/etc/nginx}"

log() { echo "cert-watch: $*"; }

# Ползва ли nginx този сертификат? Изоставен сертификат (домейн, който вече не сочи тук) пада при
# подновяване всеки ден и би държал услугата постоянно failed — тогава нова, истинска тревога не
# променя нищо (прегледът на #550). Без nginx не можем да кажем → всеки се брои за ползван.
#
# Истината е заредената конфигурация (`nginx -T`), не всичко под /etc/nginx: сертификат, споменат
# само в sites-available или в .bak копие, не се ползва (прегледът на #550). Дъмпът се взема ВЕДНЪЖ
# в главната обвивка и се търси без тръба: `nginx -T | grep -q` под pipefail връща грешка при
# голям изход (grep спира рано → SIGPIPE) и ползван сертификат изглеждаше неползван — без
# подновяване и без тревога (прегледът на #555).
# Без `nginx -T` (счупена конфигурация) — търсене в /etc/nginx (вкл. snippets/ за include), без
# sites-available и .bak копията; при съмнение сертификатът се брои за ползван.
NGINX_DUMP=""
load_nginx_dump() {
  command -v nginx >/dev/null || return 0
  NGINX_DUMP="$(nginx -T 2>/dev/null || true)"
}
in_use() {
  command -v nginx >/dev/null && [ -d "$NGINX_CONF_DIR" ] || return 0
  if [ -n "$NGINX_DUMP" ]; then
    [[ "$NGINX_DUMP" == *"/live/$1/"* ]]
    return
  fi
  grep -rqsF --exclude-dir=sites-available --exclude='*.bak*' "/live/$1/" "$NGINX_CONF_DIR"
}

# „<секунди до края> <живот в секунди>“ на сертификата.
cert_times() {
  local start end s e
  start="$(openssl x509 -noout -startdate -in "$1" 2>/dev/null | cut -d= -f2)" || return 1
  end="$(openssl x509 -noout -enddate -in "$1" 2>/dev/null | cut -d= -f2)" || return 1
  [ -n "$start" ] && [ -n "$end" ] || return 1
  s="$(date -d "$start" +%s)" && e="$(date -d "$end" +%s)" || return 1
  echo "$(( e - NOW )) $(( e - s ))"
}

# Под прага ли е: изрично в дни (RENEW_DAYS/ALARM_DAYS) или като част от живота (⅓ и 1/10).
below() { # <left_s> <life_s> <дни или празно> <делител>
  if [ -n "$3" ]; then [ "$1" -le $(( $3 * 86400 )) ]; else [ $(( $1 * $4 )) -le "$2" ]; fi
}

reload_nginx() {
  command -v nginx >/dev/null || return 0
  if nginx -t >/dev/null 2>&1; then
    systemctl reload nginx && log "nginx презареден"
  else
    log "ВНИМАНИЕ: nginx -t се проваля — НЕ презареждам (провери конфигурацията)"
    return 1
  fi
}

[ -d "$LIVE_DIR" ] || { log "няма $LIVE_DIR — нищо за правене"; exit 0; }
command -v certbot >/dev/null || { log "certbot липсва"; exit 1; }

load_nginx_dump
renewed=0
alarm=0
shopt -s nullglob
for dir in "$LIVE_DIR"/*/; do
  name="$(basename "$dir")"
  cert="$dir/fullchain.pem"
  [ -f "$cert" ] || continue
  if ! in_use "$name"; then
    log "предупреждение: $name не се ползва от nginx — пропускам (махни го с: certbot delete --cert-name $name)"
    continue
  fi
  t="$(cert_times "$cert")" || { log "$name: не мога да прочета сертификата"; alarm=1; continue; }
  read -r left_s life_s <<< "$t"
  left=$(( left_s / 86400 ))

  if below "$left_s" "$life_s" "$RENEW_DAYS" 3; then
    log "$name: остават $left дни — подновявам"
    if certbot renew --cert-name "$name" --non-interactive --quiet; then
      renewed=1
    elif command -v nginx >/dev/null && certbot plugins 2>/dev/null | grep -q '^\* nginx'; then
      log "$name: обичайното подновяване падна — опитвам с nginx плъгина"
      if certbot renew --cert-name "$name" --non-interactive --quiet \
        --authenticator nginx --installer null --force-renewal; then
        renewed=1
        log "$name: подновен с nginx плъгина (методът е запомнен за следващите пъти)"
      else
        log "$name: и nginx плъгинът падна — виж /var/log/letsencrypt/letsencrypt.log"
      fi
    else
      log "$name: подновяването падна, а nginx плъгин няма (apt-get install python3-certbot-nginx)"
    fi
    t="$(cert_times "$cert")" || t="0 $life_s"
    read -r left_s life_s <<< "$t"
    left=$(( left_s / 86400 ))
  fi

  if below "$left_s" "$life_s" "$ALARM_DAYS" 10; then
    log "ТРЕВОГА: $name изтича след $left дни"
    alarm=1
  fi
done

# Подновен на диска, но nginx още сервира стария от паметта? (Липсващ deploy hook,
# ръчно подновяване, подновяване от друг инструмент.) Сравняваме с момента, в който
# nginx последно е зареждал конфигурацията — pid файлът се пише при старт.
stale=0
if [ -f "$NGINX_PID" ]; then
  for cert in "$LIVE_DIR"/*/fullchain.pem; do
    [ "$(readlink -f "$cert")" -nt "$NGINX_PID" ] && stale=1
  done
fi
if [ "$renewed" = 1 ] || [ "$stale" = 1 ]; then
  # „Заредено“ се отбелязва САМО след успешен reload. Иначе утре „стар сертификат в паметта“ не се
  # вижда, тревогата изчезва, а nginx сервира стария до изтичането му (прегледът на #550).
  if reload_nginx; then
    [ -f "$NGINX_PID" ] && touch "$NGINX_PID"
  else
    alarm=1
  fi
fi

[ "$alarm" = 0 ] && log "всички сертификати са наред" || exit 1
