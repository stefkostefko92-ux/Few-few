#!/bin/bash
# adblock-filters-publish — подписва и публикува filters.json на Supreme AdBlock като ДВОЙКА с подписа.
#
# Вика го adblock-filters.service като root след генератора (който тича без права). Файлът от генератора е чужд
# вход: копира се при root, проверява се (само познати ключове, само домейни, ръчните полета — както са в репото,
# версията не е по-стара от публикуваната), подписва се и подписът се проверява с ключовете, които разширението
# носи. Чак тогава сменя публикуваната двойка. При всеки провал старата двойка остава и изходът е 1.
set -euo pipefail

APP="${ADBLOCK_FILTERS_APP:-/opt/adblock-filters}"
SRC="${ADBLOCK_FILTERS_SRC:-/var/lib/adblock-filters/filters.json}"
WWW="${ADBLOCK_WWW:-/var/www/adblock}"
KEY="${ADBLOCK_SIGNING_KEY:-/etc/caddy/adblock-signing.key}"
TOOL="$APP/tools/live_filters.mjs"

fail() { echo "adblock-filters: $*" >&2; exit 1; }

[ -f "$KEY" ] || fail "няма ключ за подпис ($KEY) — публикуваната двойка остава; Chrome 137+ отказва неподписан файл"
[ -d "$WWW" ] || fail "няма $WWW"

rm -f "${ADBLOCK_FILTERS_ACCEPT:-/run/adblock-filters-accept}" # разрешението от човек важи за един пуск
stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT
# Папката е на потребителя без права: пътят се отваря ВЕДНЪЖ и без да следва връзка, а размерът се гледа върху
# копието. Проверка по пътя и чак после копиране би дала миг, в който файлът става връзка към ключа за подпис.
dd if="$SRC" of="$stage/filters.json" iflag=nofollow,nonblock,count_bytes,fullblock bs=64K count=1048577 status=none \
  || fail "не мога да прочета $SRC (няма го или е връзка)"
[ "$(stat -c %s "$stage/filters.json")" -le 1048576 ] || fail "$SRC е над 1 MB"
node "$TOOL" --check "$stage/filters.json" --current "$WWW/filters.json"

# Същото съдържание с верен подпис → нищо за правене.
if cmp -s "$stage/filters.json" "$WWW/filters.json" && [ -s "$WWW/filters.json.sig" ] \
   && node "$TOOL" --check "$WWW/filters.json" --sig "$WWW/filters.json.sig" 2>/dev/null; then
  echo "adblock-filters: без промяна"
  exit 0
fi

openssl pkeyutl -sign -inkey "$KEY" -rawin -in "$stage/filters.json" | base64 -w0 > "$stage/filters.json.sig"
node "$TOOL" --check "$stage/filters.json" --sig "$stage/filters.json.sig"

# „.new“ в същата папка → двете преименувания са едно до друго: миг, в който двойката не съвпада, е микросекунди
# (разширението отказва такава и опитва пак при следващата проверка).
install -m 644 "$stage/filters.json" "$WWW/filters.json.new"
install -m 644 "$stage/filters.json.sig" "$WWW/filters.json.sig.new"
if id caddy >/dev/null 2>&1; then chown caddy:caddy "$WWW/filters.json.new" "$WWW/filters.json.sig.new"; fi
mv -f "$WWW/filters.json.new" "$WWW/filters.json"
mv -f "$WWW/filters.json.sig.new" "$WWW/filters.json.sig"
echo "adblock-filters: публикувана версия $(sed -n 's/^ *"version": *\([0-9]*\).*/\1/p' "$WWW/filters.json" | head -n1)"
