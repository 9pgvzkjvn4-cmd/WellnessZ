#!/bin/bash
# Runs once, on the first start of an empty data volume (postgres image entrypoint), after
# 01_smartaudit_dev.sql.gz has been restored. Creates the read-only audit account.
set -euo pipefail
: "${SMARTAUDIT_RO_PASSWORD:?set SMARTAUDIT_RO_PASSWORD in deploy/database/.env}"
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
     -v ro_password="$SMARTAUDIT_RO_PASSWORD" -v dbname="$POSTGRES_DB" \
     -f /smartaudit-sql/roles_postgres.sql
if [ -n "${SMARTAUDIT_WRITER_DEMO_PASSWORD:-}" ]; then
  psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
       -v writer_password="$SMARTAUDIT_WRITER_DEMO_PASSWORD" -v dbname="$POSTGRES_DB" \
       -f /smartaudit-sql/writer_demo_postgres.sql
fi
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" -c "ANALYZE"
echo "SmartAudit dev database ready: database $POSTGRES_DB, read-only account smartaudit_ro"
