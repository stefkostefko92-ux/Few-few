#!/usr/bin/env bash
# Статичният сайт отначало докрай. Идемпотентно: втори пуск не променя нищо.
#   bash scripts/regen.sh            само обработките и новият вид (след ръчна промяна по страница)
#   bash scripts/regen.sh generate-pricing generate-solutions   първо изброените генератори
# Ред: видът се съблича → генератори → обработки на съдържанието → началните → видът се облича.
# Обработките търсят „суровата“ разметка, затова никога не ги пускай върху облечени страници.
set -Eeuo pipefail
cd "$(dirname "$0")/.."
export PYTHONDONTWRITEBYTECODE=1
trap 'echo "✗ regen: спря на ред $LINENO. Страниците може да са съблечени — поправи и пусни пак." >&2' ERR
run() { python3 "scripts/$1.py" "${@:2}"; }

run static-theme --off
for g in "$@"; do run "$g"; done
for s in solutions-nav seo-keywords seo-titles adsense-inject stats-inject it-accents work-images \
         seo-index-policy geo-cases service-depth related-posts hreflang-xdefault; do run "$s"; done
run generate-home
run static-theme
