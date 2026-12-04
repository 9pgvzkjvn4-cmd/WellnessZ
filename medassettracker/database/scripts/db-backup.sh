#!/usr/bin/env bash
# Logical backup (E02-08): custom-format pg_dump of the application schema "mat" (data, grants, RLS policies,
# functions, Flyway history) plus a checksum. Roles and extensions are recreated by db-install.sh on restore.
# Use pg_dump from PostgreSQL 17 or later (run it on the database server if your client is older).
# Data is decrypted by the server while dumping (pg_tde encrypts at rest only): store the file encrypted
# and off-host. For point-in-time recovery in production use pgBackRest (see the deployment guide).
#   export PGPASSWORD=<superuser or mat_owner password>; ./db-backup.sh [/backup/dir]
source "$(dirname "$0")/_common.sh"
need pg_dump
OUT_DIR="${1:-./backups}"; mkdir -p "$OUT_DIR"
: "${MAT_BACKUP_USER:=$PG_SUPERUSER}"
FILE="$OUT_DIR/${MAT_DB_NAME}-$(date -u +%Y%m%dT%H%M%SZ).dump"
pg_dump -U "$MAT_BACKUP_USER" -d "$MAT_DB_NAME" -Fc -Z 6 --schema=mat -f "$FILE"
sha256sum "$FILE" > "$FILE.sha256"
echo ">> backup written: $FILE ($(du -h "$FILE" | cut -f1))"
