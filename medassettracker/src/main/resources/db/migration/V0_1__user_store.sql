-- =============================================================================
-- V0_1  Stage S0 - database-managed users (E03-01)
-- Login form: name@FACILITYCODE (case-insensitive); platform users: name@PLATFORM
-- Passwords: minimum 12 characters, BCrypt cost 12 ($2a$, compatible with Spring Security)
-- =============================================================================

CREATE TABLE mat.app_user (
  id                    bigserial PRIMARY KEY,
  tenant_id             bigint,                       -- NULL = platform user (FK added in V1_0)
  username              text NOT NULL CHECK (username = lower(username) AND username ~ '^[a-z0-9._-]{2,64}$'),
  display_name          text NOT NULL,
  email                 text,
  password_hash         text NOT NULL,
  status                text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'DISABLED')),
  failed_attempts       integer NOT NULL DEFAULT 0,
  locked_until          timestamptz,
  must_change_password  boolean NOT NULL DEFAULT true,
  locale                text NOT NULL DEFAULT 'en',
  all_sites             boolean NOT NULL DEFAULT false,
  is_demo               boolean NOT NULL DEFAULT false,   -- E03-08: forbidden in preprod/prod
  last_login_at         timestamptz,
  password_changed_at   timestamptz,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX app_user_login_uk ON mat.app_user (coalesce(tenant_id, 0), username);
CREATE INDEX app_user_tenant_ix ON mat.app_user (tenant_id);
CREATE TRIGGER app_user_touch BEFORE UPDATE ON mat.app_user FOR EACH ROW EXECUTE FUNCTION mat.touch_updated_at();

CREATE TABLE mat.user_role (
  user_id    bigint NOT NULL REFERENCES mat.app_user(id) ON DELETE CASCADE,
  tenant_id  bigint,
  role_code  text NOT NULL,
  granted_at timestamptz NOT NULL DEFAULT now(),
  granted_by bigint,
  PRIMARY KEY (user_id, role_code)
);
CREATE INDEX user_role_tenant_ix ON mat.user_role (tenant_id);

-- Platform users (tenant_id NULL) are only visible in platform mode.
ALTER TABLE mat.app_user ENABLE ROW LEVEL SECURITY;
ALTER TABLE mat.app_user FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON mat.app_user
  USING (tenant_id = (SELECT mat.current_tenant()) OR (SELECT mat.is_platform()))
  WITH CHECK (tenant_id = (SELECT mat.current_tenant()) OR (SELECT mat.is_platform()));
ALTER TABLE mat.user_role ENABLE ROW LEVEL SECURITY;
ALTER TABLE mat.user_role FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON mat.user_role
  USING (tenant_id = (SELECT mat.current_tenant()) OR (SELECT mat.is_platform()))
  WITH CHECK (tenant_id = (SELECT mat.current_tenant()) OR (SELECT mat.is_platform()));

-- -----------------------------------------------------------------------------
-- Internal: run a block with platform visibility, restoring the caller's context.
-- Used only inside SECURITY DEFINER functions below.
-- -----------------------------------------------------------------------------
CREATE FUNCTION mat._push_platform() RETURNS text
  LANGUAGE plpgsql SET search_path = mat, pg_temp
AS $$
DECLARE v_prev text := coalesce(current_setting('mat.platform', true), 'off');
BEGIN
  PERFORM set_config('mat.platform', 'on', true);
  RETURN v_prev;
END $$;

CREATE FUNCTION mat._pop_platform(p_prev text) RETURNS void
  LANGUAGE plpgsql SET search_path = mat, pg_temp
AS $$ BEGIN PERFORM set_config('mat.platform', coalesce(p_prev, 'off'), true); END $$;

REVOKE EXECUTE ON FUNCTION mat._push_platform() FROM mat_app_role;
REVOKE EXECUTE ON FUNCTION mat._pop_platform(text) FROM mat_app_role;

-- -----------------------------------------------------------------------------
-- mat.create_user / mat.set_password (E03-01). Hashing in the database with pgcrypto.
-- The application normally passes a BCrypt hash it computed itself (set_password_hash),
-- so clear-text passwords never travel to the database at runtime.
-- -----------------------------------------------------------------------------
CREATE FUNCTION mat.create_user(p_tenant bigint, p_username text, p_password text,
                                p_display_name text, p_roles text[],
                                p_email text DEFAULT NULL, p_must_change boolean DEFAULT true,
                                p_is_demo boolean DEFAULT false, p_all_sites boolean DEFAULT false)
  RETURNS bigint
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = mat, public, pg_temp
AS $$
DECLARE
  v_id bigint;
  v_prev text;
  v_role text;
BEGIN
  IF NOT p_is_demo AND length(coalesce(p_password, '')) < 12 THEN
    RAISE EXCEPTION 'password must be at least 12 characters' USING ERRCODE = '22023';
  END IF;
  IF NOT mat.is_platform() AND p_tenant IS DISTINCT FROM mat.current_tenant() THEN
    RAISE EXCEPTION 'create_user: tenant context mismatch' USING ERRCODE = '42501';
  END IF;
  v_prev := mat._push_platform();
  INSERT INTO mat.app_user(tenant_id, username, display_name, email, password_hash,
                           must_change_password, is_demo, all_sites, password_changed_at)
  VALUES (p_tenant, lower(p_username), p_display_name, p_email,
          crypt(p_password, gen_salt('bf', 12)), p_must_change, p_is_demo, p_all_sites, now())
  RETURNING id INTO v_id;
  FOREACH v_role IN ARRAY coalesce(p_roles, '{}') LOOP
    INSERT INTO mat.user_role(user_id, tenant_id, role_code, granted_by)
    VALUES (v_id, p_tenant, upper(v_role), mat.current_user_id());
  END LOOP;
  PERFORM mat._pop_platform(v_prev);
  RETURN v_id;
END $$;

CREATE FUNCTION mat.set_password(p_user bigint, p_password text, p_must_change boolean DEFAULT false)
  RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = mat, public, pg_temp
AS $$
BEGIN
  IF length(coalesce(p_password, '')) < 12 THEN
    RAISE EXCEPTION 'password must be at least 12 characters' USING ERRCODE = '22023';
  END IF;
  UPDATE mat.app_user                                   -- RLS applies (caller's context)
     SET password_hash = crypt(p_password, gen_salt('bf', 12)),
         must_change_password = p_must_change, password_changed_at = now(),
         failed_attempts = 0, locked_until = NULL
   WHERE id = p_user;
  IF NOT FOUND THEN RAISE EXCEPTION 'user % not found in current context', p_user USING ERRCODE = '42501'; END IF;
END $$;

CREATE FUNCTION mat.set_password_hash(p_user bigint, p_hash text, p_must_change boolean DEFAULT false)
  RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = mat, public, pg_temp
AS $$
BEGIN
  IF p_hash !~ '^\$2[aby]\$1[2-9]\$' THEN
    RAISE EXCEPTION 'BCrypt hash with cost >= 12 required' USING ERRCODE = '22023';
  END IF;
  UPDATE mat.app_user
     SET password_hash = p_hash, must_change_password = p_must_change, password_changed_at = now(),
         failed_attempts = 0, locked_until = NULL
   WHERE id = p_user;
  IF NOT FOUND THEN RAISE EXCEPTION 'user % not found in current context', p_user USING ERRCODE = '42501'; END IF;
END $$;
