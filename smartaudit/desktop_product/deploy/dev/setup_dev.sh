#!/usr/bin/env bash
# SmartAudit Desktop - one-command dev environment (Linux / macOS, Docker required).
#   bash deploy/dev/setup_dev.sh
# 1. creates .venv and installs psycopg   2. starts the PostgreSQL 16 dev database in Docker
# 3. waits until it is healthy             4. runs the dev acceptance test (5 schemas, 339 faults each)
set -euo pipefail
cd "$(dirname "$0")/../.."
ROOT="$PWD"
PY=${PYTHON:-python3}
"$PY" -c 'import sys; sys.exit(0 if sys.version_info >= (3, 10) else "Python 3.10+ required")'
[ -d .venv ] || "$PY" -m venv .venv
. .venv/bin/activate
pip install -q -r requirements-dev.txt
cd deploy/database
if [ ! -f .env ]; then
  gen() { python -c 'import secrets; print(secrets.token_urlsafe(18))'; }
  { echo "POSTGRES_ADMIN_USER=postgres"; echo "POSTGRES_ADMIN_PASSWORD=$(gen)"; echo "SMARTAUDIT_RO_PASSWORD=$(gen)";
    echo "SMARTAUDIT_WRITER_DEMO_PASSWORD=$(gen)"; echo "SMARTAUDIT_DB_PORT=${SMARTAUDIT_DB_PORT:-5432}"; } > .env
  chmod 600 .env
  echo "created deploy/database/.env with generated passwords"
fi
set -a; . ./.env; set +a
docker compose up -d
echo -n "waiting for the database"
for i in $(seq 1 90); do
  st=$(docker inspect -f '{{.State.Health.Status}}' smartaudit-dev-db 2>/dev/null || true)
  if [ "$st" = healthy ] && docker logs smartaudit-dev-db 2>&1 | grep -q "SmartAudit dev database ready"; then break; fi
  echo -n "."; sleep 2
done
echo
cd "$ROOT"
python tests/run_dev_postgres.py --port "${SMARTAUDIT_DB_PORT:-5432}" $([ -n "${SMARTAUDIT_WRITER_DEMO_PASSWORD:-}" ] && echo --writer)
echo
echo "Dev database ready. Start SmartAudit Desktop in the dev profile with:"
echo "  . .venv/bin/activate && python start_sandbox.py --config config.dev.json"
echo "Read-only password (type it in the Connector step): see SMARTAUDIT_RO_PASSWORD in deploy/database/.env"
