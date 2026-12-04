#!/usr/bin/env bash
# Run the database security tests T01..T06 as the application login. Exits non-zero on failure.
set -euo pipefail
: "${APP_PASSWORD:?APP_PASSWORD is required}"
CONTAINER="${MT_SQL_CONTAINER:-mtsql}"; DOCKER="${DOCKER:-docker}"; DB="${MT_DB_NAME:-MediTwist}"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
$DOCKER exec -u 0 "$CONTAINER" rm -rf /tmp/dbtests
$DOCKER cp "$HERE/." "$CONTAINER:/tmp/dbtests"
for f in "$HERE"/T0*.sql; do
  $DOCKER exec -e SQLCMDPASSWORD="$APP_PASSWORD" "$CONTAINER" /opt/mssql-tools18/bin/sqlcmd -C -S localhost -d "$DB" \
    -U mt_app -b -I -i "/tmp/dbtests/$(basename "$f")" || { echo "FAILED: $(basename "$f")"; exit 1; }
done
echo "Database tests: all passed"
