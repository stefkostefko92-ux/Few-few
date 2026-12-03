#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
# rotta/deploy/osrm/setup.sh — маршрутите за Италия (OSRM, SPEC инв. 59 и 75) на нашия сървър.
#
#   sudo bash /opt/few-few/current/rotta/deploy/osrm/setup.sh
#
# Сваля italy-latest.osm.pbf от Geofabrik (проверка по .md5), подготвя данните (extract → partition →
# customize, профил car) и пуска услугата „osrm“ от docker-compose.yml (профил osrm) в мрежата на Rotta.
# После в мастър панела → Integrazioni → OSRM: http://osrm:5000 и „Prova“.
# Нужни са ~8 GB RAM за подготовката и ~3 GB за работа. Идемпотентно: повторното пускане обновява данните.
# Не е пускан в средата, в която е писан (няма Docker и достъп до Geofabrik).
# ─────────────────────────────────────────────────────────────────────────────
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
DATA="${OSRM_DATA_DIR:-/srv/rotta-osrm}"
IMAGE="${OSRM_IMAGE:-ghcr.io/project-osrm/osrm-backend:v5.27.1}"
PBF_URL="${OSRM_PBF_URL:-https://download.geofabrik.de/europe/italy-latest.osm.pbf}"

log()  { printf '\033[1;36m▸ osrm: %s\033[0m\n' "$*"; }
fail() { printf '\033[31m✘ osrm: %s\033[0m\n' "$*" >&2; exit 1; }
for c in curl docker md5sum; do command -v "$c" >/dev/null || fail "липсва $c"; done

install -d -m 755 "$DATA"
work="$(mktemp -d "$DATA/.build-XXXXXX")"
trap 'rm -rf "$work"' EXIT

log "сваляне на $PBF_URL (~2 GB; в терминал се вижда напредъкът)"
# В терминал — лента с напредъка: иначе ~2 GB минават мълчаливо и изглежда, че скриптът е увиснал.
progress=-s
[ -t 2 ] && progress=--progress-bar
curl -fSL "$progress" "$PBF_URL" -o "$work/italy-latest.osm.pbf"
curl -fsSL "$PBF_URL.md5" -o "$work/italy-latest.osm.pbf.md5"
(cd "$work" && md5sum -c italy-latest.osm.pbf.md5) || fail "md5 не съвпада"

log "подготовка (extract → partition → customize) с $IMAGE"
docker run --rm -v "$work:/data" "$IMAGE" osrm-extract -p /opt/car.lua /data/italy-latest.osm.pbf
docker run --rm -v "$work:/data" "$IMAGE" osrm-partition /data/italy-latest.osrm
docker run --rm -v "$work:/data" "$IMAGE" osrm-customize /data/italy-latest.osrm
rm -f "$work/italy-latest.osm.pbf"

# Подмяна: новите файлове на мястото на старите, после рестарт на услугата.
find "$DATA" -maxdepth 1 -type f -name 'italy-latest.osrm*' -delete
mv "$work"/italy-latest.osrm* "$DATA/"
chmod -R a+rX "$DATA"

cd "$APP_DIR"
OSRM_DATA_DIR="$DATA" OSRM_IMAGE="$IMAGE" docker compose --profile osrm up -d --force-recreate osrm
log "проверка Bologna → Imola"
for _ in $(seq 1 30); do
  if docker compose exec -T app node -e "fetch('http://osrm:5000/route/v1/driving/11.3426,44.4949;11.7128,44.3530?overview=false').then(r=>r.json()).then(j=>process.exit(j.code==='Ok'?0:1)).catch(()=>process.exit(1))"; then
    log "готово — мастър панел → Integrazioni → OSRM: http://osrm:5000"
    exit 0
  fi
  sleep 5
done
fail "OSRM не отговаря — docker compose logs osrm"
