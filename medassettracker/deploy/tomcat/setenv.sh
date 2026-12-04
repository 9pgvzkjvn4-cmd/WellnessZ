# $CATALINA_BASE/bin/setenv.sh - MedAssetTracker on a Linux Tomcat 10.1 host (chmod 750, owned by the tomcat user).
# Keep secrets in this file (readable only by the service account) or in your secrets manager / systemd credentials.
export SPRING_PROFILES_ACTIVE=preprod
export MAT_DB_URL='jdbc:postgresql://db.example.internal:5432/medassettracker?sslmode=verify-full'
export MAT_DB_APP_PASSWORD='change-me'
# Migrations are applied by database/scripts/db-migrate.sh before each deployment; the running app has no DDL rights.
export MAT_FLYWAY_ENABLED=false
export MAT_STORAGE_FS_ROOT=/var/lib/medassettracker/documents
export MAT_SMTP_HOST=smtp.example.internal
export MAT_SMTP_PORT=587
export MAT_MAIL_ENABLED=true
export MAT_MAIL_FROM=medassettracker@example.org
export MAT_BASE_URL=https://medassettracker.example.org/medassettracker
export CATALINA_OPTS="$CATALINA_OPTS -Xms1g -Xmx2g -XX:+UseG1GC -Duser.timezone=UTC -Dfile.encoding=UTF-8"
