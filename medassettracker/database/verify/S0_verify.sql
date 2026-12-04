-- =============================================================================
-- S0_verify.sql - stage 0 database exit check (E02-07)
-- Roles, extensions, encryption, audit, tenant context functions, user store.
-- Run as mat_owner:   psql -U mat_owner -d medassettracker -f S0_verify.sql
-- Prints PASS / FAIL / SKIP per check and exits non-zero on any FAIL.
-- =============================================================================
\ir _header.inc

-- roles (E02-03)
SELECT pg_temp.chk('S0-01', 'Roles mat_owner, mat_app, mat_app_role, mat_reporting, mat_auditor exist',
  (SELECT count(*) FROM pg_roles WHERE rolname IN ('mat_owner','mat_app','mat_app_role','mat_reporting','mat_auditor')) = 5);
SELECT pg_temp.chk('S0-02', 'mat_app is not superuser and cannot create roles or databases',
  EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mat_app' AND NOT rolsuper AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolbypassrls));
SELECT pg_temp.chk('S0-03', 'mat_app is a member of mat_app_role and not of mat_owner',
  pg_has_role('mat_app', 'mat_app_role', 'MEMBER') AND NOT pg_has_role('mat_app', 'mat_owner', 'MEMBER'));
SELECT pg_temp.chk('S0-04', 'mat_app cannot CREATE in schema mat (no DDL)',
  NOT has_schema_privilege('mat_app', 'mat', 'CREATE'));
SELECT pg_temp.chk('S0-05', 'mat_app cannot CREATE in the database',
  NOT has_database_privilege('mat_app', current_database(), 'CREATE'));
SELECT pg_temp.chk('S0-06', 'Schema mat is owned by mat_owner',
  (SELECT nspowner::regrole::text FROM pg_namespace WHERE nspname = 'mat') = 'mat_owner');
SELECT pg_temp.chk('S0-07', 'All tables in schema mat are owned by mat_owner',
  NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
               WHERE n.nspname = 'mat' AND c.relkind IN ('r','v','p') AND c.relowner::regrole::text <> 'mat_owner'));
SELECT pg_temp.chk('S0-08', 'Reporting role has no write privilege on any table',
  NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
               WHERE n.nspname = 'mat' AND c.relkind = 'r'
                 AND (has_table_privilege('mat_reporting', c.oid, 'INSERT') OR has_table_privilege('mat_reporting', c.oid, 'UPDATE')
                      OR has_table_privilege('mat_reporting', c.oid, 'DELETE'))));

-- extensions (E02-01)
SELECT pg_temp.chk('S0-10', 'pgcrypto installed', EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pgcrypto'));
SELECT pg_temp.chk('S0-11', 'pg_trgm installed', EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_trgm'));
SELECT CASE WHEN EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pgaudit')
            THEN pg_temp.chk('S0-12', 'pgaudit installed and preloaded', current_setting('shared_preload_libraries') LIKE '%pgaudit%')
            ELSE pg_temp.skip('S0-12', 'pgaudit installed and preloaded', 'not available on this engine (community PostgreSQL)') END;
SELECT CASE WHEN EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pgaudit')
            THEN pg_temp.chk('S0-13', 'pgaudit logs DDL and ROLE for this database',
                   EXISTS (SELECT 1 FROM pg_db_role_setting s JOIN pg_database d ON d.oid = s.setdatabase
                            WHERE d.datname = current_database() AND s.setrole = 0
                              AND array_to_string(s.setconfig, ',') LIKE '%pgaudit.log=ddl,role%'))
            ELSE pg_temp.skip('S0-13', 'pgaudit logs DDL and ROLE for this database', 'pgaudit not installed') END;
SELECT CASE WHEN EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pgaudit')
            THEN pg_temp.chk('S0-14', 'Object audit role mat_auditor covers writes on audit_event',
                   has_table_privilege('mat_auditor', 'mat.audit_event', 'INSERT'))
            ELSE pg_temp.skip('S0-14', 'Object audit role mat_auditor covers writes on audit_event', 'pgaudit not installed') END;

-- encryption at rest (E02-04)
SELECT CASE WHEN EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_tde')
            THEN pg_temp.chk('S0-20', 'pg_tde principal key configured for this database',
                   (SELECT key_name FROM pg_tde_key_info()) IS NOT NULL)
            ELSE pg_temp.skip('S0-20', 'pg_tde principal key configured', 'pg_tde not available - use an encrypted volume (LUKS)') END;
DO $$
DECLARE v_plain text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_tde') THEN
    SELECT string_agg(c.relname, ', ') INTO v_plain
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'mat' AND c.relkind = 'r' AND NOT pg_tde_is_encrypted(c.oid);
    PERFORM pg_temp.chk('S0-21', 'Every table in schema mat is encrypted (tde_heap)', v_plain IS NULL, v_plain);
  ELSE
    PERFORM pg_temp.skip('S0-21', 'Every table in schema mat is encrypted (tde_heap)', 'pg_tde not available');
  END IF;
END $$;
SELECT CASE WHEN current_setting('ssl') = 'on'
            THEN pg_temp.chk('S0-22', 'Server TLS enabled', true)
            ELSE pg_temp.skip('S0-22', 'Server TLS enabled', 'ssl=off (acceptable in local dev only; preprod requires hostssl)') END;

-- application audit table (E02-05, E04-04)
SELECT pg_temp.chk('S0-30', 'audit_event exists with hash chain columns',
  (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'mat' AND table_name = 'audit_event'
     AND column_name IN ('prev_hash', 'row_hash', 'seq')) = 3);
SELECT pg_temp.chk('S0-31', 'audit_event is insert-only for mat_app (no UPDATE/DELETE/TRUNCATE)',
  has_table_privilege('mat_app', 'mat.audit_event', 'INSERT')
  AND NOT has_table_privilege('mat_app', 'mat.audit_event', 'UPDATE')
  AND NOT has_table_privilege('mat_app', 'mat.audit_event', 'DELETE')
  AND NOT has_table_privilege('mat_app', 'mat.audit_event', 'TRUNCATE'));
SELECT pg_temp.chk('S0-32', 'audit_event immutability triggers present',
  (SELECT count(*) FROM pg_trigger WHERE tgrelid = 'mat.audit_event'::regclass
     AND tgname IN ('audit_event_no_update', 'audit_event_no_truncate', 'audit_event_chain')) = 3);

-- tenant session context (E02-06)
SELECT pg_temp.chk('S0-40', 'Context functions are SECURITY DEFINER with fixed search_path',
  (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'mat' AND p.proname IN ('set_tenant', 'set_platform', 'set_actor', 'clear_context')
      AND p.prosecdef AND array_to_string(p.proconfig, ',') LIKE '%search_path=%') = 4);
SELECT pg_temp.chk('S0-41', 'Unset context returns zero rows (fail closed) on app_user',
  (SELECT count(*) FROM mat.app_user) = 0);
SELECT pg_temp.chk('S0-42', 'mat_shared_tables registry exists and lists shared tables',
  (SELECT count(*) FROM mat.mat_shared_tables) >= 1);

-- user store (E03-01)
SELECT pg_temp.chk('S0-50', 'app_user table and mat.create_user / mat.set_password functions exist',
  to_regclass('mat.app_user') IS NOT NULL
  AND to_regprocedure('mat.create_user(bigint,text,text,text,text[],text,boolean,boolean,boolean)') IS NOT NULL
  AND to_regprocedure('mat.set_password(bigint,text,boolean)') IS NOT NULL);
SELECT pg_temp.chk('S0-51', 'Stored password hashes are BCrypt cost >= 12',
  NOT EXISTS (SELECT 1 FROM mat.auth_lookup('nobody@nowhere') x)   -- function callable
  AND (SELECT count(*) FROM (SELECT mat.set_platform()) s, mat.app_user u WHERE u.password_hash !~ '^\$2[aby]\$1[2-9]\$') = 0);
SELECT mat.clear_context();

-- Flyway conventions (E02-02)
DO $$
BEGIN
  IF to_regclass('mat.flyway_schema_history') IS NOT NULL THEN
    PERFORM pg_temp.chk('S0-60', 'All applied migrations follow V<stage>_<n>__<desc>.sql and succeeded',
      NOT EXISTS (SELECT 1 FROM mat.flyway_schema_history
                   WHERE type = 'SQL' AND (script !~ '^V[0-9]+_[0-9]+__[a-z0-9_]+\.sql$' OR NOT success)));
    PERFORM pg_temp.chk('S0-61', 'Migrations were applied by mat_owner',
      NOT EXISTS (SELECT 1 FROM mat.flyway_schema_history WHERE installed_by <> 'mat_owner'));
  ELSE
    PERFORM pg_temp.skip('S0-60', 'Flyway history present', 'schema applied without Flyway');
  END IF;
END $$;

\ir _footer.inc
