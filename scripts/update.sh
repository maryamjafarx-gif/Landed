#!/usr/bin/env bash
# Update Landed to the latest version safely: back up the database first, then
# pull the new code, rebuild and restart. Database changes apply automatically.
# Usage (on the server, in the landed folder):  ./scripts/update.sh
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p ../backups
stamp=$(date +%F-%H%M)
echo "1/4  Backing up the database to ../backups/before-update-$stamp.sql.gz"
docker compose exec -T db pg_dump -U landed landed | gzip > "../backups/before-update-$stamp.sql.gz"
echo "2/4  Downloading the latest version"
git pull --ff-only
echo "3/4  Rebuilding and restarting (a few seconds of downtime)"
docker compose up -d --build
echo "4/4  Checking it's healthy"
for i in $(seq 1 30); do
  if docker compose exec -T app node -e "fetch('http://localhost:3000/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"; then
    echo "Done. Landed is running the new version."; exit 0
  fi
  sleep 2
done
echo "Landed didn't come back healthy. See: docker compose logs app --tail 100"
echo "To roll back: git checkout <previous commit> && docker compose up -d --build, and restore the backup if needed."
exit 1
