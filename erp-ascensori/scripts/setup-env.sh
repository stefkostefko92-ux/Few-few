#!/usr/bin/env bash
# Генерира `.env` за продукционна инсталация. Идемпотентен: попълва само
# празните тайни, никога не презаписва вече зададена стойност.
#
#   bash scripts/setup-env.sh
set -euo pipefail

cd "$(dirname "$0")/.."
ESEMPIO=".env.example"
FILE=".env"

[ -f "$ESEMPIO" ] || { echo "✖ Липсва $ESEMPIO"; exit 1; }
command -v openssl >/dev/null || { echo "✖ Нужен е openssl"; exit 1; }

if [ ! -f "$FILE" ]; then
  cp "$ESEMPIO" "$FILE"
  echo "→ Създаден $FILE от $ESEMPIO"
fi
chmod 600 "$FILE"

# Попълва променлива САМО ако е празна (KEY="" или KEY=).
riempi() {
  local chiave="$1" valore="$2"
  # Стар .env (от преди появата на ключа) няма реда — добавя се, иначе нова
  # тайна никога не би стигнала до съществуваща инсталация.
  if ! grep -qE "^${chiave}=" "$FILE"; then
    # Файл без нов ред накрая би слепил ключа с последния ред.
    if [ -s "$FILE" ] && [ -n "$(tail -c1 "$FILE")" ]; then echo >> "$FILE"; fi
    printf '%s="%s"\n' "$chiave" "$valore" >> "$FILE"
    echo "  ✔ ${chiave} — добавена"
  elif grep -qE "^${chiave}=(\"\")?$" "$FILE"; then
    # `|` като разделител: hex и base64 не го съдържат.
    sed -i "s|^${chiave}=.*|${chiave}=\"${valore}\"|" "$FILE"
    echo "  ✔ ${chiave} — генерирана"
  else
    echo "  = ${chiave} — вече е зададена, не се пипа"
  fi
}

echo "→ Тайни"
# Съществуваща инсталация, на която сега се появява ключът на печата: ако някога е имала ключ (бекъп на .env),
# той трябва да се върне — нов ключ изключва подписването, докато старите печати са с другия.
NUOVA_INSTALLAZIONE=1
grep -qE '^SESSION_SECRET="[^"]+"' "$FILE" && NUOVA_INSTALLAZIONE=0
SIGILLO_PRIMA=0
grep -qE '^CHIAVE_SIGILLO="[^"]+"' "$FILE" && SIGILLO_PRIMA=1
riempi SESSION_SECRET  "$(openssl rand -hex 32)"
riempi AUDIT_HMAC_KEY  "$(openssl rand -hex 32)"
riempi HEALTH_TOKEN    "$(openssl rand -hex 16)"
riempi CHIAVE_CIFRATURA "$(openssl rand -hex 32)"
riempi CHIAVE_SIGILLO  "$(openssl rand -hex 32)"
if [ "$NUOVA_INSTALLAZIONE" = 0 ] && [ "$SIGILLO_PRIMA" = 0 ]; then
  echo "  ⚠ CHIAVE_SIGILLO е нова на съществуваща инсталация. Ако в бекъпа на .env има стара"
  echo "    CHIAVE_SIGILLO, върни НЕЯ: с нов ключ старите печати са „verifica impossibile“ и"
  echo "    подписването на рапорти остава изключено (виж /api/readyz → firma)."
fi
# Bootstrap потребителят на Postgres. Приложението не го ползва — с него се
# създава само приложната роля при първото вдигане (виж deploy/postgres-init/).
riempi POSTGRES_BOOTSTRAP_PASSWORD "$(openssl rand -base64 24 | tr -d '/+=' | cut -c1-24)"

# Паролата на базата влиза на две места и трябва да съвпада.
if grep -q '^POSTGRES_PASSWORD="CAMBIAMI"' "$FILE"; then
  PW="$(openssl rand -base64 24 | tr -d '/+=' | cut -c1-24)"
  sed -i "s|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=\"${PW}\"|" "$FILE"
  sed -i "s|erp:CAMBIAMI@|erp:${PW}@|" "$FILE"
  echo "  ✔ POSTGRES_PASSWORD — генерирана и вписана в DATABASE_URL"
else
  echo "  = POSTGRES_PASSWORD — вече е зададена, не се пипа"
fi

# Двата ключа трябва да са различни: единият подписва сесиите, другият —
# доказателствения регистър. Един и същ ключ свързва двете доверия.
S=$(grep '^SESSION_SECRET=' "$FILE" | cut -d'"' -f2)
A=$(grep '^AUDIT_HMAC_KEY=' "$FILE" | cut -d'"' -f2)
if [ "$S" = "$A" ]; then
  echo "✖ SESSION_SECRET и AUDIT_HMAC_KEY са еднакви — приложението няма да тръгне."
  exit 1
fi

# APP_URL Е ФИЗИЧЕСКО РЕШЕНИЕ. От него се раждат QR стикерите, които се лепят
# по асансьорите; примерната стойност значи стотици стикера, водещи наникъде.
# Пазачът в compose (`${APP_URL:?…}`) хваща ЛИПСВАЩА стойност, не грешна.
if grep -q '^APP_URL=https://erp\.azienda\.it[[:space:]]*$' "$FILE"; then
  echo "✖ APP_URL е още примерната стойност (https://erp.azienda.it)."
  echo "  Задай реалния домейн в $FILE, преди да пуснеш — от него се печатат"
  echo "  QR етикетите по уредбите."
  exit 1
fi

echo ""
echo "✔ $FILE е готов (mode 600)."
echo ""
echo "  Задай РЪЧНО, преди да пуснеш:"
echo "    TRUSTED_PROXY_HOPS   1 — винаги 1 с нашата конфигурация на Nginx:"
echo "                         proxy_params_erp ЗАДАВА X-Forwarded-For с един"
echo "                         елемент. Зад CDN сложи set_real_ip_from +"
echo "                         real_ip_header CF-Connecting-IP в Nginx, за да е"
echo "                         \$remote_addr истинският клиент — стойността тук"
echo "                         пак остава 1."
echo "    BACKUP_AGE_RECIPIENT публичен ключ на age за криптиране на бекъпите"
echo ""
echo "  ВАЖНО: CHIAVE_SIGILLO е ключът на печата на подписаните рапорти — пази го"
echo "  заедно с AUDIT_HMAC_KEY извън машината; без него печатите не се проверяват."
echo ""
echo "  ВАЖНО: AUDIT_HMAC_KEY е доказателственият ключ на регистъра. Копирай го"
echo "  в мениджъра на пароли ИЗВЪН тази машина. Смяната му прави целия"
echo "  досегашен одит непроверим — ротация не е поддържана."
