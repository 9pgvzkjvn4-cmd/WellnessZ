-- =============================================================================
-- V0_0  Stage S0 - foundation (E02-02, E02-03, E02-06)
-- Runs as mat_owner (Flyway). Schema "mat" is created by Flyway (flyway.schemas=mat).
-- =============================================================================

REVOKE ALL ON SCHEMA mat FROM PUBLIC;
GRANT USAGE ON SCHEMA mat TO mat_app_role, mat_reporting;

-- Runtime privileges are granted to mat_app_role by default on every new table;
-- shared (global) tables are made read-only afterwards with mat.register_shared().
ALTER DEFAULT PRIVILEGES FOR ROLE mat_owner IN SCHEMA mat
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO mat_app_role;
ALTER DEFAULT PRIVILEGES FOR ROLE mat_owner IN SCHEMA mat
  GRANT USAGE, SELECT ON SEQUENCES TO mat_app_role;
ALTER DEFAULT PRIVILEGES FOR ROLE mat_owner
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE mat_owner IN SCHEMA mat
  GRANT EXECUTE ON FUNCTIONS TO mat_app_role;

-- -----------------------------------------------------------------------------
-- Registry of shared reference tables (no tenant_id, read-only for mat_app)
-- -----------------------------------------------------------------------------
CREATE TABLE mat.mat_shared_tables (
  table_name   text PRIMARY KEY,
  description  text NOT NULL,
  registered_at timestamptz NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- Tenant session context (E02-06). The application (TenantAwareDataSource) calls
-- these on every pooled connection; mat.clear_context() runs when it is returned.
-- No context  =>  mat.current_tenant() IS NULL  =>  zero rows (fail closed).
-- -----------------------------------------------------------------------------
CREATE FUNCTION mat.current_tenant() RETURNS bigint
  LANGUAGE sql STABLE PARALLEL SAFE
  SET search_path = mat, pg_temp
AS $$ SELECT nullif(current_setting('mat.tenant_id', true), '')::bigint $$;

CREATE FUNCTION mat.is_platform() RETURNS boolean
  LANGUAGE sql STABLE PARALLEL SAFE
  SET search_path = mat, pg_temp
AS $$ SELECT coalesce(current_setting('mat.platform', true), 'off') = 'on' $$;

CREATE FUNCTION mat.current_user_id() RETURNS bigint
  LANGUAGE sql STABLE PARALLEL SAFE
  SET search_path = mat, pg_temp
AS $$ SELECT nullif(current_setting('mat.user_id', true), '')::bigint $$;

CREATE FUNCTION mat.set_tenant(p_tenant bigint) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = mat, pg_temp
AS $$
BEGIN
  IF p_tenant IS NULL OR p_tenant <= 0 THEN
    RAISE EXCEPTION 'mat.set_tenant: invalid tenant id %', p_tenant USING ERRCODE = '22023';
  END IF;
  PERFORM set_config('mat.tenant_id', p_tenant::text, false);
  PERFORM set_config('mat.platform', 'off', false);
END $$;

CREATE FUNCTION mat.set_platform() RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = mat, pg_temp
AS $$
BEGIN
  PERFORM set_config('mat.tenant_id', '', false);
  PERFORM set_config('mat.platform', 'on', false);
END $$;

-- Actor + site scope used by audit triggers and the site_scope policies (E06-06)
CREATE FUNCTION mat.set_actor(p_user bigint, p_login text, p_all_sites boolean, p_site_ids bigint[]) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = mat, pg_temp
AS $$
BEGIN
  PERFORM set_config('mat.user_id', coalesce(p_user::text, ''), false);
  PERFORM set_config('mat.user_login', coalesce(p_login, ''), false);
  PERFORM set_config('mat.all_sites', CASE WHEN coalesce(p_all_sites, false) THEN 'on' ELSE 'off' END, false);
  PERFORM set_config('mat.site_ids', coalesce(array_to_string(p_site_ids, ','), ''), false);
END $$;

CREATE FUNCTION mat.clear_context() RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = mat, pg_temp
AS $$
BEGIN
  PERFORM set_config('mat.tenant_id', '', false);
  PERFORM set_config('mat.platform', 'off', false);
  PERFORM set_config('mat.user_id', '', false);
  PERFORM set_config('mat.user_login', '', false);
  PERFORM set_config('mat.all_sites', 'off', false);
  PERFORM set_config('mat.site_ids', '', false);
END $$;

-- Site scope (E06-06): open for platform, "all sites" users and reporting logins,
-- otherwise limited to the user's assigned sites (mat.set_actor).
CREATE FUNCTION mat.site_ids() RETURNS bigint[]
  LANGUAGE sql STABLE PARALLEL SAFE
  SET search_path = mat, pg_temp
AS $$ SELECT coalesce(string_to_array(nullif(current_setting('mat.site_ids', true), ''), ',')::bigint[], '{}') $$;

-- -----------------------------------------------------------------------------
-- Read-only BI logins (E18-03): a database login mapped to exactly one tenant.
-- Such a login has SELECT on reporting views only; the mapping (not a GUC it could
-- change itself) decides which tenant's rows it sees.
-- -----------------------------------------------------------------------------
CREATE TABLE mat.reporting_login (
  role_name  text PRIMARY KEY,
  tenant_id  bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON mat.reporting_login FROM mat_app_role;

CREATE FUNCTION mat.reporting_scope() RETURNS bigint
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = mat, pg_temp
AS $$ SELECT tenant_id FROM mat.reporting_login WHERE role_name = session_user $$;
GRANT EXECUTE ON FUNCTION mat.reporting_scope() TO mat_reporting;

CREATE FUNCTION mat.site_scope_open() RETURNS boolean
  LANGUAGE sql STABLE
  SET search_path = mat, pg_temp
AS $$
  SELECT mat.is_platform()
      OR coalesce(current_setting('mat.all_sites', true), 'off') = 'on'
      OR mat.reporting_scope() IS NOT NULL
$$;
GRANT EXECUTE ON FUNCTION mat.site_scope_open() TO mat_reporting;

-- Row-level form used by application queries
CREATE FUNCTION mat.site_allowed(p_site bigint) RETURNS boolean
  LANGUAGE sql STABLE
  SET search_path = mat, pg_temp
AS $$ SELECT p_site IS NULL OR mat.site_scope_open() OR p_site = ANY (mat.site_ids()) $$;

-- -----------------------------------------------------------------------------
-- Helpers used by every later migration
-- -----------------------------------------------------------------------------
-- E04-02: tenant_isolation + FORCE ROW LEVEL SECURITY on a table with tenant_id.
-- (SELECT f()) makes the planner evaluate the context once per query (initplan).
CREATE FUNCTION mat.enable_tenant_rls(p_table regclass) RETURNS void
  LANGUAGE plpgsql
  SET search_path = mat, pg_temp
AS $$
BEGIN
  EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', p_table);
  EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY', p_table);
  EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %s', p_table);
  EXECUTE format($p$CREATE POLICY tenant_isolation ON %s
                    USING (tenant_id = (SELECT mat.current_tenant()) OR (SELECT mat.is_platform())
                           OR tenant_id = (SELECT mat.reporting_scope()))
                    WITH CHECK (tenant_id = (SELECT mat.current_tenant()) OR (SELECT mat.is_platform()))$p$, p_table);
END $$;

-- E06-06: restrictive site policy on tables carrying a site column
CREATE FUNCTION mat.enable_site_scope(p_table regclass, p_column text DEFAULT 'site_id') RETURNS void
  LANGUAGE plpgsql
  SET search_path = mat, pg_temp
AS $$
BEGIN
  EXECUTE format('DROP POLICY IF EXISTS site_scope ON %s', p_table);
  EXECUTE format($p$CREATE POLICY site_scope ON %1$s AS RESTRICTIVE
                    USING (%2$I IS NULL OR (SELECT mat.site_scope_open()) OR ARRAY[%2$I] <@ (SELECT mat.site_ids()))$p$,
                 p_table, p_column);
END $$;

-- E04-06: shared reference table - no tenant_id, read-only for the application
CREATE FUNCTION mat.register_shared(p_table regclass, p_description text) RETURNS void
  LANGUAGE plpgsql
  SET search_path = mat, pg_temp
AS $$
DECLARE
  v_name text := regexp_replace(p_table::text, '^mat\.', '');
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'mat' AND table_name = v_name AND column_name = 'tenant_id') THEN
    RAISE EXCEPTION 'shared table % must not have tenant_id', v_name;
  END IF;
  EXECUTE format('REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON %s FROM mat_app_role', p_table);
  EXECUTE format('GRANT SELECT ON %s TO mat_app_role', p_table);
  INSERT INTO mat.mat_shared_tables(table_name, description) VALUES (v_name, p_description)
  ON CONFLICT (table_name) DO UPDATE SET description = EXCLUDED.description;
END $$;

-- updated_at maintenance
CREATE FUNCTION mat.touch_updated_at() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END $$;

SELECT mat.register_shared('mat.mat_shared_tables', 'Registry of shared reference tables');

-- DDL helpers are for migrations only
REVOKE EXECUTE ON FUNCTION mat.enable_tenant_rls(regclass) FROM mat_app_role;
REVOKE EXECUTE ON FUNCTION mat.enable_site_scope(regclass, text) FROM mat_app_role;
REVOKE EXECUTE ON FUNCTION mat.register_shared(regclass, text) FROM mat_app_role;
