#!/bin/bash
# Runs once, when the database volume is first initialised (docker-entrypoint-initdb.d).
# Creates the least-privilege roles and the application database, then extensions and the pg_tde key provider.
set -euo pipefail
echo "MedAssetTracker bootstrap: roles, database, extensions"
psql -v ON_ERROR_STOP=1 -q -U "$POSTGRES_USER" -d postgres \
  -v mat_owner_pw="$MAT_DB_OWNER_PASSWORD" -v mat_app_pw="$MAT_DB_APP_PASSWORD" \
  -v mat_reporting_pw="$MAT_DB_REPORTING_PASSWORD" -v db_name="$MAT_DB_NAME" -f /bootstrap/00_cluster_roles.sql
psql -v ON_ERROR_STOP=1 -q -U "$POSTGRES_USER" -d "$MAT_DB_NAME" \
  -v tde_keyring="$PGDATA/pg_tde_keyring.per" -f /bootstrap/01_extensions_tde.sql
echo "MedAssetTracker bootstrap complete"
