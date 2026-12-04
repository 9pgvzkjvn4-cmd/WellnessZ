# SmartAudit Desktop 1.0.0

Single-user, read-only hospital audit tool: loopback server on `127.0.0.1:8765`, Python 3.10+
standard library, plain HTML/JS front end. Seven steps: sign in with an email code, choose
audit areas, connect read-only, scan the data dictionary, map to the canonical model, run the
audit (9 areas), read and export the reports. All bundled data is synthetic.

**Full instructions: [DEPLOYMENT_HANDBOOK.md](DEPLOYMENT_HANDBOOK.md) (also as PDF).**

## Sandbox (nothing to install)

```bash
python3 start_sandbox.py
```

## Dev environment (PostgreSQL 16 dev database in Docker)

```bash
bash deploy/dev/setup_dev.sh                 # venv + psycopg, database up, acceptance test
. .venv/bin/activate && python start_sandbox.py --config config.dev.json
```

No Docker? Restore `deploy/database/docker-init/01_smartaudit_dev.sql.gz` with `psql` and run
`deploy/database/sql/roles_postgres.sql` (handbook section 5.3).

In the Connector step pick the card that matches the schema (`sap_s4hana`, `oracle_health`,
`epic_clarity`, `infor_cloudsuite`, or Generic SQL for `homegrown_his`) and set Engine = postgres.

## Tests

```bash
python tests/run_all_flavours.py        # 5 schemas: 72/72 fields, 339/339 planted faults
python tests/test_api_security.py       # 56 checks
python tests/test_auditlog.py           # hash chain under concurrency / tampering
SMARTAUDIT_RO_PASSWORD=... python tests/run_dev_postgres.py --writer   # same on PostgreSQL
node tests/e2e_browser.js shots/        # browser walk-through (Playwright)
```

## Layout

`smartaudit_desktop/` application · `web/` front end · `synth/` synthetic hospital generator ·
`sandbox_data/` five vendor-shaped SQLite databases + answer key · `deploy/database/` dev
database (dump, compose, loader, read-only account scripts per engine) · `tests/` · `docs/`.
