#!/usr/bin/env bash
# First sign-in for a clean (pre-prod / production) database, which contains no users at all.
# Creates a platform operator (operator + verifier + curator roles) that signs in as <username>@PLATFORM and must
# change the password at first sign-in. Run once, as mat_owner, after db-migrate.sh.
#
#   export PGPASSWORD=<mat_owner password>
#   ./db-create-platform-admin.sh platform.admin "Platform Administrator" admin@example.org
#   (you are prompted for the initial password; or set MAT_ADMIN_PASSWORD, at least 12 characters)
source "$(dirname "$0")/_common.sh"
need psql
USERNAME="${1:?usage: db-create-platform-admin.sh <username> [display name] [email]}"
DISPLAY="${2:-Platform administrator}"
EMAIL="${3:-}"
if [ -z "${MAT_ADMIN_PASSWORD:-}" ]; then
  read -r -s -p "Initial password for $USERNAME@PLATFORM (min 12 chars): " MAT_ADMIN_PASSWORD; echo
  read -r -s -p "Repeat: " again; echo
  [ "$MAT_ADMIN_PASSWORD" = "$again" ] || { echo "passwords differ" >&2; exit 1; }
fi
psql -U "${MAT_ADMIN_DB_USER:-mat_owner}" -d "$MAT_DB_NAME" -X -q -v ON_ERROR_STOP=1 \
     -v u="$USERNAME" -v pw="$MAT_ADMIN_PASSWORD" -v dn="$DISPLAY" -v em="$EMAIL" <<'SQL'
BEGIN;
SELECT mat.set_platform();
SELECT mat.create_user(NULL, :'u', :'pw', :'dn', ARRAY['PLATFORM_OPERATOR','PLATFORM_VERIFIER','PLATFORM_CURATOR'],
                       nullif(:'em', ''), true) AS created_user_id;
COMMIT;
SQL
echo ">> created $USERNAME@PLATFORM (password change required at first sign-in)"
