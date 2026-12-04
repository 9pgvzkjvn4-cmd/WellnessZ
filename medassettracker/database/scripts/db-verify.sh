#!/usr/bin/env bash
# Stage exit checks S0..S4 (E02-07, E21-04/06/08/10). Prints PASS / FAIL / SKIP per check; exits non-zero on any FAIL.
#   export PGPASSWORD=<mat_owner password>; ./db-verify.sh            # all stages
#   ./db-verify.sh S0 S1                                              # selected stages
source "$(dirname "$0")/_common.sh"
need psql
: "${MAT_VERIFY_USER:=mat_owner}"
stages=("$@"); [ ${#stages[@]} -gt 0 ] || stages=(S0 S1 S2 S3 S4)
rc=0
for s in "${stages[@]}"; do
  echo "================ $s ================"
  psql -U "$MAT_VERIFY_USER" -d "$MAT_DB_NAME" -X -q -f "$DB_DIR/verify/${s}_verify.sql" || rc=1
done
[ $rc -eq 0 ] && echo "ALL STAGES PASSED" || echo "SOME CHECKS FAILED"
exit $rc
