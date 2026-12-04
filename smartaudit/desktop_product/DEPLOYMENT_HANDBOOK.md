---
title: "SmartAudit Desktop 1.0.0 — Deployment Handbook"
subtitle: "Development environment, dev database and path to live"
date: "4 December 2026"
---

# 1. What this package is

SmartAudit Desktop is a single-user, read-only hospital audit tool. It runs on the CTO's own PC, listens only on 127.0.0.1, reads a replica database through an account that cannot write, maps the hospital's own tables to a canonical model and runs nine audit areas. The areas cover revenue leakage, procure-to-pay, inventory and controlled drugs. This package is built from *SmartAudit Desktop Developer Handbook v1.0* and contains everything needed to run it in three profiles:

| Profile | Data source | Sign-in mail | Use it for |
|---|---|---|---|
| **sandbox** (`config.json`) | Five SQLite files in `sandbox_data/` | On-screen mailbox and `outbox/` | Demos and training; nothing else to install |
| **dev** (`config.dev.json`) | **PostgreSQL 16 dev database** `smartaudit_dev`, through the production DB-API connector and a read-only account | On-screen mailbox and `outbox/` | Development, integration testing, UAT |
| **live** (`config.production.example.json`) | The hospital's read-only replica (HANA, Oracle, SQL Server or PostgreSQL) | Hospital SMTP relay plus an allow-list | Production, after the pilot gates in section 10 |

**All data in this package is synthetic.** The five fictional hospitals contain no real patients, staff, suppliers or prices.

## 1.1 Package contents

```text
SmartAudit_Desktop_1.0.0/
  DEPLOYMENT_HANDBOOK.pdf / .md   this document
  README.md                       one-page quick start
  start_sandbox.py                launcher (all profiles)
  config.json                     sandbox profile
  config.dev.json                 dev profile (PostgreSQL dev database)
  config.production.example.json  live profile template
  requirements-dev.txt            psycopg (dev profile)
  requirements-live-drivers.txt   oracledb / hdbcli / pyodbc / psycopg (live)
  smartaudit_desktop/             application (Python standard library only)
  web/                            front end (plain HTML/JS/CSS, no CDN)
  synth/generate_hospital.py      deterministic synthetic hospital generator
  sandbox_data/                   5 x .sqlite + _answer_key.csv + _mapping_key.json
  deploy/
    dev/setup_dev.sh              one-command dev environment (Linux/macOS)
    database/
      docker-compose.yml          PostgreSQL 16 dev database (127.0.0.1 only)
      .env.example                passwords template (copy to .env)
      docker-init/01_smartaudit_dev.sql.gz   ready-to-restore dump (5 schemas)
      docker-init/02_roles.sh     creates the read-only account on first start
      load_postgres.py            loader for an existing PostgreSQL server
      sql/roles_postgres.sql      read-only account, PostgreSQL
      sql/readonly_account_{hana,oracle,mssql}.sql   templates for live replicas
      sql/writer_demo_postgres.sql  negative-test account (dev only)
  tests/                          acceptance, security and browser tests
  docs/screenshots/               screens from the verified runs
  SHA256SUMS                      checksums of every file in the package
```

# 2. Verified results of this build

Every result below was measured on 4 December 2026 on this exact package, on Linux x86-64 with Python 3.13 and PostgreSQL 16 (16.15 native, and 16.16 in the official `postgres:16` container).

| Test | Command | Result |
|---|---|---|
| Full pipeline, sandbox, 5 schemas | `python tests/run_all_flavours.py` | **5/5 pass**. 72/72 fields mapped correctly on each schema. **339/339 planted faults found** on each, with 339 findings and no false positives. 60 critical. About 3 s per schema |
| Full pipeline, **PostgreSQL dev DB** (Docker), 5 schemas | `python tests/run_dev_postgres.py --writer` | **5/5 pass**, identical to the sandbox. Read-only account holds `SELECT` only. A writeable account is **refused** |
| Same, after a manual `psql` restore | `run_dev_postgres.py --database ...` | Pass |
| Dev server API cycle | `python tests/smoke_dev_server.py` | **14/14** per schema. The password is never echoed or logged |
| API and security checks | `python tests/test_api_security.py` | **56/56** |
| Activity-log integrity | `python tests/test_auditlog.py` | **5/5**. 4 processes appending at once keep the chain intact. Edits and deletions are detected. Recovers from a torn line |
| Browser walk-through, sandbox | `node tests/e2e_browser.js shots/` | **All checks pass**, 19 screenshots. All 7 steps, every report tab and all 4 exports. The CTO maps an unresolved code on screen. No front-end errors |
| Browser walk-through, dev (PostgreSQL) | `node tests/e2e_dev_browser.js shots/` | **All checks pass**. SAP card pointed at PostgreSQL, 339 findings |
| One-command dev setup from scratch | `bash deploy/dev/setup_dev.sh` | Container up, dump restored, account created and acceptance test 5/5 in about 1 minute (image already pulled) |

**Headline numbers for the synthetic hospital** (as of 2026-11-30, all nine areas): 339 findings (60 critical), value at stake 1,068,923, expected recovery **455,911**. Missed charges are 760,792 gross, of which 654,294 is still inside filing windows. 29 findings fall outside the window and become process fixes. 140,648 rows are extracted per schema.

| Area | Planted | Found | Owner |
|---|---:|---:|---|
| RC-IMP Implant charge capture | 22 | 22 | Charge capture / revenue integrity |
| RC-SUP Chargeable supply capture | 60 | 60 | Charge capture / revenue integrity |
| RC-DRG Drug charge capture | 40 | 40 | Charge capture / revenue integrity |
| RC-ACC Charge accuracy (30 short, 18 under-priced) | 48 | 48 | Patient billing / revenue integrity |
| PP-CON Contract price compliance | 45 | 45 | Accounts payable |
| PP-DUP Duplicate invoices | 8 | 8 | Accounts payable |
| IN-EXP Expiry prevention (15 expired, 25 near-expiry) | 40 | 40 | Pharmacy and materials management |
| IN-DEAD Dead stock | 26 | 26 | Materials management |
| CD-REC Controlled-drug reconciliation (49 discrepancies, 1 outlier) | 50 | 50 | Controlled-drug diversion committee |
| **Total** | **339** | **339** | |

**Where this build differs from the Developer Handbook v1.0.** This build was implemented from the handbook's specification; the code it describes was not supplied. The planted fault counts, rules, thresholds and recall (339/339) match the handbook. Some reported figures differ:

| | Developer Handbook v1.0 | This build |
|---|---|---|
| Total findings | 340 (one beyond the planted 339) | 339 (no extra findings) |
| Critical findings | 71 | 60 |
| Expected recovery | 232,715 | 455,911 |
| Home-grown HIS review items | 11 | 1 (`item.gtin`), plus 1 unresolved payer code (`CHAR`) mapped by the CTO |

The differences come from the synthetic prices and quantities in the regenerated hospital, not from the rules. The sandbox data is built to be found: these numbers prove the plumbing, **not field accuracy** (see section 10).

# 3. Prerequisites

| Need | Sandbox | Dev | Live |
|---|---|---|---|
| Python 3.10 or later (3.13 verified) | yes | yes | yes |
| `psycopg[binary]` 3.x | — | yes | for a PostgreSQL replica |
| Docker Engine or Docker Desktop with Compose v2 | — | recommended | — |
| *or* an existing PostgreSQL 13+ server where you can create a database and roles | — | alternative to Docker | — |
| Node.js 18+ and Playwright | only for browser tests | only for browser tests | — |
| Oracle `oracledb` / SAP `hdbcli` / `pyodbc` + ODBC Driver 18 | — | — | the one for the replica's engine |
| Hospital SMTP relay, allow-list of sign-in addresses | — | — | yes |

The application has no third-party Python dependencies. The front end loads nothing from the internet (CSP `default-src 'self'`). Disk use: about 40 MB for the sandbox data, and about 200 MB for the dev database volume.

# 4. Quick start — sandbox (2 minutes)

```bash
cd SmartAudit_Desktop_1.0.0
python3 start_sandbox.py
```

The browser opens `http://127.0.0.1:8765/`. Sign in with any email address: the six-digit code appears in the on-screen sandbox mailbox, in the console and in `outbox/`. Then follow the seven steps:

1. Audit areas: keep all nine.
2. Connector: pick a card, for example SAP S/4HANA, and *Test and connect*.
3. Dictionary scan.
4. Mapping: review the amber item, then *Lock mapping*.
5. *Run audit*.
6. Reports.

If `sandbox_data/` is missing, the launcher rebuilds it in about 3 s. Generation is deterministic (seed 20261204), so the rebuilt files are identical.

On Windows, use `py start_sandbox.py`. Options: `--port N`, `--no-browser`, `--config FILE`, `--no-build`.

# 5. Dev environment with the PostgreSQL dev database

The dev database `smartaudit_dev` holds the same five fictional hospitals as the sandbox, one schema per source system. Vendor table and column names are kept exactly (quoted identifiers such as `sap_s4hana."MARA"."MATNR"`), so the vendor templates work unchanged. SmartAudit reads it through the **production** connector (`DBAPIConnector`, psycopg) as `smartaudit_ro`. That account is login-only, `SELECT`-only, with `default_transaction_read_only = on`, a 10-minute statement timeout and at most 5 connections.

## 5.1 Option A — one command (Linux / macOS, Docker)

```bash
cd SmartAudit_Desktop_1.0.0
bash deploy/dev/setup_dev.sh
```

The script:

1. Creates `.venv` and installs `psycopg`.
2. Writes `deploy/database/.env` with generated passwords (mode 600) if it does not exist.
3. Runs `docker compose up -d`.
4. Waits until the dump is restored and the account exists.
5. Runs the acceptance test: 5 schemas, plus the writer-refusal check.

To use another host port, run `SMARTAUDIT_DB_PORT=5433 bash deploy/dev/setup_dev.sh`. Then start the app:

```bash
. .venv/bin/activate
python start_sandbox.py --config config.dev.json
```

The read-only password is `SMARTAUDIT_RO_PASSWORD` in `deploy/database/.env`. Type it in the Connector step; it is held in memory only.

## 5.2 Option B — Docker Compose by hand (any OS, including Windows)

```bash
cd deploy/database
cp .env.example .env        # Windows PowerShell: Copy-Item .env.example .env
# edit .env: set POSTGRES_ADMIN_PASSWORD and SMARTAUDIT_RO_PASSWORD
#            (optional SMARTAUDIT_WRITER_DEMO_PASSWORD for the negative test)
docker compose up -d
docker logs -f smartaudit-dev-db   # wait for "SmartAudit dev database ready"
```

The first start on an empty volume runs `docker-init/01_smartaudit_dev.sql.gz`, which restores the data in about 5 s, and then `02_roles.sh`. The port is published on **127.0.0.1 only**. To rebuild from scratch, run `docker compose down -v && docker compose up -d`. If Docker Hub rate-limits the pull, `docker pull mirror.gcr.io/library/postgres:16 && docker tag mirror.gcr.io/library/postgres:16 postgres:16` fetches the same official image.

Then install the driver and start SmartAudit:

```bash
python -m venv .venv
. .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements-dev.txt
python start_sandbox.py --config config.dev.json
```

## 5.3 Option C — an existing PostgreSQL server (no Docker)

**C1. Restore the shipped dump** (needs only `psql`):

```bash
createdb smartaudit_dev
gunzip -c deploy/database/docker-init/01_smartaudit_dev.sql.gz | psql -v ON_ERROR_STOP=1 -d smartaudit_dev
psql -d smartaudit_dev -v ro_password='<choose one>' -v dbname=smartaudit_dev \
     -f deploy/database/sql/roles_postgres.sql
psql -d smartaudit_dev -c ANALYZE
```

The roles script ends by listing the account's privileges. Every row must read `SELECT`.

**C2. Load from the SQLite sources** (needs `psycopg`; creates the database if missing, idempotent):

```bash
SMARTAUDIT_RO_PASSWORD='<choose one>' PGPASSWORD='<admin pw>' \
python deploy/database/load_postgres.py --admin-dsn "host=127.0.0.1 port=5432 user=postgres dbname=postgres"
#   add --writer-demo to create the negative-test account
```

This loads all five schemas (14 tables and 144,213 rows each, 721,065 rows in total) in about 3 s.

## 5.4 Connecting from the app in the dev profile

`config.dev.json` pre-fills host `127.0.0.1`, port `5432`, database `smartaudit_dev`, schema `homegrown_his` and user `smartaudit_ro`. If you changed the host port, edit `connection_defaults.port`. **Pick the card that matches the schema** so the vendor template applies, and set **Engine = postgres**, because the dev replica is PostgreSQL whatever the original vendor runs on:

| Schema | Connector card | Engine | Expected mapping result |
|---|---|---|---|
| `sap_s4hana` | SAP S/4HANA | postgres | 72/72; 1 review: `item.chargeable` → `ZZBILLABLE` (site customisation) |
| `oracle_health` | Oracle Health | postgres | 72/72; no review items |
| `epic_clarity` | Epic Clarity | postgres | 72/72; 1 review: `item.unit_cost` → `SITE_UNIT_COST` |
| `infor_cloudsuite` | Infor CloudSuite | postgres | 72/72; 1 review: `item.controlled` → `SITE_NARC_FL` |
| `homegrown_his` | Generic SQL | postgres | 72/72; 1 review: `item.gtin`. The payer code `CHAR` must be mapped to `SELF_PAY` in *Code lists* before the mapping can be locked |

A vendor schema opened through the *Generic SQL* card has no template. SmartAudit then maps fields from names and values, but vendor numeric codes (for example Epic's `item.category = '1'`) stay unresolved until the CTO maps them. This is by design.

The connector checklist must show five green ticks:

- Open connection.
- **Prove read-only**: the write probe must fail, for example `write refused: ReadOnlySqlTransaction`.
- Privileges: `SELECT`.
- Catalogue: 14 tables.
- Server version.

## 5.5 Dev database reference

| Canonical table | Rows | SAP | Oracle | Epic | Infor | Home-grown HIS |
|---|---:|---|---|---|---|---|
| supplier | 30 | LFA1 | AP_SUPPLIERS | CLARITY_VENDOR | APVENMAST | vnd_mst |
| charge_master | 355 | NTPK | BILL_ITEM | CLARITY_EAP | HCCHGMAST | chg_mst |
| location | 22 | T001L | MTL_SECONDARY_INVENTORIES | CLARITY_DEP | ICLOCATION | loc_mst |
| item | 400 | MARA | MTL_SYSTEM_ITEMS_B | OR_SPLY | ITEMMAST | itm_mst |
| encounter | 6,000 | NFAL | ENCOUNTER | PAT_ENC_HSP | HCENCOUNTER | visit |
| stock_lot | 1,590 | MCHB | MTL_ONHAND_QUANTITIES_DETAIL | INV_LOT_BAL | ICLOTBAL | stk_lot |
| movement | 45,200 | MSEG | MTL_MATERIAL_TRANSACTIONS | INV_TRANS | ICTRANS | stk_mov |
| contract_price | 800 | A016 | PO_BLANKET_LINES | SPLY_CONTRACT_PRICE | POVAGRMTLN | vnd_prc |
| invoice_line | 3,070 | RSEG | AP_INVOICE_LINES_ALL | INV_INVOICE_LINE | MAINVDTL | inv_dtl |
| case_usage | 34,697 | ZNMATV | SN_SUPPLY_USAGE | OR_LOG_SUPPLIES | HCPTUSAGE | pt_usage |
| charge_line | 32,912 | NLEI | CHARGE | HSP_TRANSACTIONS | HCPTCHARGE | pt_chg |
| cd_transaction | 15,572 | ZBTM_CABLOG | RXS_CABINET_TXN | CABINET_TXN_HX | HCCDCABTXN | cab_txn |
| *patient (privacy guard test)* | | NPAT | PERSON | PATIENT | HCPATIENT | patient |
| *job log (noise)* | | TBTCO | FND_CONCURRENT_REQUESTS | CR_STAT_EXTRACT | LAWJOBLOG | job_log |

Each schema also contains:

- **A patient table.** The privacy guard must exclude it: 2+ direct identifiers, so it is never sampled or extracted.
- **Tax and bank columns.** These are masked.
- **Decoy columns.**
- **Site customisations.**

Column types are `bigint`, `numeric` or `text`. Dates are kept as text in each vendor's own format (for example SAP `YYYYMMDD`), as a real extract would be.

| Role | Purpose | Privileges |
|---|---|---|
| `smartaudit_ro` | The account SmartAudit uses | `CONNECT`, `USAGE` on the 5 schemas, `SELECT` on their tables (including future tables). `default_transaction_read_only=on`, `statement_timeout=10min`, `CONNECTION LIMIT 5` |
| `smartaudit_writer_demo` | **Negative test only**, never on a hospital system | Can write to `homegrown_his`. SmartAudit must refuse it: the write probe succeeds, the probe is rolled back and the session ends |
| `postgres` (admin) | Owner | Never give its password to SmartAudit |

# 6. Configuration reference

The configuration file is chosen by `--config` or `$SMARTAUDIT_CONFIG`; the default is `config.json`. Keys starting with `_` are comments.

| Key | Default | Notes |
|---|---|---|
| `mode` | `sandbox` | `sandbox`, `dev` or `live` |
| `host` / `port` | `127.0.0.1` / `8765` | Host **must be loopback**; validation refuses anything else. Port 1024–65535 |
| `allow_list.emails`, `.domains`, `.allow_any` | `[]`, `[]`, `false` | Live mode refuses `allow_any` and needs at least one email or domain |
| `mailer.kind`, `mailer.from` | `sandbox` | Live mode requires `smtp` |
| `smtp.host/port/starttls/username/password_env/timeout` | `587`, STARTTLS | The password is read from the environment variable named in `password_env`, **never from the file** |
| `otp.ttl_minutes / max_attempts / resend_cooldown_seconds / max_per_hour` | `10 / 5 / 30 / 5` | 6-digit codes, stored as HMAC only |
| `session.idle_minutes / absolute_hours` | `30 / 8` | |
| `sample_rows` | `4000` | Rows sampled per table for the dictionary scan |
| `as_of` | `null` (today) | The sandbox and dev configs pin it to `2026-11-30` so results are reproducible |
| `sandbox_data_dir`, `outbox_dir`, `log_dir` | `sandbox_data`, `outbox`, `logs` | Relative to the install folder |
| `connection_defaults` | `{}` | Pre-fills the connector form; never put a password here |
| `engine.filing_window_days` | PUBLIC 365, PRIVATE 180, SELF_PAY 365 | Per payer class |
| `engine.net_realisation` | 0.30 / 0.55 / 0.15 | Expected recovery = gross × realisation |

# 7. Path to live (production)

1. **Replica and account.** Ask the DBA for a read-only account on a *replica or reporting copy*, never on the production OLTP database. Use the matching template in `deploy/database/sql/`:
    - `readonly_account_hana.sql`
    - `readonly_account_oracle.sql`
    - `readonly_account_mssql.sql`
    - `roles_postgres.sql`

   The connector card for the vendor shows the same SQL ("Ask the DBA for"). Grant `SELECT` on the template's tables only.
2. **Driver.** Run `pip install` with the matching line from `requirements-live-drivers.txt`. SQL Server also needs Microsoft ODBC Driver 18.
3. **Configuration.** Copy `config.production.example.json` to `config.production.json` (it is git-ignored). Set the allow-list and the hospital's internal SMTP relay. If the relay needs a password, export it in `SMARTAUDIT_SMTP_PASSWORD`.
4. **Start.** Run `python start_sandbox.py --config config.production.json --no-build`. Validation refuses to start a live profile that lacks an allow-list, uses `allow_any`, has no SMTP relay or has a non-loopback host.
5. **First run.** Every connector check must be green. If the write probe *succeeds*, SmartAudit ends the session and logs `WriteAccessDetected`. Do not proceed until the DBA has fixed the account.
6. **Remove dev artefacts.** The live PC needs no Docker, no `sandbox_data/`, no `tests/` and no writer-demo account.

**Engine support status.** The PostgreSQL dialect is fully verified (section 2). The Oracle, SAP HANA and SQL Server dialects contain the catalogue, sampling and write-probe SQL, **but have not been run against a real engine in this build**. Test each against a replica before relying on it; this is pilot-readiness item 1 in the Developer Handbook roadmap. The Workday card is a planned file connector and has no database access.

# 8. Security controls and how to check them

| Control | How it is enforced | Verified by |
|---|---|---|
| Read-only | Write probe (`CREATE TABLE SMARTAUDIT_PROBE`, rolled back) must fail before anything is read. The PostgreSQL session is then set to `READ ONLY`. The account is also `SELECT`-only | `run_dev_postgres.py --writer`, connector checklist |
| Loopback only | Bind address validated. Requests from non-loopback clients are refused. A foreign `Host` header gets **421** (DNS-rebinding guard) | `test_api_security.py` |
| CSRF | `X-SA-CSRF` header plus Origin check on every POST; cookie `sa_session` is `HttpOnly; SameSite=Strict` | `test_api_security.py` |
| Sign-in | Email OTP: 6 digits, HMAC-stored, 10-minute expiry, 5 wrong tries burns it, 30 s resend cooldown, 5 per hour, generic replies (no account enumeration) | `test_api_security.py` |
| Sessions | 30-minute idle and 8-hour absolute timeout. Sign-out clears all in-memory data | `test_api_security.py` |
| Privacy guard | Tables with 2+ direct identifiers are excluded; patient-key columns dropped; tax and bank columns masked | `run_all_flavours.py`, scan screen |
| Pseudonymisation | Encounters become `E-` + 10 hex and staff become `S-` + 8 hex (HMAC tokens per session). Only the RESTRICTED `adjustments.csv` re-identifies encounters | `test_api_security.py` |
| Secrets | Database password held in memory for the session only; never echoed, never logged. Activity-log writer scrubs `password`, `code`, `otp`, `csrf`, `token`, `session`, `secret` | `smoke_dev_server.py`, `test_auditlog.py` |
| Tamper-evident activity log | `logs/activity.jsonl` is SHA-256 hash-chained. Appends hold an OS file lock and re-read the chain head, so several processes cannot fork the chain. The *Activity log* tab shows "hash chain verified" | `test_auditlog.py`, `e2e_browser.js` |
| Exports | Formula-injection guard in CSV. `evidence.json` carries a SHA-256 over its canonical body | `test_api_security.py` |
| Browser | CSP `default-src 'self'`, `X-Frame-Options: DENY`, `nosniff`, `no-referrer`, static file whitelist | `test_api_security.py` |

**Do not** expose port 8765 or the dev database port beyond 127.0.0.1, or share `deploy/database/.env`. Never create `smartaudit_writer_demo` outside the dev database.

# 9. Operations

* **Running the tests.** All are in `tests/` and exit 0 only on success:

```bash
python tests/run_all_flavours.py                       # sandbox, 5 schemas, recall vs answer key
python tests/test_api_security.py                      # 56 API / security checks
python tests/test_auditlog.py                          # log chain under concurrency and tampering
SMARTAUDIT_RO_PASSWORD=... python tests/run_dev_postgres.py [--port 5432] [--writer]
SMARTAUDIT_RO_PASSWORD=... python tests/smoke_dev_server.py --schema sap_s4hana
node tests/e2e_browser.js shots/                       # needs: npm i playwright; npx playwright install chromium
SMARTAUDIT_RO_PASSWORD=... node tests/e2e_dev_browser.js shots/ 5432
```

* **Logs.** The activity log is `logs/activity.jsonl`; keep it with the audit evidence. To verify the chain outside the app:

```bash
python -c "from smartaudit_desktop.auditlog import AuditLog; print(AuditLog('logs/activity.jsonl').verify())"
```

* **Sign-in mail.** In sandbox and dev profiles, codes are written to `outbox/*.eml`. Clear that folder when you like.
* **Dev database lifecycle.** Use `docker compose stop` and `start` to stop and start it. `docker compose down -v` deletes it, and the next `up` restores the dump again. To reload a single schema on a non-Docker server, run `load_postgres.py --only epic_clarity`.
* **Rotating the read-only password.** In Docker, run `ALTER ROLE smartaudit_ro PASSWORD '...'` as the admin, then update `.env`. Elsewhere, re-run `roles_postgres.sql` with a new `ro_password`.
* **Upgrading SmartAudit.** Replace the folder but keep `logs/` and your `config.*.json`. There is no local database to migrate: mappings and results live in memory for the session, and exports are the record.
* **Uninstall.** Delete the folder. In dev, also run `docker compose down -v`.

# 10. Troubleshooting

| Symptom | Cause and fix |
|---|---|
| `Configuration error: ... loopback` | `host` must be 127.0.0.1 (or ::1) |
| `Could not listen on http://127.0.0.1:8765/` | Port in use: `--port 8766` |
| Connector: `driver for hana is not installed (hdbcli)` | The card's native engine was used. For the dev database choose **Engine = postgres**; for live, install the driver |
| Connector: `connection failed: OperationalError ... password authentication failed` | Wrong password. It is `SMARTAUDIT_RO_PASSWORD` in `deploy/database/.env` |
| Connector: `connection refused` | The database is not running, or it is on another port. Check `docker ps` and `SMARTAUDIT_DB_PORT` |
| Session ends with "account can write" | The account has write rights. This is the safety stop: fix the grants (section 5.5 or 7) |
| Mapping cannot be locked: "code value(s) unresolved" | Open *Code lists* and map each raw code, for example `CHAR` → `SELF_PAY`. With a vendor schema, use the vendor's card so its code map applies |
| Many review or unmapped fields on a vendor schema | Wrong card; use the matching vendor card (section 5.4) |
| `docker compose up` fails: `set SMARTAUDIT_RO_PASSWORD` | Create `deploy/database/.env` from `.env.example` |
| Image pull `429 Too Many Requests` | Use the mirror in section 5.2 |
| Restored dump but no data change on restart | Init scripts run only on an empty volume: `docker compose down -v` |
| Activity tab shows "chain broken at N" | The log file was edited, truncated or mixed with another file. Keep the file as evidence, move it aside and start a new log |
| Browser test cannot find Chromium | `npx playwright install chromium` |

# 11. Known limitations

* The sandbox and dev data are synthetic and built to be found, so recall of 339/339 proves the plumbing, not field accuracy. Real schemas need template work, human review and local rules (bundled supplies, per-diem payers, unit-of-measure conversions).
* Oracle, HANA and SQL Server connectors have not been verified against a live engine (section 7). The Workday connector is planned.
* `setup_dev.sh` is for Linux and macOS. On Windows, use options B or C. The Windows file-lock path of the activity log (`msvcrt`) is implemented but was not exercised in this build.
* Sign-in is a single factor (email OTP); a second factor is on the roadmap. There is no packaged or code-signed Windows build yet.

# Appendix A. Screens from the verified runs

![Connector step in the dev profile: SAP card, engine PostgreSQL, five green checks, the write probe refused by the read-only transaction](docs/screenshots/dev_connector_postgres.png)

![Mapping: the SAP template maps 72/72 fields; the planted site customisation ZZBILLABLE is held for review](docs/screenshots/08_mapping_item_review.png)

![Home-grown HIS: the CTO maps the unresolved payer code CHAR to SELF_PAY before the mapping can be locked](docs/screenshots/18_his_code_mapped_by_cto.png)

![Executive summary in the dev profile (PostgreSQL): 339 findings, expected recovery 455,911, scorecard by area](docs/screenshots/dev_report_summary.png)

![Finding drawer: evidence with pseudonymised encounter token, suggested adjustment, owner and due date](docs/screenshots/13_report_finding_drawer.png)

![Activity log with the hash chain verified](docs/screenshots/16_report_activity.png)
