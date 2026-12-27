#!/usr/bin/env bash
# Restore a backup made by backup.sh. This REPLACES the current database and documents.
# The server must use the same MASTER_KEY as when the backup was made.
#
# Usage (on the server, in the landed folder):   ./scripts/restore.sh ../backups/landed-2026-12-27-020000.tar.gz
# Without Docker (LANDED_LOCAL=1): uses DATABASE_URL and STORAGE_DIR from the environment.
set -euo pipefail
cd "$(dirname "$0")/.."
file=${1:?Give the backup file, e.g. ./scripts/restore.sh ../backups/landed-2026-12-27-020000.tar.gz}
[ -f "$file" ] || { echo "No such file: $file" >&2; exit 1; }
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
tar -C "$work" -xzf "$file" 2>/dev/null || { echo "This backup is damaged or not a Landed backup. Nothing was changed." >&2; exit 1; }
(cd "$work" && sha256sum -c --quiet SHA256SUMS) || { echo "This backup is damaged (checksums don't match). Nothing was changed." >&2; exit 1; }

if [ "${RESTORE_YES:-}" != 1 ]; then
  read -r -p "This replaces ALL current Landed data with the backup. Type RESTORE to continue: " ans
  [ "$ans" = RESTORE ] || { echo "Cancelled. Nothing was changed."; exit 1; }
fi

reset_db='SET client_min_messages=warning; DROP SCHEMA public CASCADE; CREATE SCHEMA public;'
if [ "${LANDED_LOCAL:-}" = 1 ]; then
  psql -q -v ON_ERROR_STOP=1 "$DATABASE_URL" -c "$reset_db"
  psql -q -v ON_ERROR_STOP=1 "$DATABASE_URL" < "$work/database.sql" > /dev/null
  dir=${STORAGE_DIR:-./data/uploads}; mkdir -p "$dir"; find "$dir" -mindepth 1 -delete; tar -C "$dir" -xf "$work/uploads.tar"
else
  echo "Stopping the app while restoring…"
  docker compose stop app
  docker compose exec -T db psql -q -v ON_ERROR_STOP=1 -U landed landed -c "$reset_db"
  docker compose exec -T db psql -q -v ON_ERROR_STOP=1 -U landed landed < "$work/database.sql" > /dev/null
  docker compose run --rm -T --no-deps --entrypoint sh app -c 'find /data/uploads -mindepth 1 -delete; tar -C /data/uploads -xf -' < "$work/uploads.tar"
  docker compose start app
fi
echo "Restored from $file. Sign in and open a client file to check documents open."
