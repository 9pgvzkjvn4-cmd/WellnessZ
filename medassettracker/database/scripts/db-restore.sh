#!/usr/bin/env bash
# Restore drill (E02-08, E24-06): recreate the database from a db-backup.sh file.
# DESTRUCTIVE: drops and recreates the target database. Stop the application first.
#   export PGPASSWORD=<superuser password>
#   export MAT_DB_OWNER_PASSWORD=... MAT_DB_APP_PASSWORD=... MAT_DB_REPORTING_PASSWORD=...
#   ./db-restore.sh backups/medassettracker-20261204T020000Z.dump [target_db_name]
source "$(dirname "$0")/_common.sh"
need psql; need pg_restore
FILE="${1:?usage: db-restore.sh <dump file> [target db]}"
[ -f "$FILE" ] || { echo "ERROR: $FILE not found" >&2; exit 2; }
if [ -f "$FILE.sha256" ]; then sha256sum -c "$FILE.sha256"; fi
export MAT_DB_NAME="${2:-$MAT_DB_NAME}"
read -r -p "This DROPS database '$MAT_DB_NAME' on $PGHOST:$PGPORT. Type the database name to continue: " answer
[ "$answer" = "$MAT_DB_NAME" ] || { echo "aborted"; exit 1; }
psql -U "$PG_SUPERUSER" -d postgres -v ON_ERROR_STOP=1 -q -c "DROP DATABASE IF EXISTS \"$MAT_DB_NAME\" WITH (FORCE)"
"$(dirname "$0")/db-install.sh"
pg_restore -U "$PG_SUPERUSER" -d "$MAT_DB_NAME" --exit-on-error -j 4 "$FILE"
echo ">> restored. Run db-verify.sh, then start the application."
