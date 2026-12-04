# MedAssetTracker 1.0.0: deployment guide

This guide covers four installation paths:

| # | Path | Who | Time |
|---|---|---|---|
| A | **Docker quick start**: the whole dev stack on one machine | A single developer, testers, demos | 10 min |
| B | **Native developer install**: PostgreSQL in Docker or installed locally, app from your IDE or `java -jar` | Developers changing code | 20 min |
| C | **Pre-prod**: Linux database server and Windows Server (or Linux) Tomcat host (backlog E24) | Ops / DBA | 1–2 h |
| D | **Sandbox**: pre-prod build plus demo data for client demos (E25) | Ops | 30 min |

The guide then covers operations (migrations, verification, backup and restore, upgrades), configuration reference, security notes, testing and troubleshooting.

---

## 1. What you deploy

```
              browser (EN / AR-RTL)             REST clients (X-API-Key)        webhook receivers
                     │  HTTPS                          │                               ▲ HMAC-SHA256 signed
                     ▼                                 ▼                               │
        ┌──────────────────────────────────────────────────────────────────────────────┴───┐
        │ Apache Tomcat 10.1  ·  Java 21  ·  /medassettracker  (medassettracker.war)        │
        │ Spring Boot 3.5 · Spring Security · Thymeleaf · Flyway · background jobs          │
        └───────────────┬───────────────────────────────────────────────┬──────────────────┘
                        │ JDBC (TLS in pre-prod) as mat_app              │ SMTP          │ files
                        ▼                                                ▼               ▼
        ┌───────────────────────────────────────────┐          mail relay      document store
        │ Percona Distribution for PostgreSQL 17    │                          (MAT_STORAGE_FS_ROOT)
        │ pg_tde (encryption at rest) · pgaudit     │
        │ RLS on every tenant table · audit chain   │
        └───────────────────────────────────────────┘
```

### Database roles

All four roles are created by `database/bootstrap/00_cluster_roles.sql`.

| Role | Login | Used by | Rights |
|---|---|---|---|
| `mat_owner` | yes | Flyway / `db-migrate.sh`, DBA | Owns schema `mat` (DDL) |
| `mat_app` | yes | The running application | DML only, always subject to row-level security. Without a tenant context it sees **zero rows** |
| `mat_reporting` | yes | BI tools | Read-only on the `rpt_*` reporting views, per tenant |
| `mat_auditor` | no | pgaudit object audit | — |

### Application profiles

Set the profile with `SPRING_PROFILES_ACTIVE`.

| Profile | Demo data (`db/demo`) | Default passwords | Mail | Notes |
|---|---|---|---|---|
| `dev` | yes | yes (dev values) | on, to Mailpit | The Docker stack's profile |
| `local` | yes | yes (dev values) | on | Laptop against `localhost:5432`, DEBUG logging |
| `sandbox` | yes | **no**: must come from the environment | configurable | Client demos, HSTS on |
| `preprod` | **never** | **no** | configurable | Secure cookies and HSTS. **EnvironmentGuard refuses to start if any demo user or tenant exists**, or if `preprod` is combined with another profile |

---

## 2. Path A: Docker quick start (single developer)

**Prerequisites:**
- Docker Desktop 4.x or Docker Engine 24+ with Compose v2
- 4 GB RAM free
- Free ports 8080, 5432 and 8025. You can change them in `.env`.

```bash
unzip medassettracker-1.0.0.zip
cd medassettracker-1.0.0/deploy
cp .env.example .env
docker compose up -d --build
docker compose logs -f app
```

Wait until the log shows `Started MedAssetTrackerApplication` and `DEMO DATA PRESENT`.

| What | URL / sign-in |
|---|---|
| Application | <http://localhost:8080/medassettracker>, e.g. `biomed_head@GEMS` / `dev` |
| Mail catcher (Mailpit) | <http://localhost:8025> |
| OpenAPI | <http://localhost:8080/medassettracker/swagger-ui.html> |
| Health | <http://localhost:8080/medassettracker/actuator/health> |
| Database | `localhost:5432`, database `medassettracker`; users `mat_owner` / `mat_app` / `postgres` with the `.env` passwords |

All sign-ins are listed in [DEV_USERS.md](DEV_USERS.md).

**What happens on first start:**
1. The `db` container initialises an empty volume. It runs `deploy/db-init/00-bootstrap.sh`, which runs `database/bootstrap/*.sql` and does the following:
   - creates the roles and the database
   - creates the extensions pgcrypto, pg_trgm, pg_stat_statements, pgaudit and pg_tde
   - adds a file key provider and principal key
   - makes `tde_heap` the default table access method, so every application table is encrypted at rest
2. The `app` container (Tomcat 10.1 + Java 21) deploys the WAR. Flyway, connecting as `mat_owner`, applies the 22 schema and master-data migrations, then the 2 demo-data migrations.
3. **Master data** comes from the migrations:
   - 249 countries, with time zone, currency and language defaults
   - 262 health-facility registration authorities with number-format rules
   - 397 device types in the global catalogue (GMDN-neutral codes, risk class, life expectancy, PM interval)
   - 994 maintenance templates
   - 112 checklist templates with 396 items, including IEC 62353 electrical safety
   - 27 universal role templates with 234 role–permission grants, 40 permissions, 68 RACI defaults and 11 separation-of-duties rules
   - 17 document types
   - asset statuses and the allowed transitions between them
   - 16 clinical capabilities
   - 11 lifecycle tabs
   - approval-threshold defaults
4. **Dev demo data:**
   - tenants GEMS, SAMC and SOLO
   - about 106 sites and 487 rooms
   - 1,955 assets with QR tags
   - 4,650 maintenance schedules
   - about 6,400 work orders (history plus backlog)
   - 138 fault reports
   - recalls, service contracts, test equipment, documents and an audit trail
   - one user per role

**Day-to-day commands** (run in `deploy/`):

```bash
docker compose ps
```

```bash
docker compose logs -f app
```

```bash
docker compose restart app
```

Stop the stack and keep the data:

```bash
docker compose down
```

Wipe everything. The next `up` rebuilds the database from scratch:

```bash
docker compose down -v
```

Open psql as the superuser:

```bash
docker compose exec db psql -U postgres -d medassettracker
```

**Using a new WAR.** Copy it to `app/medassettracker.war`, or set `WAR_PATH` in `.env`, for example `WAR_PATH=source/target/medassettracker.war`. Then run:

```bash
docker compose up -d --build app
```

> **Docker Hub rate limit (HTTP 429 when pulling `tomcat`).** Set `TOMCAT_IMAGE=public.ecr.aws/docker/library/tomcat:10.1-jdk21-temurin` in `.env`. It is the same official image, mirrored by AWS.

---

## 3. Path B: native developer install (macOS / Linux / Windows with WSL)

**Prerequisites:**
- JDK 21 (Temurin recommended)
- Docker, *or* a local Percona Distribution for PostgreSQL 17 with the `percona-pg_tde17` and `percona-pgaudit17` packages
- `psql` client 17
- Python 3.10+ with `requests` (only for the test scripts)

### 3.1 Database

**Option 1: only the database container** (recommended):

```bash
cd deploy
cp .env.example .env
docker compose up -d db mailpit
```

**Option 2: a local Percona 17 server.** First copy the settings from `database/config/postgresql.dev.conf` into `postgresql.conf`. At minimum you need:

```
shared_preload_libraries = 'pg_tde,pgaudit,pg_stat_statements'
```

Restart the server, then run:

```bash
cd database/scripts
export PGHOST=localhost PGPORT=5432 PGPASSWORD=<postgres password>
export MAT_DB_OWNER_PASSWORD=owner_dev_pw MAT_DB_APP_PASSWORD=app_dev_pw MAT_DB_REPORTING_PASSWORD=rpt_dev_pw
export MAT_TDE_KEYRING=/usr/local/var/postgresql@17/pg_tde_keyring.per   # a path the server can write
./db-install.sh
```

### 3.2 Application

From an IDE, run `com.medassettracker.MedAssetTrackerApplication` with the environment variable `SPRING_PROFILES_ACTIVE=local`.

From the command line:

```bash
cd source
./mvnw -B package -DskipTests
SPRING_PROFILES_ACTIVE=local java -jar target/medassettracker.war
```

Or run the prebuilt WAR from the package root:

```bash
SPRING_PROFILES_ACTIVE=local java -jar app/medassettracker.war
```

The application listens on <http://localhost:8080/medassettracker>. The executable WAR embeds Tomcat for development; the same WAR deploys unchanged into an external Tomcat 10.1. On first start, Flyway creates the schema and loads master and demo data. Templates reload without a restart because `spring.thymeleaf.cache=false` in dev and local.

**Reset the dev database** (drops it, recreates it, and reloads demo data on the next start):

```bash
SPRING_PROFILES_ACTIVE=dev database/scripts/db-reset-dev.sh
```

### 3.3 Regenerating master data (optional)

`source/tools/seed/generate_master_data.py` produces the catalogue and reference seed migrations (`V1_8`, `V1_9`, `V2_3`) from `catalogue_data.py`. Edit the data and regenerate. Then add a **new** migration (for example `V4_2__catalogue_update.sql`). Never edit an applied migration: Flyway validates checksums.

---

## 4. Path C: pre-prod (Linux DB server + Windows Server application host)

This follows backlog items E24-02 to E24-06. Example addresses: DB server `10.0.10.10`, application server `10.0.10.20`, BI server `10.0.10.30`.

### 4.1 Linux database server (RHEL / Rocky / Alma 9 or Ubuntu 22.04/24.04)

1. **Install Percona Distribution for PostgreSQL 17** from the Percona repository:

   ```bash
   sudo yum install -y https://repo.percona.com/yum/percona-release-latest.noarch.rpm      # Ubuntu: percona-release .deb
   sudo percona-release setup ppg-17
   sudo yum install -y percona-postgresql17-server percona-postgresql17-contrib percona-pg_tde17 percona-pgaudit17
   sudo /usr/pgsql-17/bin/postgresql-17-setup initdb
   ```

2. **Configure the server.**
   - Merge `database/config/postgresql.preprod.conf` into `postgresql.conf`. It sets preload libraries, TLS, SCRAM, WAL archiving, logging and pgaudit. Size `shared_buffers` and `effective_cache_size` to the machine.
   - Replace `pg_hba.conf` with `database/config/pg_hba.preprod.conf`. Adjust the IP addresses: only the application host may connect as `mat_app` / `mat_owner`, and only the BI host as `mat_reporting`. All connections are `hostssl` + `scram-sha-256`.
   - Install the TLS certificate and key at the paths named in the config. The key must be `chmod 600` and owned by `postgres`.
   - Firewall: allow 5432/tcp only from `10.0.10.20` and `10.0.10.30`.
   - Restart PostgreSQL.

3. **Bootstrap.** Run as `postgres` on the server, or remotely as a superuser. Generate strong unique passwords and keep them in your secrets manager.

   ```bash
   export PGHOST=localhost PGPASSWORD=<superuser password>
   export MAT_DB_OWNER_PASSWORD='…' MAT_DB_APP_PASSWORD='…' MAT_DB_REPORTING_PASSWORD='…'
   export MAT_TDE_KEYRING=/var/lib/pgsql/17/pg_tde_keyring.per     # see section 7.1 about Vault/KMIP
   database/scripts/db-install.sh
   ```

4. **Apply migrations** with the release WAR. `db-migrate.sh` needs Java 21 on the machine that runs it. Use the DB server, the app server through Git Bash/WSL, or any admin host.

   ```bash
   export MAT_DB_URL='jdbc:postgresql://10.0.10.10:5432/medassettracker?sslmode=verify-full'
   export MAT_DB_OWNER_PASSWORD='…' SPRING_PROFILES_ACTIVE=preprod
   database/scripts/db-migrate.sh app/medassettracker.war
   ```

   The WAR starts in migrate-only mode on a random local port, applies pending migrations as `mat_owner` and exits with status 0. With `preprod`, **no demo data** is loaded.

5. **Verify the stage exit checks:**

   ```bash
   PGPASSWORD=<mat_owner password> database/scripts/db-verify.sh
   ```

   Every check must show PASS, and the script ends with `ALL STAGES PASSED`.

6. **Create the first platform administrator.** A clean database has no users.

   ```bash
   PGPASSWORD=<mat_owner password> database/scripts/db-create-platform-admin.sh platform.admin "Platform Administrator" ops@example.org
   ```

   This account signs in as `platform.admin@PLATFORM` and must change its password at first sign-in. From **Platform → Tenants** it creates each facility tenant together with that tenant's first facility administrator. The temporary password is shown once.

7. **Backups.** `db-backup.sh` produces a logical dump and is suitable for drills and small sites. For PITR, configure pgBackRest and point `archive_command` at it (section 6.3).

### 4.2 Windows Server application host (Windows Server 2019/2022)

1. **Install Java 21.** Use Eclipse Temurin JDK 21 x64 MSI and tick *Set JAVA_HOME*.

2. **Install Apache Tomcat 10.1.** Use the *32-bit/64-bit Windows Service Installer* from tomcat.apache.org, for example to `C:\Tomcat10.1`. Run it as a dedicated low-privilege service account, for example `svc-medasset`, through *Services → Log On*.

3. **Remove the sample apps:**

   ```bat
   rmdir /s /q C:\Tomcat10.1\webapps\ROOT C:\Tomcat10.1\webapps\docs C:\Tomcat10.1\webapps\examples C:\Tomcat10.1\webapps\host-manager C:\Tomcat10.1\webapps\manager
   ```

4. **Create the document store,** for example `D:\MedAssetTracker\documents`, and grant *Modify* only to the service account.

5. **Configure the environment.**
   - *Service installation (recommended).* Open `C:\Tomcat10.1\bin\tomcat10w.exe //ES//Tomcat10`. On the **Java** tab:
     - Add these lines under *Java Options*, one per line:
       - `-Dspring.profiles.active=preprod`
       - `-Duser.timezone=UTC`
       - `-Dfile.encoding=UTF-8`
     - Set *Initial memory pool* to `1024` and *Maximum* to `2048`.
     - Set the `MAT_*` variables from `deploy/tomcat/setenv.bat` as **system environment variables** visible to the service account. Then restrict who can read them: alternatively, keep the passwords in a vault and inject them at service start.
   - *Console installation.* Copy `deploy/tomcat/setenv.bat` to `C:\Tomcat10.1\bin\setenv.bat`, edit the values, and restrict the file's ACL to Administrators and the service account.
   - Keep `MAT_FLYWAY_ENABLED=false`. Migrations run in step 4.1-4, so the application host never holds the `mat_owner` password.

6. **Trust the database CA** for `sslmode=verify-full`. Either import the CA into the JDK trust store:

   ```bat
   keytool -importcert -cacerts -alias mat-db-ca -file db-ca.crt
   ```

   or put `root.crt` in `%APPDATA%\postgresql\` of the service account.

7. **Enable HTTPS.** Either put a reverse proxy in front of Tomcat (IIS with ARR, or nginx), or configure a Tomcat HTTPS connector in `conf\server.xml` with your PKCS#12 certificate. The `preprod` profile sets **secure cookies and HSTS**, so plain HTTP sign-in will not keep a session. Behind a proxy, forward `X-Forwarded-Proto` and `X-Forwarded-For`; the app uses `server.forward-headers-strategy=native`, so add a `RemoteIpValve` to `server.xml`.

8. **Deploy.** Stop the service, copy `app\medassettracker.war` to `C:\Tomcat10.1\webapps\medassettracker.war`, and start the service.

9. **Check:**
   - `https://<host>/medassettracker/actuator/health` returns `{"status":"UP"}`.
   - `logs\catalina.*.log` shows `Pre-production guard passed: no demo identities present`.
   - Sign in as the platform administrator.

10. **Smoke test** (E21-12), from any machine with Python 3:

    ```bash
    MAT_BASE=https://<host>/medassettracker python3 tests/smoke.py
    ```

    This needs a sandbox or dev database, because it signs in with demo users. In pre-prod, check `/actuator/health`, `/login` and a platform sign-in by hand.

**Linux Tomcat host instead of Windows:** use `deploy/tomcat/setenv.sh` (chmod 750, owned by the tomcat user) and a systemd unit for Tomcat 10.1. Every other step is the same.

### 4.3 Release / promotion checklist (E24-04 / E24-05 / E24-06)

1. Back up the database:

   ```bash
   database/scripts/db-backup.sh /backup
   ```

   Keep the `.dump` and its `.sha256`.
2. Stop Tomcat. Migrations are forward-only: the old WAR must not run against a newer schema.
3. Run `db-migrate.sh <new WAR>`. Then run `db-verify.sh`, which must report `ALL STAGES PASSED`.
4. Deploy the new WAR, start Tomcat and check health.
5. Run the smoke checks.
6. **Rollback:** stop Tomcat, run `db-restore.sh <backup>`, redeploy the previous WAR and start Tomcat. Rehearse this once per release cycle; that is the restore drill.

---

## 5. Path D: sandbox (client demos)

Follow path C, with these differences:
- `SPRING_PROFILES_ACTIVE=sandbox` for both `db-migrate.sh` and Tomcat. This loads the demo tenants, users and history.
- Database passwords **must** be supplied. There are no defaults in `sandbox`.
- Every demo user has password `dev`. Expose a sandbox only to invited client users, ideally behind VPN or IP allow-listing.
- Reset to a clean demo between clients:
  1. Drop and recreate the database with `db-install.sh`.
  2. Run `db-migrate.sh` again.
  3. Restart Tomcat.

---

## 6. Database operations

All scripts read `PGHOST`, `PGPORT`, `MAT_DB_NAME` (default `medassettracker`) and `PG_SUPERUSER` (default `postgres`). Passwords come from `PGPASSWORD` or `~/.pgpass`. Scripts never store passwords.

| Script | Purpose | Connects as |
|---|---|---|
| `db-install.sh` | Roles, database, extensions, pg_tde key provider. Idempotent: a re-run only resets role passwords | superuser |
| `db-migrate.sh <war>` | Apply pending Flyway migrations (migrate-only mode), then exit | `mat_owner` |
| `db-create-platform-admin.sh <user>` | First platform administrator for a clean database | `mat_owner` |
| `db-verify.sh [S0..S4]` | Stage exit checks: schema, RLS on every tenant table, grants, encryption, audit chain, seed counts, reporting views | `mat_owner` (`MAT_VERIFY_USER`) |
| `db-backup.sh [dir]` | `pg_dump -Fc` of schema `mat` (data, grants, policies, functions, Flyway history) + SHA-256 | superuser (`MAT_BACKUP_USER`) |
| `db-restore.sh <dump> [db]` | **Destructive.** Asks you to type the database name; drops and recreates the database, re-bootstraps, restores | superuser |
| `db-reset-dev.sh` | Drop and recreate the dev database (dev/local profiles only) | superuser |

### 6.1 Migrations

- **Location.** Schema migrations live in `src/main/resources/db/migration` (`V<major>_<minor>__name.sql`). Dev and sandbox demo data lives in `db/demo` (`V99_x`).
- **Rule.** Never edit an applied migration: add a new version.
- **Who runs Flyway.**
  - In `dev`, `local` and `sandbox`, the application can run Flyway itself on start (`MAT_FLYWAY_ENABLED=true`, the default).
  - In `preprod` and production, run `db-migrate.sh` as a separate deployment step and keep `MAT_FLYWAY_ENABLED=false` on Tomcat.

### 6.2 Verification

`db-verify.sh` prints PASS / FAIL / SKIP per check and exits non-zero on any FAIL. `S0-22` (TLS) is skipped on non-TLS dev connections.

To prove a tenant's audit chain:
- **In the app:** sign in as `auditor@GEMS` and open **Audit → Verify chain**.
- **In SQL** (as `postgres` or `mat_owner`):

  ```sql
  SELECT * FROM mat.verify_audit_chain((SELECT id FROM mat.tenant WHERE code = 'GEMS'), NULL, NULL);
  ```

  `chain_ok = true` means every row's hash links to the previous row.

### 6.3 Backup and restore

`db-backup.sh` / `db-restore.sh` are tested end to end: back up, restore into a new database, then `db-verify.sh` reports ALL STAGES PASSED and audit chains are intact.

- Use **pg_dump 17**. An older client refuses to dump a 17 server, so run the script on the DB server if needed.
- A logical dump contains **decrypted** data, because pg_tde encrypts at rest only. Encrypt backup files and store them off-host.
- **Production PITR:** pgBackRest with `archive_command = 'pgbackrest --stanza=mat archive-push %p'`, full backups weekly plus differential backups daily, a repository on separate storage, and a restore test every month (E26-07).

---

## 7. Configuration reference

The application reads these environment variables. Spring relaxed binding also accepts the property form, for example `-Dmat.jobs.enabled=false`.

| Variable | Default | Meaning |
|---|---|---|
| `SPRING_PROFILES_ACTIVE` | `dev` | `dev` / `local` / `sandbox` / `preprod` |
| `MAT_DB_URL` | `jdbc:postgresql://localhost:5432/medassettracker` | JDBC URL; add `?sslmode=verify-full` in pre-prod |
| `MAT_DB_APP_USER` / `MAT_DB_APP_PASSWORD` | `mat_app` / dev: `app_dev_pw` | Runtime connection |
| `MAT_DB_OWNER_USER` / `MAT_DB_OWNER_PASSWORD` | `mat_owner` / dev: `owner_dev_pw` | Flyway connection (only when Flyway runs) |
| `MAT_FLYWAY_ENABLED` | `true` | Set `false` on pre-prod Tomcat |
| `MAT_DB_POOL_SIZE` | `10` | HikariCP maximum pool size |
| `MAT_STORAGE_FS_ROOT` | `./data/documents` | Document store directory (files are stored by SHA-256 under a tenant folder) |
| `MAT_SMTP_HOST` / `MAT_SMTP_PORT` / `MAT_SMTP_USER` / `MAT_SMTP_PASSWORD` | `localhost` / `1025` | Mail relay |
| `MAT_MAIL_ENABLED` | `false` (`true` in dev/local) | Send queued e-mail notifications |
| `MAT_MAIL_FROM` | `no-reply@medassettracker.local` | Sender address |
| `MAT_BASE_URL` | `http://localhost:8080/medassettracker` | Used for links in e-mails |
| `MAT_JOBS_ENABLED` | `true` | Background jobs: outbox/webhooks every 15 s, schedule generation at 02:15, reminders at 06:00, mail every 30 s |
| `MAT_JOBS_SCHEDULE_CRON` / `MAT_JOBS_REMINDER_CRON` | `0 15 2 * * *` / `0 0 6 * * *` | Override job times (Spring cron, server time zone) |
| `MAT_HSTS` | `true` (sandbox) | HSTS header in sandbox |
| `JAVA_OPTS` / `CATALINA_OPTS` | — | JVM options; use `-Duser.timezone=UTC -Dfile.encoding=UTF-8` |

**Built-in security settings** (`application.yml`, `mat.security.*`):

| Setting | Value |
|---|---|
| Failed sign-ins before lockout | 5 |
| Lockout time | 15 minutes |
| Idle timeout | 30 minutes |
| Sign-in attempts per minute per IP address | 20 |
| Minimum password length | 12 characters |

---

## 8. Security notes

1. **Encryption at rest (pg_tde 2.x).** New tables default to `tde_heap`. The bootstrap uses a **file keyring**, which is acceptable for dev only. For pre-prod and production, switch to a Vault/OpenBao or KMIP key provider (`pg_tde_add_database_key_provider_vault_v2(...)` / `..._kmip(...)`), rotate the principal key, and keep the keyring off the database host (E26-05). Enable `pg_tde.wal_encrypt` once your Percona build supports it in production (it is commented out in `postgresql.preprod.conf`).
2. **Encryption in transit.** Use `ssl = on` with TLS 1.2 or later on the DB server, `sslmode=verify-full` in `MAT_DB_URL`, and HTTPS in front of Tomcat.
3. **Tenant isolation.** RLS is enforced by PostgreSQL for `mat_app`. The application sets the tenant, actor and site context per connection checkout and clears it on return. Without context the role sees nothing. This is covered by the Testcontainers test `DatabaseIsolationContainerTest` and by `flows.py`.
4. **Least privilege.** The runtime uses `mat_app` (DML, RLS). DDL happens only through `db-migrate.sh` as `mat_owner`. BI tools use `mat_reporting` on the `rpt_*` views.
5. **Audit.**
   - Every business change writes a hash-chained `audit_event` per tenant.
   - Signed work orders are immutable: a database trigger enforces this.
   - pgaudit logs DDL and role changes.
6. **Secrets.**
   - Never commit `.env` or `setenv.*` with real values.
   - Choose unique passwords per environment.
   - API keys are stored as SHA-256 hashes, and webhook secrets are shown once.
   - Outgoing webhooks carry `X-MAT-Signature: sha256=<HMAC>`.
7. **Pre-prod guard.** The `preprod` profile refuses to start on a database containing any `is_demo` user or tenant. This was tested: on the dev database it exits with `Refusing to start in preprod: … demo users/tenants exist`.
8. **Not included in 1.0.0:** SSO (Keycloak/AD/Entra OIDC), MFA, a break-glass account, malware scanning of uploads, and S3 storage. See [BACKLOG_COVERAGE.md](BACKLOG_COVERAGE.md). Do not expose this build to the internet as a production system.

---

## 9. Testing the deployment

| Test | Command | Needs |
|---|---|---|
| Unit tests (message bundles EN=AR keys, CSV, webhook HMAC against RFC 4231) | `cd source && ./mvnw -B test` | JDK 21 |
| DB isolation tests (Testcontainers + Percona 17: RLS, cross-tenant insert blocked, signed WO immutable, audit chain) | `./mvnw -B -Pit test` | Docker |
| Stage exit checks | `database/scripts/db-verify.sh` | psql 17 |
| Route/role smoke test (90 checks: every screen per role, least privilege, REST API, OpenAPI) | `python3 tests/smoke.py` | Running dev/sandbox app, `pip install requests` |
| End-to-end flows (48 checks; list below) | `python3 tests/flows.py` | Running dev app plus DB access |

`flows.py` covers:
- SOLO wizard and go-live
- CSV import matched to the catalogue
- user administration and forced password change
- API keys and the REST API, including RLS in the API
- signed webhook delivery
- work-order sign-off under separation of duties
- trip sync with conflict detection
- tenant onboarding and verification

**Settings for the Python tests** (environment variables):

| Variable | Default |
|---|---|
| `MAT_BASE` | `http://localhost:8080/medassettracker` |
| `PGHOST` / `PGPORT` / `PGUSER` / `PGPASSWORD` / `MAT_DB_NAME` | DB access for `flows.py` and the smoke test's data checks |
| `MAT_HOOK_HOST` | `127.0.0.1`. Set `host.docker.internal` when the app runs in Docker, so it can reach the test's webhook receiver on port 9099 |

Example against the Docker stack, run from the package root:

```bash
pip install requests
export MAT_BASE=http://localhost:8080/medassettracker PGHOST=localhost PGPORT=5432 PGUSER=postgres PGPASSWORD=postgres_dev_pw
python3 tests/smoke.py
MAT_HOOK_HOST=host.docker.internal python3 tests/flows.py
```

`flows.py` changes data (it takes SOLO live, creates users and so on). Run `docker compose down -v && docker compose up -d` to start fresh.

**Results for this release:**
- Docker stack: smoke 90/90 and flows 48/48 pass.
- Stage checks S0–S4 all pass.
- Unit tests 5/5 and Testcontainers tests 5/5 pass.
- The backup → restore → verify drill passes.
- A pre-prod migration on a clean database loads 0 demo users and passes the guard.

---

## 10. Troubleshooting

| Symptom | Cause / fix |
|---|---|
| `toomanyrequests` pulling `tomcat:10.1-jdk21-temurin` | Docker Hub rate limit. Set `TOMCAT_IMAGE=public.ecr.aws/docker/library/tomcat:10.1-jdk21-temurin` in `.env` |
| App log: `FATAL: password authentication failed for user "mat_app"` | `.env` passwords changed after the volume was created. The bootstrap runs only on an empty volume. Run `docker compose down -v`, or re-run `db-install.sh`, which resets role passwords |
| `ERROR: extension "pg_tde" … shared_preload_libraries` | Add `pg_tde,pgaudit,pg_stat_statements` to `shared_preload_libraries` and restart PostgreSQL |
| `Refusing to start in preprod: N demo users/tenants exist` | The database was migrated with `dev`/`sandbox`. Rebuild it: `db-install.sh`, then `db-migrate.sh` with `SPRING_PROFILES_ACTIVE=preprod` |
| `Validate failed: Migrations have failed validation` / checksum mismatch | An applied migration file was changed. Restore the original file and add a new version instead |
| Sign-in works but the page returns to `/login` (pre-prod) | Secure cookies over plain HTTP. Use HTTPS, or the proxy is not forwarding `X-Forwarded-Proto` |
| `Too many sign-in attempts` | 20 attempts per minute per IP address. Wait one minute |
| User locked | 5 failed attempts lock for 15 min. Unlock at **Admin → Users → Unlock** |
| User sees no data at all | Missing site access. Grant *all sites* or specific sites at **Admin → Users** |
| `pg_dump: server version mismatch` | Use pg_dump 17, or run `db-backup.sh` on the DB server |
| No e-mails | `MAT_MAIL_ENABLED=true` and the SMTP settings. In dev, check Mailpit. Reminders are generated daily at 06:00 (`MAT_JOBS_REMINDER_CRON`) |
| Webhook stays PENDING / goes DEAD | The receiver is unreachable from the app. Retries back off 2ⁿ minutes and the delivery is marked DEAD after 8 attempts. From Docker, use `host.docker.internal` |
| Port already in use | Change `APP_PORT` / `DB_PORT` / `MAILPIT_UI_PORT` in `.env` |
