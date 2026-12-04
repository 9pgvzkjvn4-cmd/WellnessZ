#!/usr/bin/env bash
# Runs the integration tests (the real API in the Sandbox environment, in memory) against the local
# sandbox database built by reset-db.sh --sandbox. Keys are generated for the run; nothing is stored.
set -euo pipefail
: "${APP_PASSWORD:?APP_PASSWORD is required}"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
export ConnectionStrings__MediTwist="Server=${MT_DB_HOST:-localhost};Database=${MT_DB_NAME:-MediTwist};User Id=mt_app;Password=$APP_PASSWORD;TrustServerCertificate=true"
export Insights__UserHashKey="${Insights__UserHashKey:-$(head -c 32 /dev/urandom | base64)}"
export Governance__DecisionSigningKey="${Governance__DecisionSigningKey:-$(head -c 32 /dev/urandom | base64)}"
dotnet test "$ROOT/tests/MediTwist.IntegrationTests" --logger "console;verbosity=normal" "$@"
