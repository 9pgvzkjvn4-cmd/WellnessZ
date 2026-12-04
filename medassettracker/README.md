# MedAssetTracker Universal Edition 1.0.0

This is a multi-tenant system for managing the life of medical equipment. It covers:

- facility on-boarding through a 6-step wizard
- the asset register, with QR labels and scanning
- planned maintenance, calibration and safety-check work orders, with sign-off under separation of duties
- field trips with an offline work pack and conflict-aware sync
- documents and expiry reminders
- recalls
- procurement with stock check and acceptance
- controlled disposal
- dashboards and replacement planning
- a hash-chained audit trail, a REST API and signed webhooks

| Layer | Technology |
|---|---|
| Application | Java 21, Spring Boot 3.5, Thymeleaf + Bootstrap 5 (LTR and RTL), packaged as a WAR for Apache Tomcat 10.1 at context path `/medassettracker` |
| Database | Percona Distribution for PostgreSQL 17: pg_tde (encryption at rest), pgaudit, row-level security on every tenant table |
| Schema | Flyway: 22 schema and master-data migrations (stages S0–S4) plus 2 demo-data migrations loaded only in dev/local/sandbox |
| Languages | English and Arabic (full translation, right-to-left layout) |

## Quick start (single developer, Docker)

```bash
cd deploy
cp .env.example .env
docker compose up -d --build
```

Open <http://localhost:8080/medassettracker> and sign in as `biomed_head@GEMS` with password `dev`. Mail is caught at <http://localhost:8025>.

The first start creates the database and roles and enables encryption. It then applies every migration and loads the master data and the demo tenants GEMS, SAMC and SOLO. This takes about 1–2 minutes.

## What is in this package

| Folder | Contents |
|---|---|
| `app/` | `medassettracker.war`, the deployable artefact |
| `database/bootstrap/` | One-time server bootstrap: roles, database, extensions, pg_tde key provider |
| `database/migrations/` | The schema and master-data migrations (read-only copy; the WAR carries the same files) |
| `database/demo-data/` | Dev/sandbox demo tenants, users and history (never loaded in pre-prod) |
| `database/scripts/` | `db-install`, `db-migrate`, `db-create-platform-admin`, `db-verify`, `db-backup`, `db-restore`, `db-reset-dev` |
| `database/verify/` | Stage exit checks S0–S4 |
| `database/config/` | `postgresql.conf` / `pg_hba.conf` templates for dev and pre-prod |
| `deploy/` | Docker Compose stack, Tomcat `setenv.sh` / `setenv.bat` examples |
| `docs/` | **Deployment guide (PDF and Markdown)**, dev users, backlog coverage |
| `source/` | Complete source code, Maven build and master-data generator |
| `tests/` | `smoke.py` (route and role smoke test) and `flows.py` (48 end-to-end business checks) |

Start with the deployment guide: **[docs/MedAssetTracker_Deployment_Guide.pdf](docs/MedAssetTracker_Deployment_Guide.pdf)** (same content as [docs/DEPLOYMENT_GUIDE.md](docs/DEPLOYMENT_GUIDE.md); dev sign-ins are its Appendix A). Demo sign-ins are in [docs/DEV_USERS.md](docs/DEV_USERS.md). [docs/BACKLOG_COVERAGE.md](docs/BACKLOG_COVERAGE.md) shows what is built and what is not.

## Build from source

```bash
cd source
./mvnw -B clean package          # unit tests + target/medassettracker.war
./mvnw -B -Pit test              # + Testcontainers database isolation tests (needs Docker)
tools/build-dist.sh              # rebuilds this zip (run from the source root)
```
