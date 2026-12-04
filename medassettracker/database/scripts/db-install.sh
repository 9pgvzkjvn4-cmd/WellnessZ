#!/usr/bin/env bash
# One-time database bootstrap (E02-01, E02-03, E02-04): roles, database, extensions, pg_tde key provider.
# Run on (or against) the PostgreSQL server as a superuser. Idempotent: re-running only resets the role passwords.
#
#   export PGPASSWORD=<superuser password>          # or use ~/.pgpass
#   export MAT_DB_OWNER_PASSWORD=... MAT_DB_APP_PASSWORD=... MAT_DB_REPORTING_PASSWORD=...
#   export MAT_TDE_KEYRING=/data/db/pg_tde_keyring.per   # file path ON THE DB SERVER (dev); use Vault/KMIP in production
#   ./db-install.sh
source "$(dirname "$0")/_common.sh"
need psql
need_var MAT_DB_OWNER_PASSWORD; need_var MAT_DB_APP_PASSWORD; need_var MAT_DB_REPORTING_PASSWORD
: "${MAT_TDE_KEYRING:=/data/db/pg_tde_keyring.per}"
echo ">> roles and database '$MAT_DB_NAME' on $PGHOST:$PGPORT"
psql -U "$PG_SUPERUSER" -d postgres -v ON_ERROR_STOP=1 -q \
  -v mat_owner_pw="$MAT_DB_OWNER_PASSWORD" -v mat_app_pw="$MAT_DB_APP_PASSWORD" -v mat_reporting_pw="$MAT_DB_REPORTING_PASSWORD" \
  -v db_name="$MAT_DB_NAME" -f "$DB_DIR/bootstrap/00_cluster_roles.sql"
echo ">> extensions and encryption"
psql -U "$PG_SUPERUSER" -d "$MAT_DB_NAME" -v ON_ERROR_STOP=1 -q -v tde_keyring="$MAT_TDE_KEYRING" \
  -f "$DB_DIR/bootstrap/01_extensions_tde.sql"
echo ">> bootstrap complete. Next: apply the schema with db-migrate.sh (or start the application in dev)."
