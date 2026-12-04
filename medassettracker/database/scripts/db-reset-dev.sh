#!/usr/bin/env bash
# DEVELOPMENT ONLY: drop and recreate the dev database. The next application start (profile dev) re-applies
# all migrations and the demo data (tenants GEMS / SAMC / SOLO, one user per role, password "dev").
source "$(dirname "$0")/_common.sh"
case "${SPRING_PROFILES_ACTIVE:-dev}" in dev|local) ;; *) echo "refusing: only for dev/local" >&2; exit 1;; esac
: "${MAT_DB_OWNER_PASSWORD:=owner_dev_pw}" "${MAT_DB_APP_PASSWORD:=app_dev_pw}" "${MAT_DB_REPORTING_PASSWORD:=rpt_dev_pw}"
export MAT_DB_OWNER_PASSWORD MAT_DB_APP_PASSWORD MAT_DB_REPORTING_PASSWORD
psql -U "$PG_SUPERUSER" -d postgres -q -c "DROP DATABASE IF EXISTS \"$MAT_DB_NAME\" WITH (FORCE)"
"$(dirname "$0")/db-install.sh"
echo ">> dev database recreated - start the application to load schema and demo data."
