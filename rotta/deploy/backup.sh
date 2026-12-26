#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
# rotta/deploy/backup.sh — нощен бекъп на Rotta (SPEC инв. 35): базата (pg_dump -Fc) и файловете (томът
# media, файловете в него вече са шифровани по фирма), всеки шифрован с gpg AES-256 с ключ само на сървъра.
# Пази 14 дни. Пуска се от systemd таймера rotta-backup.timer (deploy.sh го слага) или на ръка:
#
#   sudo bash /opt/few-few/current/rotta/deploy/backup.sh
#
# Възстановяване: SECURITY.md, „Бекъпи“. Без $SHARED/backup.pass бекъпът не тръгва (fail closed).
# ─────────────────────────────────────────────────────────────────────────────
set -euo pipefail
umask 077

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SHARED="${ROTTA_SHARED:-/opt/few-few/shared/rotta}"
DIR="${ROTTA_BACKUP_DIR:-$SHARED/backups/nightly}"
PASS="${ROTTA_BACKUP_PASS:-$SHARED/backup.pass}"
KEEP_DAYS="${ROTTA_BACKUP_KEEP_DAYS:-14}"
TS="$(date +%Y%m%d-%H%M%S)"

fail() { printf '✘ rotta-backup: %s\n' "$*" >&2; exit 1; }

[ -s "$PASS" ] || fail "няма $PASS — веднъж: sudo bash $APP_DIR/deploy/setup-env.sh"
[ "$(stat -c %a "$PASS")" = "600" ] || fail "$PASS трябва да е mode 600"
command -v gpg >/dev/null 2>&1 || fail "липсва gpg (apt-get install -y gnupg)"
install -d -m 700 "$DIR"
cd "$APP_DIR"

encrypt() {
  gpg --batch --yes --quiet --pinentry-mode loopback --passphrase-file "$PASS" \
    --symmetric --cipher-algo AES256 --compress-algo none -o "$1"
}

db_out="$DIR/rotta-db-$TS.dump.gpg"
docker compose exec -T db pg_dump -Fc -U rotta -d rotta | encrypt "$db_out.partial" ||
  { rm -f "$db_out.partial"; fail "pg_dump се провали"; }
mv -f "$db_out.partial" "$db_out"

media_out="$DIR/rotta-media-$TS.tar.gpg"
docker compose exec -T app tar -C /app -cf - media | encrypt "$media_out.partial" ||
  { rm -f "$media_out.partial"; fail "архивът на файловете се провали"; }
mv -f "$media_out.partial" "$media_out"

find "$DIR" -maxdepth 1 -name 'rotta-*.gpg' -mtime "+$KEEP_DAYS" -delete
printf '✔ rotta-backup: %s, %s\n' "$(du -h "$db_out" | cut -f1)" "$(du -h "$media_out" | cut -f1)"
