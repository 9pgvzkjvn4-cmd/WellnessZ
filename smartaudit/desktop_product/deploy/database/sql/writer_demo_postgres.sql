-- NEGATIVE TEST ONLY. Creates smartaudit_writer_demo, an account that CAN write to homegrown_his,
-- so testers can see SmartAudit refuse it (the connector write probe succeeds and the session ends).
-- Never create this account on a hospital system.
--   psql -d smartaudit_dev -v writer_password='...' -v dbname=smartaudit_dev -f writer_demo_postgres.sql
\set ON_ERROR_STOP on
SELECT NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'smartaudit_writer_demo') AS need_role \gset
\if :need_role
CREATE ROLE smartaudit_writer_demo LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE;
\endif
ALTER ROLE smartaudit_writer_demo WITH LOGIN PASSWORD :'writer_password';
GRANT CONNECT ON DATABASE :"dbname" TO smartaudit_writer_demo;
GRANT USAGE, CREATE ON SCHEMA homegrown_his TO smartaudit_writer_demo;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA homegrown_his TO smartaudit_writer_demo;
