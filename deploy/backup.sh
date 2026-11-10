#!/usr/bin/env bash
# Sao lưu database (pg_dump dạng custom) và thư mục ảnh món vào BACKUP_DIR trên máy này.
# Giữ KEEP_DAYS ngày gần nhất. Chạy tay: sudo /opt/vmec-meal-order/deploy/backup.sh
set -euo pipefail

APP_DIR="${APP_DIR:-$(cd "$(dirname "$0")/.." && pwd)}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/vmec-meal}"
KEEP_DAYS="${KEEP_DAYS:-14}"
CONTAINER="${CONTAINER:-vmec-meal-db}"
DB_NAME="${DB_NAME:-meal_dev}"
STAMP="$(date +%Y%m%d-%H%M)"

umask 077
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

docker exec "$CONTAINER" pg_dump -U meal -d "$DB_NAME" -Fc > "$BACKUP_DIR/$DB_NAME-$STAMP.dump.tmp"
mv "$BACKUP_DIR/$DB_NAME-$STAMP.dump.tmp" "$BACKUP_DIR/$DB_NAME-$STAMP.dump"

if [ -d "$APP_DIR/storage" ]; then
  tar -C "$APP_DIR" -czf "$BACKUP_DIR/storage-$STAMP.tar.gz" storage
fi

find "$BACKUP_DIR" -maxdepth 1 -type f \( -name "*.dump" -o -name "*.tar.gz" \) -mtime +"$KEEP_DAYS" -delete
echo "Đã sao lưu vào $BACKUP_DIR ($STAMP)"
ls -lh "$BACKUP_DIR" | tail -n 4
