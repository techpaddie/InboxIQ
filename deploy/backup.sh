#!/usr/bin/env bash
# Writes a consistent copy of the InboxIQ database to ./backups and prunes old copies.
# Schedule daily with cron: 30 3 * * * /opt/inboxiq/deploy/backup.sh >> /var/log/inboxiq-backup.log 2>&1
set -euo pipefail
cd "$(dirname "$0")/.."

KEEP_DAYS="${KEEP_DAYS:-14}"
DEST="${BACKUP_DIR:-./backups}"
NAME="inboxiq-$(date +%Y-%m-%d).db"
mkdir -p "$DEST"
chmod 700 "$DEST"

docker compose exec -T app node dist/server/cli.js backup "/data/$NAME"
docker compose cp "app:/data/$NAME" "$DEST/$NAME"
docker compose exec -T app rm -f "/data/$NAME"
chmod 600 "$DEST/$NAME"

find "$DEST" -name 'inboxiq-*.db' -mtime +"$KEEP_DAYS" -delete
echo "Saved $DEST/$NAME"
