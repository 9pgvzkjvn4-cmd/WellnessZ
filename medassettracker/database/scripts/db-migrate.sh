#!/usr/bin/env bash
# Apply Flyway migrations with the application WAR in migrate-only mode (E24-04). The WAR contains all migrations;
# Flyway connects as mat_owner, applies pending versions, and the process exits. Then (re)start Tomcat with
# MAT_FLYWAY_ENABLED=false so the running application never holds the owner password.
#
#   export MAT_DB_URL=jdbc:postgresql://dbhost:5432/medassettracker
#   export MAT_DB_OWNER_PASSWORD=... MAT_DB_APP_PASSWORD=...
#   export SPRING_PROFILES_ACTIVE=preprod        # dev/sandbox also load the demo data (db/demo)
#   ./db-migrate.sh path/to/medassettracker.war
source "$(dirname "$0")/_common.sh"
need java
WAR="${1:-$DB_DIR/../app/medassettracker.war}"
[ -f "$WAR" ] || WAR="$DB_DIR/../target/medassettracker.war"
[ -f "$WAR" ] || { echo "ERROR: WAR not found; pass its path as the first argument" >&2; exit 2; }
need_var MAT_DB_URL; need_var MAT_DB_OWNER_PASSWORD; need_var SPRING_PROFILES_ACTIVE
export MAT_DB_APP_PASSWORD="${MAT_DB_APP_PASSWORD:-unused-during-migration}"
echo ">> migrating $MAT_DB_URL with profile $SPRING_PROFILES_ACTIVE"
java -jar "$WAR" --server.port=0 --server.address=127.0.0.1 --mat.migrate-only=true --mat.jobs.enabled=false \
     --spring.flyway.enabled=true --logging.level.root=WARN --logging.level.org.flywaydb=INFO
