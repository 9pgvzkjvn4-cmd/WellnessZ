-- =============================================================================
-- MedAssetTracker - database bootstrap step 00 (run ONCE per cluster, as a superuser)
-- Story E02-01 / E02-03: least-privilege roles and the application database.
--
-- Usage (psql variables carry the passwords, nothing is stored in the repository):
--   psql -v ON_ERROR_STOP=1 -U postgres \
--        -v mat_owner_pw=... -v mat_app_pw=... -v mat_reporting_pw=... \
--        -v db_name=medassettracker -f 00_cluster_roles.sql
--
-- Roles
--   mat_owner      owns the schema; DDL; used ONLY by Flyway (deploy script / dev start-up)
--   mat_app_role   NOLOGIN group holding runtime DML privileges (granted by migrations)
--   mat_app        LOGIN used by the application; member of mat_app_role; no DDL
--   mat_reporting  LOGIN, read-only on reporting views (granted by migration V4_0)
--   mat_auditor    NOLOGIN; pgaudit object-audit role (writes on audit tables are logged)
-- Grants on objects are created by Flyway migrations, never by hand (E02-03).
-- =============================================================================
\set ON_ERROR_STOP on

SELECT format('CREATE ROLE mat_owner LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT', :'mat_owner_pw')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mat_owner') \gexec
SELECT format('ALTER ROLE mat_owner PASSWORD %L', :'mat_owner_pw') \gexec

SELECT 'CREATE ROLE mat_app_role NOLOGIN'
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mat_app_role') \gexec

SELECT format('CREATE ROLE mat_app LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE INHERIT CONNECTION LIMIT 200', :'mat_app_pw')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mat_app') \gexec
SELECT format('ALTER ROLE mat_app PASSWORD %L', :'mat_app_pw') \gexec

SELECT format('CREATE ROLE mat_reporting LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE INHERIT CONNECTION LIMIT 20', :'mat_reporting_pw')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mat_reporting') \gexec
SELECT format('ALTER ROLE mat_reporting PASSWORD %L', :'mat_reporting_pw') \gexec

SELECT 'CREATE ROLE mat_auditor NOLOGIN'
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mat_auditor') \gexec

GRANT mat_app_role TO mat_app;
-- mat_owner must be able to GRANT ... TO mat_app_role / mat_reporting / mat_auditor in migrations
GRANT mat_app_role TO mat_owner WITH ADMIN OPTION;
GRANT mat_reporting TO mat_owner WITH ADMIN OPTION;
GRANT mat_auditor TO mat_owner WITH ADMIN OPTION;
-- verify scripts read shared_preload_libraries / ssl
GRANT pg_read_all_settings TO mat_owner WITH INHERIT TRUE;

SELECT format('CREATE DATABASE %I OWNER mat_owner ENCODING ''UTF8'' TEMPLATE template0', :'db_name')
WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = :'db_name') \gexec

SELECT format('REVOKE ALL ON DATABASE %I FROM PUBLIC', :'db_name') \gexec
SELECT format('GRANT CONNECT, TEMPORARY ON DATABASE %I TO mat_app, mat_reporting', :'db_name') \gexec
SELECT format('ALTER DATABASE %I SET search_path = mat, public', :'db_name') \gexec
SELECT format('ALTER DATABASE %I SET timezone = ''UTC''', :'db_name') \gexec
