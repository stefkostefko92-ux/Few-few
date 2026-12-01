#!/usr/bin/env bash
# rotta/deploy/setup-env.sh — създава веднъж тайните на сървъра в $ROTTA_SHARED/.env (mode 600).
# Не презаписва съществуващ файл. Тайните са случайни — никога в репото, никога в архива.
#
#   sudo bash rotta/deploy/setup-env.sh
set -euo pipefail
umask 077
SHARED="${ROTTA_SHARED:-/opt/few-few/shared/rotta}"
DOMAIN="${ROTTA_DOMAIN:-rotta.carbonstealth.eu}"
ENV_FILE="$SHARED/.env"

if [ -f "$ENV_FILE" ]; then
  echo "✔ $ENV_FILE вече съществува — не го пипам."
  if [ ! -f "$SHARED/backup.pass" ]; then
    openssl rand -base64 48 >"$SHARED/backup.pass"
    chmod 600 "$SHARED/backup.pass"
    echo "✔ ключът на бекъпите е в $SHARED/backup.pass (mode 600): копие в сейфа."
  fi
  exit 0
fi
command -v openssl >/dev/null 2>&1 || { echo "✘ липсва openssl" >&2; exit 1; }
install -d -m 700 "$SHARED"
{
  echo "POSTGRES_PASSWORD=$(openssl rand -hex 32)"
  echo "OFFICE_JWT_SECRET=$(openssl rand -hex 48)"
  echo "DEVICE_JWT_SECRET=$(openssl rand -hex 48)"
  echo "TOTP_KEY=$(openssl rand -base64 32)"
  echo "MEDIA_KEY=$(openssl rand -base64 32)"
  echo "APP_ORIGIN=https://$DOMAIN"
  echo "HTTP_PORT=4390"
} >"$ENV_FILE.tmp"
chmod 600 "$ENV_FILE.tmp"
mv -f "$ENV_FILE.tmp" "$ENV_FILE"
echo "✔ тайните са в $ENV_FILE (mode 600). MEDIA_KEY пази файловете — без него снимките не се отварят: копие в сейфа."

# Ключът на бекъпите — отделен файл, за да не влиза в средата на контейнерите.
if [ ! -f "$SHARED/backup.pass" ]; then
  openssl rand -base64 48 >"$SHARED/backup.pass"
  chmod 600 "$SHARED/backup.pass"
  echo "✔ ключът на бекъпите е в $SHARED/backup.pass (mode 600): копие в сейфа, отделно от бекъпите."
fi
