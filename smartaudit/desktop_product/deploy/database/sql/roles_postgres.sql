-- SmartAudit Desktop: read-only audit account for PostgreSQL.
-- Run as a database owner or superuser, connected to the audited database:
--   psql -d smartaudit_dev -v ro_password='...' -v dbname=smartaudit_dev -f roles_postgres.sql
-- For a hospital replica, change the schema list in the DO block to the schemas SmartAudit may read.
\set ON_ERROR_STOP on

SELECT NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'smartaudit_ro') AS need_role \gset
\if :need_role
CREATE ROLE smartaudit_ro LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION;
\endif
ALTER ROLE smartaudit_ro WITH LOGIN PASSWORD :'ro_password' CONNECTION LIMIT 5;
ALTER ROLE smartaudit_ro IN DATABASE :"dbname" SET default_transaction_read_only = on;
ALTER ROLE smartaudit_ro IN DATABASE :"dbname" SET statement_timeout = '10min';

REVOKE ALL ON DATABASE :"dbname" FROM PUBLIC;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT CONNECT ON DATABASE :"dbname" TO smartaudit_ro;

DO $$
DECLARE s text;
BEGIN
  FOREACH s IN ARRAY ARRAY['sap_s4hana', 'oracle_health', 'epic_clarity', 'infor_cloudsuite', 'homegrown_his'] LOOP
    IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = s) THEN
      EXECUTE format('REVOKE ALL ON SCHEMA %I FROM PUBLIC', s);
      EXECUTE format('GRANT USAGE ON SCHEMA %I TO smartaudit_ro', s);
      EXECUTE format('GRANT SELECT ON ALL TABLES IN SCHEMA %I TO smartaudit_ro', s);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA %I GRANT SELECT ON TABLES TO smartaudit_ro', s);
    END IF;
  END LOOP;
END $$;

-- Check: every privilege the account holds must be SELECT.
SELECT table_schema, privilege_type, count(*) AS tables
FROM information_schema.table_privileges WHERE grantee = 'smartaudit_ro'
GROUP BY 1, 2 ORDER BY 1, 2;
