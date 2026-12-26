#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
# rotta/deploy/tiles/setup.sh — картата на Rotta на нашия сървър (SPEC инв. 75).
#
#   sudo bash /opt/few-few/current/rotta/deploy/tiles/setup.sh
#
# Сваля извадка за Италия от дневния build на Protomaps (PMTiles, данни © OpenStreetMap, ODbL) и шрифтовете и
# спрайтовете от protomaps/basemaps-assets. Всичко отива в TILES_DIR и nginx го сервира под /tiles/ — браузърът
# не пита външни сървъри. Идемпотентно: повторното пускане обновява картата (подмяна с mv, без прекъсване).
#
# Настройки: TILES_DIR (/srv/rotta-tiles) · BBOX (Италия) · MAXZOOM (14) · PMTILES_VERSION (иначе последната
# версия на go-pmtiles) · PMTILES_BUILD (иначе последният build) · ASSETS_REF (main).
# Изисква: curl, tar, python3, sha256sum. Не е пускан в средата, в която е писан (няма мрежа към GitHub).
# ─────────────────────────────────────────────────────────────────────────────
set -euo pipefail

DEST="${TILES_DIR:-/srv/rotta-tiles}"
BBOX="${BBOX:-6.6,35.3,18.8,47.1}"
MAXZOOM="${MAXZOOM:-14}"
ASSETS_REF="${ASSETS_REF:-main}"

log()  { printf '\033[1;36m▸ tiles: %s\033[0m\n' "$*"; }
fail() { printf '\033[31m✘ tiles: %s\033[0m\n' "$*" >&2; exit 1; }
for c in curl tar python3 sha256sum; do command -v "$c" >/dev/null || fail "липсва $c"; done

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

# 1. go-pmtiles: архивът за тази машина, проверен по sha256 (без проверка — стоп). От v1.31 изданието няма
#    checksums файл: сумата е в `digest` на актива в API-то на GitHub; checksums файлът остава резерва.
case "$(uname -m)" in
  x86_64) ARCH=x86_64 ;;
  aarch64 | arm64) ARCH=arm64 ;;
  *) fail "непозната архитектура $(uname -m)" ;;
esac
REL="https://api.github.com/repos/protomaps/go-pmtiles/releases/latest"
[ -n "${PMTILES_VERSION:-}" ] && REL="https://api.github.com/repos/protomaps/go-pmtiles/releases/tags/v${PMTILES_VERSION#v}"
curl -fsSL "$REL" -o "$tmp/release.json"
read -r ASSET_URL ASSET_NAME ASSET_SHA SUMS_URL < <(python3 - "$tmp/release.json" "$ARCH" <<'PY'
import json, re, sys
rel = json.load(open(sys.argv[1]))
arch = sys.argv[2]
assets = rel.get("assets", [])
pkg = next((a for a in assets if a["name"].endswith(f"Linux_{arch}.tar.gz")), None)
if not pkg:
    sys.exit("няма архив за Linux_" + arch + " в изданието " + rel.get("tag_name", "?"))
m = re.fullmatch(r"sha256:([0-9a-f]{64})", pkg.get("digest") or "")
sums = next((a for a in assets if "checksums" in a["name"]), None)
if not m and not sums:
    sys.exit("няма контролна сума (digest или checksums) за " + pkg["name"])
print(pkg["browser_download_url"], pkg["name"], m.group(1) if m else "-", sums["browser_download_url"] if sums else "-")
PY
)
log "go-pmtiles: $ASSET_NAME"
curl -fsSL "$ASSET_URL" -o "$tmp/$ASSET_NAME"
if [ "$ASSET_SHA" = "-" ]; then
  curl -fsSL "$SUMS_URL" -o "$tmp/checksums.txt"
  ASSET_SHA="$(awk -v n="$ASSET_NAME" '$2 == n { print $1 }' "$tmp/checksums.txt")"
fi
[[ "$ASSET_SHA" =~ ^[0-9a-f]{64}$ ]] || fail "няма контролна сума за $ASSET_NAME"
echo "$ASSET_SHA  $tmp/$ASSET_NAME" | sha256sum -c - >/dev/null || fail "контролната сума на $ASSET_NAME не съвпада"
tar -xzf "$tmp/$ASSET_NAME" -C "$tmp" pmtiles
PMTILES="$tmp/pmtiles"

# 2. Извадката за Италия от последния build (или PMTILES_BUILD).
BUILD="${PMTILES_BUILD:-$(curl -fsSL https://build-metadata.protomaps.dev/builds.json |
  python3 -c 'import json,sys; print(json.load(sys.stdin)[-1]["key"])')}"
log "build: $BUILD · bbox $BBOX · maxzoom $MAXZOOM"
"$PMTILES" extract "https://build.protomaps.com/$BUILD" "$tmp/italy.pmtiles" --bbox="$BBOX" --maxzoom="$MAXZOOM"

# 3. Шрифтовете (само Noto Sans, който стилът ползва) и спрайтовете v4.
curl -fsSL "https://codeload.github.com/protomaps/basemaps-assets/tar.gz/$ASSETS_REF" | tar -xz -C "$tmp"
SRC="$(find "$tmp" -maxdepth 1 -type d -name 'basemaps-assets-*' | head -n 1)"
[ -n "$SRC" ] || fail "няма basemaps-assets"

install -d -m 755 "$DEST" "$DEST/fonts" "$DEST/sprites/v4"
for f in "Noto Sans Regular" "Noto Sans Medium" "Noto Sans Italic"; do
  [ -d "$SRC/fonts/$f" ] || fail "липсва шрифтът $f"
  rm -rf "$DEST/fonts/$f.new" && cp -r "$SRC/fonts/$f" "$DEST/fonts/$f.new"
  rm -rf "$DEST/fonts/$f" && mv "$DEST/fonts/$f.new" "$DEST/fonts/$f"
done
cp "$SRC"/sprites/v4/light* "$SRC"/sprites/v4/dark* "$DEST/sprites/v4/"
install -m 644 "$tmp/italy.pmtiles" "$DEST/italy.pmtiles.new"
mv -f "$DEST/italy.pmtiles.new" "$DEST/italy.pmtiles"
chmod -R a+rX "$DEST"

printf '%s\n' "build=$BUILD" "bbox=$BBOX" "maxzoom=$MAXZOOM" "updated=$(date -u +%FT%TZ)" >"$DEST/VERSION"
log "готово: $(du -sh "$DEST" | cut -f1) в $DEST — nginx ги сервира под /tiles/"
