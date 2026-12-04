#!/usr/bin/env bash
# Build the MediTwist database from nothing in the SQL Server container (default name mtsql).
# Every password comes from the environment: SA_PASSWORD, APP_PASSWORD, MIGRATOR_PASSWORD.
#   sandbox/scripts/reset-db.sh              Development database with the dev seed
#   sandbox/scripts/reset-db.sh --sandbox    also the sandbox schema (sbx) and pack catalogue
set -euo pipefail
: "${SA_PASSWORD:?SA_PASSWORD is required}"
: "${APP_PASSWORD:?APP_PASSWORD is required}"
: "${MIGRATOR_PASSWORD:?MIGRATOR_PASSWORD is required}"
CONTAINER="${MT_SQL_CONTAINER:-mtsql}"
DB="${MT_DB_NAME:-MediTwist}"
HOST="${MT_DB_HOST:-localhost}"
DOCKER="${DOCKER:-docker}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
S="/opt/mssql-tools18/bin/sqlcmd -C -S localhost -U sa -b"

$DOCKER exec -e SQLCMDPASSWORD="$SA_PASSWORD" "$CONTAINER" $S -Q "IF DB_ID('$DB') IS NOT NULL BEGIN ALTER DATABASE [$DB] SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE [$DB]; END"
$DOCKER exec -u 0 "$CONTAINER" rm -rf /tmp/setup
$DOCKER cp "$ROOT/database/setup/." "$CONTAINER:/tmp/setup"
$DOCKER exec -e SQLCMDPASSWORD="$SA_PASSWORD" -w /tmp/setup "$CONTAINER" $S -i 00_create_database.sql -v DbName="$DB"
$DOCKER exec -e SQLCMDPASSWORD="$SA_PASSWORD" -w /tmp/setup "$CONTAINER" $S -i 01b_logins_sql.sql \
  -v DbName="$DB" AppLogin=mt_app AppPassword="$APP_PASSWORD" MigratorLogin=mt_migrator MigratorPassword="$MIGRATOR_PASSWORD"

export MT_DB_CONNECTION="Server=$HOST;Database=$DB;User Id=mt_migrator;Password=$MIGRATOR_PASSWORD;TrustServerCertificate=true"
MIGRATOR="dotnet run --project $ROOT/database/MediTwist.DbMigrator --"
MT_ENVIRONMENT=Development $MIGRATOR --seed-dev
if [[ "${1:-}" == "--sandbox" ]]; then
  MT_ENVIRONMENT=Sandbox $MIGRATOR --sandbox
fi
echo "reset-db: $DB rebuilt"
