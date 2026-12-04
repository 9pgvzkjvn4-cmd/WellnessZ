-- =============================================================================
-- MedAssetTracker - database bootstrap step 01 (run ONCE, as a superuser, connected
-- to the application database). Stories E02-01, E02-04, E02-05.
--
--   psql -v ON_ERROR_STOP=1 -U postgres -d medassettracker \
--        -v tde_keyring=/data/db/pg_tde_keyring.per -f 01_extensions_tde.sql
--
-- * pgcrypto        - BCrypt hashes (mat.create_user / mat.set_password), SHA-256 audit chain
-- * pg_stat_statements - performance tuning (E23-08), if preloaded
-- * pgaudit         - DDL / ROLE logging and object audit of writes on audit tables
-- * pg_tde          - transparent data encryption; every table Flyway creates afterwards
--                     uses the tde_heap access method (database default)
-- pgaudit and pg_tde need shared_preload_libraries = 'pg_tde,pgaudit' (see
-- database/config/postgresql.dev.conf). If the engine is community PostgreSQL they are
-- skipped with a NOTICE and S0_verify reports them as SKIP (documented alternative:
-- community PostgreSQL on a LUKS-encrypted volume).
-- =============================================================================
\set ON_ERROR_STOP on

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS pg_trgm;      -- fuzzy catalogue matching (E11-01) and search (E10-06)

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pg_stat_statements')
     AND current_setting('shared_preload_libraries') LIKE '%pg_stat_statements%' THEN
    CREATE EXTENSION IF NOT EXISTS pg_stat_statements;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pgaudit')
     AND current_setting('shared_preload_libraries') LIKE '%pgaudit%' THEN
    CREATE EXTENSION IF NOT EXISTS pgaudit;
    RAISE NOTICE 'pgaudit enabled';
  ELSE
    RAISE NOTICE 'pgaudit not available/preloaded - skipped (S0_verify will report SKIP)';
  END IF;
END $$;

-- pgaudit settings for this database (E02-05): DDL + ROLE classes, object audit via mat_auditor
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pgaudit') THEN
    EXECUTE format('ALTER DATABASE %I SET pgaudit.log = %L', current_database(), 'ddl,role');
    EXECUTE format('ALTER DATABASE %I SET pgaudit.role = %L', current_database(), 'mat_auditor');
    EXECUTE format('ALTER DATABASE %I SET pgaudit.log_relation = %L', current_database(), 'on');
  END IF;
END $$;

-- pg_tde (E02-04): file keyring in dev; switch to Vault/OpenBao or KMIP in production (E26-05)
\o /dev/null
SELECT set_config('mat.bootstrap_keyring', :'tde_keyring', false);
\o

DO $$
DECLARE
  v_keyring text := current_setting('mat.bootstrap_keyring');
BEGIN
  IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pg_tde')
     AND current_setting('shared_preload_libraries') LIKE '%pg_tde%' THEN
    CREATE EXTENSION IF NOT EXISTS pg_tde;
    IF NOT EXISTS (SELECT 1 FROM pg_tde_list_all_database_key_providers() WHERE name = 'mat-file-vault') THEN
      PERFORM pg_tde_add_database_key_provider_file('mat-file-vault', v_keyring);
    END IF;
    BEGIN
      PERFORM pg_tde_create_key_using_database_key_provider('mat-principal-key', 'mat-file-vault');
    EXCEPTION WHEN OTHERS THEN
      RAISE NOTICE 'principal key already exists: %', SQLERRM;
    END;
    PERFORM pg_tde_set_key_using_database_key_provider('mat-principal-key', 'mat-file-vault');
    EXECUTE format('ALTER DATABASE %I SET default_table_access_method = %L', current_database(), 'tde_heap');
    GRANT EXECUTE ON FUNCTION pg_tde_key_info() TO mat_owner;            -- S0_verify
    RAISE NOTICE 'pg_tde enabled: new tables default to tde_heap (keyring %)', v_keyring;
  ELSE
    RAISE NOTICE 'pg_tde not available/preloaded - skipped (use an encrypted volume; S0_verify will report SKIP)';
  END IF;
END $$;

-- mat_owner needs to create objects in the database (schema creation happens in V0_0)
DO $$ BEGIN EXECUTE format('GRANT CREATE ON DATABASE %I TO mat_owner', current_database()); END $$;
