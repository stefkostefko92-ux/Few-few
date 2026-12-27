#!/usr/bin/env bash
# deploy.sh — деплой на портфолиото на VPS-а (Nginx, статични файлове). Пуска се НА сървъра от
# папката portfolio/ на разархивирания GitHub архив:
#   sudo bash portfolio/deploy.sh
# Идемпотентен: билд → атомарна смяна на web root-а → (сертификат при първи път) → nginx reload → health
# → контактният API, алармата и отчетът (systemd, само ако тайните са на сървъра — api/README.md).
# Изход 3 = сайтът е жив, но формата не праща (последните редове казват защо).
# Nginx конфигът е ФАЙЛ в репото (nginx.conf), не се пише на ръка на сървъра.
set -euo pipefail

DOMAIN="portfolio.carbonstealth.eu"
WEB_ROOT="/var/www/$DOMAIN"
NGINX_CONF="/etc/nginx/sites-available/$DOMAIN"
CERT="/etc/letsencrypt/live/$DOMAIN/fullchain.pem"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "══ Carbon Stealth Portfolio → https://$DOMAIN"

# 1. Билд (нула зависимости; Node ≥20 е на машината заради другите продукти).
#    Снимки на проекти, заснети НА сървъра (tools/project-shots.mjs --live --out $SHOTS_PERSIST), живеят в
#    постоянна папка и се наливат преди билда — иначе новият архив ги губи. Репото има предимство (-n).
SHOTS_PERSIST="/opt/portfolio/img-projects"
if [ -d "$SHOTS_PERSIST" ] && ls "$SHOTS_PERSIST"/*.webp >/dev/null 2>&1; then
  mkdir -p "$HERE/public/img/projects"
  cp -n "$SHOTS_PERSIST"/*.webp "$HERE/public/img/projects/"
  echo "[1/7] Снимки на проекти от $SHOTS_PERSIST: $(ls "$SHOTS_PERSIST"/*.webp | wc -l) файла"
fi
echo "[1/7] Билд…"
( cd "$HERE" && node build.mjs )

# 2. Атомарна смяна: нов root до стария, после mv (нула секунди без сайт)
echo "[2/7] Публикуване на файловете…"
rm -rf "$WEB_ROOT.new"   # остатък от прекъснат деплой иначе се слива с новия (изтрити страници се връщат)
mkdir -p "$WEB_ROOT.new"
cp -r "$HERE/dist/." "$WEB_ROOT.new/"
chown -R www-data:www-data "$WEB_ROOT.new"
chmod -R 755 "$WEB_ROOT.new"
if [ -d "$WEB_ROOT" ]; then rm -rf "$WEB_ROOT.prev"; mv "$WEB_ROOT" "$WEB_ROOT.prev"; fi
mv "$WEB_ROOT.new" "$WEB_ROOT"

# 3. Сертификат при първи деплой (кокошката и яйцето: пълният конфиг сочи сертификата → първо HTTP-only)
if [ ! -f "$CERT" ]; then
  echo "[3/7] Няма сертификат — bootstrap през webroot…"
  cat > "$NGINX_CONF" <<NG
server { listen 80; server_name $DOMAIN; root $WEB_ROOT; }
NG
  ln -sf "$NGINX_CONF" "/etc/nginx/sites-enabled/$DOMAIN"
  nginx -t && systemctl reload nginx
  certbot certonly --webroot -w "$WEB_ROOT" -d "$DOMAIN" --non-interactive --agree-tos --email admin@carbonstealth.eu
else
  echo "[3/7] Сертификатът съществува."
fi

# 4. Пълният конфиг от репото
echo "[4/7] Nginx конфиг…"
# Провален `nginx -t` не бива да оставя счупен файл в sites-enabled: всеки следващ reload (другите продукти,
# certbot renew) би паднал на целия VPS. Затова — копие и връщане при провал.
NGINX_BAK=""
if [ -f "$NGINX_CONF" ]; then NGINX_BAK="$(mktemp)"; cp -p "$NGINX_CONF" "$NGINX_BAK"; fi
cp "$HERE/nginx.conf" "$NGINX_CONF"
ln -sf "$NGINX_CONF" "/etc/nginx/sites-enabled/$DOMAIN"
if ! nginx -t; then
  echo "✗ nginx -t пада — връщам предишния конфиг"
  if [ -n "$NGINX_BAK" ]; then cp -p "$NGINX_BAK" "$NGINX_CONF"; else rm -f "/etc/nginx/sites-enabled/$DOMAIN"; fi
  exit 1
fi
if [ -n "$NGINX_BAK" ]; then rm -f "$NGINX_BAK"; fi

# 5. Reload
echo "[5/7] Reload…"
systemctl reload nginx

# 6. Health: и трите езика трябва да отговарят 200
echo "[6/7] Проверка…"
for p in /bg/ /en/ /it/; do
  # `|| true`: под set -e грешка на curl (отказана връзка, TLS, DNS) иначе спира скрипта ПРЕДИ отката.
  code="$(curl -s --max-time 15 -o /dev/null -w '%{http_code}' "https://$DOMAIN$p")" || true
  if [ "$code" != "200" ]; then
    echo "✗ $p → HTTP $code — връщам предишната версия"
    if [ -d "$WEB_ROOT.prev" ]; then rm -rf "$WEB_ROOT"; mv "$WEB_ROOT.prev" "$WEB_ROOT"; systemctl reload nginx; fi
    exit 1
  fi
done
echo "✓ Живо: https://$DOMAIN (bg · en · it)"

# 7. Контактният API + алармата + седмичният отчет. Тайните са САМО на сървъра в $API_ENV (root, mode 600 —
#    portfolio/api/README.md). Без него сайтът работи, но формата не праща: деплоят го казва накрая, на висок глас.
echo "[7/7] Контактен API, аларма и седмичен отчет…"
API_ENV="/etc/portfolio-api.env"
API_DIR="/opt/portfolio-api"
FORM_PROBLEM=""
if [ ! -f "$API_ENV" ]; then
  FORM_PROBLEM="липсва $API_ENV — API-то, алармата и отчетът не са пуснати"
# Празни кавички или интервал минаваха за ключ, а systemd ги чете като празна стойност.
elif ! grep -Eq "^BREVO_API_KEY=[\"']?[^\"'[:space:]]" "$API_ENV"; then
  FORM_PROBLEM="в $API_ENV няма ключ за Brevo — API-то не може да праща"
else
  chmod 600 "$API_ENV"
  install -d -o www-data -g www-data -m 755 "$API_DIR"
  for f in server mail watch report; do install -o www-data -g www-data -m 644 "$HERE/api/$f.mjs" "$API_DIR/$f.mjs"; done
  for u in portfolio-api.service portfolio-watch.service portfolio-watch.timer portfolio-report.service portfolio-report.timer; do
    install -m 644 "$HERE/deploy/$u" "/etc/systemd/system/$u"
  done
  systemctl daemon-reload
  systemctl enable portfolio-api >/dev/null 2>&1 || true
  systemctl reset-failed portfolio-api 2>/dev/null || true   # спряна заради чести провали услуга отказва нов старт
  systemctl restart portfolio-api || true
  sleep 1
  hc="$(curl -s --max-time 10 -o /dev/null -w '%{http_code}' "http://127.0.0.1:4187/api/health")" || true
  if [ "$hc" = "200" ]; then
    echo "  ✓ API отговаря на 127.0.0.1:4187"
    systemctl enable --now portfolio-watch.timer portfolio-report.timer >/dev/null
    echo "  ✓ Аларма на всеки 5 минути · отчет всеки понеделник 08:11"
  else
    FORM_PROBLEM="API-то не тръгва (health → HTTP ${hc:-000})"
    journalctl -u portfolio-api -n 20 --no-pager || true
  fi
fi
# Без ключ услугата не се обновяваше, а старата продължаваше да се върти (19 176 рестарта, 27.12). С новия юнит
# тя спира след десет опита и остава „failed“: видимо в таблото, без цикъл.
OLD_UNIT="/etc/systemd/system/portfolio-api.service"
if [ -n "$FORM_PROBLEM" ] && [ -f "$OLD_UNIT" ]; then
  install -m 644 "$HERE/deploy/portfolio-api.service" "$OLD_UNIT"
  systemctl daemon-reload
  systemctl reset-failed portfolio-api 2>/dev/null || true
  systemctl restart portfolio-api 2>/dev/null || true
fi
# Локалното 200 не стига: посетителят минава през Nginx, затова се пита и публичният адрес.
if [ -z "$FORM_PROBLEM" ]; then
  pc="$(curl -s --max-time 15 -o /dev/null -w '%{http_code}' "https://$DOMAIN/api/health")" || true
  if [ "$pc" != "200" ]; then FORM_PROBLEM="API-то работи, но https://$DOMAIN/api/health връща HTTP ${pc:-000}"; fi
fi
# IndexNow (Bing/Yandex/Seznam/Naver/Yep) — Google не поддържа; за него sitemap-ът е свеж.
if [ -f "$HERE/../tools/seo/indexnow.mjs" ]; then node "$HERE/../tools/seo/indexnow.mjs" "https://$DOMAIN" || echo "(IndexNow пропуснат)"; fi

# Последното на екрана е състоянието на формата — да не се изгуби сред другите редове.
if [ -n "$FORM_PROBLEM" ]; then
  echo ""
  echo "════════════════════════════════════════════════════════════════"
  echo "✗ ФОРМАТА ЗА ЗАПИТВАНЕ НЕ РАБОТИ: $FORM_PROBLEM"
  echo "  Сайтът е жив, но запитванията НЕ стигат до вас."
  echo "  Как се оправя: portfolio/api/README.md → „Сървърът (еднократно)“, после пуснете деплоя пак."
  echo "════════════════════════════════════════════════════════════════"
  exit 3
fi
echo "✓ Формата работи: https://$DOMAIN/api/health → 200"
echo "  Пробно писмо: sudo systemd-run --pipe --wait -p User=www-data -p EnvironmentFile=$API_ENV /usr/bin/env node $API_DIR/watch.mjs --test"
