#!/usr/bin/env bash
# Back up everything Landed stores: the database AND the uploaded documents.
# Both are encrypted with your MASTER_KEY, so a backup is useless without it —
# keep the key somewhere safe and separate (never in the same place as backups).
#
# Usage (on the server, in the landed folder):   ./scripts/backup.sh [folder]
# Default folder: ../backups.  Keeps the last 30 backups (BACKUP_KEEP=30).
# Nightly at 2 am (crontab -e):  0 2 * * * cd /root/landed && ./scripts/backup.sh >> ../backups/backup.log 2>&1
#
# Without Docker (LANDED_LOCAL=1): uses DATABASE_URL and STORAGE_DIR from the environment.
set -euo pipefail
cd "$(dirname "$0")/.."
dest=${1:-../backups}
keep=${BACKUP_KEEP:-30}
stamp=$(date +%F-%H%M%S)
work="$dest/.landed-$stamp"
mkdir -p "$work"
trap 'rm -rf "$work"' EXIT

if [ "${LANDED_LOCAL:-}" = 1 ]; then
  pg_dump --no-owner --no-privileges "$DATABASE_URL" > "$work/database.sql"
  tar -C "${STORAGE_DIR:-./data/uploads}" -cf "$work/uploads.tar" .
else
  docker compose exec -T db pg_dump --no-owner --no-privileges -U landed landed > "$work/database.sql"
  docker compose exec -T app tar -C /data/uploads -cf - . > "$work/uploads.tar"
fi
[ -s "$work/database.sql" ] || { echo "Backup FAILED: the database dump is empty." >&2; exit 1; }
grep -q "CREATE TABLE" "$work/database.sql" || { echo "Backup FAILED: the database dump looks wrong." >&2; exit 1; }
(cd "$work" && sha256sum database.sql uploads.tar > SHA256SUMS)
out="$dest/landed-$stamp.tar.gz"
tar -C "$work" -czf "$out.part" database.sql uploads.tar SHA256SUMS
mv "$out.part" "$out"
chmod 600 "$out"
echo "Backup saved: $out ($(du -h "$out" | cut -f1))"

# Keep only the newest $keep backups.
ls -1t "$dest"/landed-*.tar.gz 2>/dev/null | tail -n +$((keep + 1)) | xargs -r rm -f
