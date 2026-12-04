-- =============================================================================
-- V0_2  Stage S0 - application audit table with hash chain (E02-05, E04-04)
--        and sign-in support functions (E03-01, E03-02)
-- =============================================================================

CREATE TABLE mat.audit_event (
  id             bigserial PRIMARY KEY,
  tenant_id      bigint,                         -- NULL = platform-level event
  seq            bigint NOT NULL,                -- gap-free per tenant, chain order
  occurred_at    timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor_user_id  bigint,
  actor_login    text,
  action         text NOT NULL,                  -- INSERT/UPDATE/DELETE/LOGIN_OK/LOGIN_FAIL/ACCESS_DENIED/...
  entity         text,
  entity_id      text,
  before_data    jsonb,
  after_data     jsonb,
  reason         text,
  client_ip      text,
  prev_hash      text,
  row_hash       text NOT NULL
);
CREATE UNIQUE INDEX audit_event_chain_uk ON mat.audit_event (coalesce(tenant_id, 0), seq);
CREATE INDEX audit_event_entity_ix ON mat.audit_event (tenant_id, entity, entity_id);
CREATE INDEX audit_event_time_ix ON mat.audit_event (tenant_id, occurred_at);

-- Canonical text that is hashed (timezone-independent)
CREATE FUNCTION mat.audit_canonical(e mat.audit_event) RETURNS text
  LANGUAGE sql IMMUTABLE
  SET search_path = mat, pg_temp
AS $$
  SELECT concat_ws('|',
           coalesce(e.prev_hash, 'GENESIS'), coalesce(e.tenant_id::text, 'P'), e.seq::text,
           to_char(e.occurred_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US'),
           coalesce(e.actor_user_id::text, ''), coalesce(e.actor_login, ''), e.action,
           coalesce(e.entity, ''), coalesce(e.entity_id, ''),
           coalesce(e.before_data::text, ''), coalesce(e.after_data::text, ''),
           coalesce(e.reason, ''), coalesce(e.client_ip, ''))
$$;

-- BEFORE INSERT: serialise per tenant, link to previous row, compute hash
CREATE FUNCTION mat.audit_chain() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = mat, public, pg_temp
AS $$
DECLARE
  v_prev mat.audit_event;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('mat.audit'), coalesce(NEW.tenant_id, 0)::int);
  SELECT * INTO v_prev FROM mat.audit_event
   WHERE coalesce(tenant_id, 0) = coalesce(NEW.tenant_id, 0)
   ORDER BY seq DESC LIMIT 1;
  NEW.seq := coalesce(v_prev.seq, 0) + 1;
  NEW.prev_hash := v_prev.row_hash;
  NEW.occurred_at := date_trunc('microseconds', clock_timestamp());
  NEW.actor_user_id := coalesce(NEW.actor_user_id, mat.current_user_id());
  NEW.actor_login := coalesce(NEW.actor_login, nullif(current_setting('mat.user_login', true), ''));
  NEW.row_hash := encode(digest(mat.audit_canonical(NEW), 'sha256'), 'hex');
  RETURN NEW;
END $$;
CREATE TRIGGER audit_event_chain BEFORE INSERT ON mat.audit_event
  FOR EACH ROW EXECUTE FUNCTION mat.audit_chain();

-- Insert-only: no UPDATE / DELETE / TRUNCATE for anybody through normal DML
CREATE FUNCTION mat.audit_immutable() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'audit_event is insert-only' USING ERRCODE = '42501';
END $$;
CREATE TRIGGER audit_event_no_update BEFORE UPDATE OR DELETE ON mat.audit_event
  FOR EACH ROW EXECUTE FUNCTION mat.audit_immutable();
CREATE TRIGGER audit_event_no_truncate BEFORE TRUNCATE ON mat.audit_event
  FOR EACH STATEMENT EXECUTE FUNCTION mat.audit_immutable();

REVOKE UPDATE, DELETE, TRUNCATE ON mat.audit_event FROM mat_app_role;
GRANT SELECT, INSERT ON mat.audit_event TO mat_app_role;
-- pgaudit object audit: every write on the audit table is logged (E02-05)
GRANT INSERT, UPDATE, DELETE ON mat.audit_event TO mat_auditor;

-- RLS: tenants see their own chain; platform events only in platform mode.
-- Not FORCEd so that the SECURITY DEFINER chain function (owner) can read the previous row
-- for platform-level events inserted from tenant context; documented exception in S1_verify.
ALTER TABLE mat.audit_event ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON mat.audit_event
  USING (tenant_id = mat.current_tenant() OR mat.is_platform())
  WITH CHECK (tenant_id = mat.current_tenant() OR mat.is_platform());

-- Application-level audit entry (login, access denied, break-glass, exports ...)
CREATE FUNCTION mat.audit_log(p_tenant bigint, p_action text, p_entity text, p_entity_id text,
                              p_before jsonb, p_after jsonb, p_reason text, p_client_ip text,
                              p_actor bigint DEFAULT NULL, p_actor_login text DEFAULT NULL)
  RETURNS bigint
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = mat, public, pg_temp
AS $$
DECLARE v_id bigint;
BEGIN
  -- a tenant session may only write into its own chain or the platform chain (tenant NULL)
  IF NOT mat.is_platform() AND p_tenant IS NOT NULL AND p_tenant IS DISTINCT FROM mat.current_tenant() THEN
    RAISE EXCEPTION 'audit_log: tenant mismatch' USING ERRCODE = '42501';
  END IF;
  INSERT INTO mat.audit_event(tenant_id, seq, action, entity, entity_id, before_data, after_data,
                              reason, client_ip, actor_user_id, actor_login, row_hash)
  VALUES (p_tenant, 0, p_action, p_entity, p_entity_id, p_before, p_after, p_reason, p_client_ip,
          p_actor, p_actor_login, 'pending')
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

-- Generic row audit trigger: who, what, when, before and after (E04-04, E10-01)
CREATE FUNCTION mat.audit_row() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = mat, public, pg_temp
AS $$
DECLARE
  v_before jsonb;
  v_after  jsonb;
  v_tenant bigint;
  v_id     text;
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN v_before := to_jsonb(OLD); END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') THEN v_after := to_jsonb(NEW); END IF;
  IF TG_OP = 'UPDATE' AND v_before - 'updated_at' = v_after - 'updated_at' THEN
    RETURN NULL;   -- no material change
  END IF;
  IF TG_TABLE_NAME = 'tenant' THEN
    v_tenant := coalesce(v_after ->> 'id', v_before ->> 'id')::bigint;
  ELSE
    v_tenant := coalesce(v_after ->> 'tenant_id', v_before ->> 'tenant_id')::bigint;
  END IF;
  v_id := coalesce(v_after ->> 'id', v_before ->> 'id');
  -- never store secrets in the audit trail
  v_before := v_before - 'password_hash' - 'key_hash' - 'secret';
  v_after  := v_after  - 'password_hash' - 'key_hash' - 'secret';
  INSERT INTO mat.audit_event(tenant_id, seq, action, entity, entity_id, before_data, after_data, row_hash)
  VALUES (v_tenant, 0, TG_OP, TG_TABLE_NAME, v_id, v_before, v_after, 'pending');
  RETURN NULL;
END $$;

CREATE FUNCTION mat.enable_row_audit(p_table regclass) RETURNS void
  LANGUAGE plpgsql SET search_path = mat, pg_temp
AS $$
BEGIN
  EXECUTE format('DROP TRIGGER IF EXISTS zz_audit_row ON %s', p_table);
  EXECUTE format('CREATE TRIGGER zz_audit_row AFTER INSERT OR UPDATE OR DELETE ON %s
                  FOR EACH ROW EXECUTE FUNCTION mat.audit_row()', p_table);
END $$;
REVOKE EXECUTE ON FUNCTION mat.enable_row_audit(regclass) FROM mat_app_role;

-- Chain verification for a tenant (NULL = platform chain) and optional period (E04-04, E19-02)
CREATE FUNCTION mat.verify_audit_chain(p_tenant bigint, p_from timestamptz DEFAULT NULL, p_to timestamptz DEFAULT NULL)
  RETURNS TABLE (rows_checked bigint, first_seq bigint, last_seq bigint, first_hash text, last_hash text,
                 chain_ok boolean, break_seq bigint, break_reason text)
  LANGUAGE plpgsql STABLE
  SET search_path = mat, public, pg_temp
AS $$
DECLARE
  r mat.audit_event;
  v_prev_hash text;
  v_started boolean := false;
  v_expected text;
BEGIN
  rows_checked := 0; chain_ok := true;
  FOR r IN SELECT * FROM mat.audit_event
            WHERE coalesce(tenant_id, 0) = coalesce(p_tenant, 0)
            ORDER BY seq
  LOOP
    v_expected := encode(digest(mat.audit_canonical(r), 'sha256'), 'hex');
    IF v_started AND r.prev_hash IS DISTINCT FROM v_prev_hash THEN
      chain_ok := false; break_seq := r.seq; break_reason := 'prev_hash does not match previous row';
    ELSIF r.row_hash <> v_expected THEN
      chain_ok := false; break_seq := r.seq; break_reason := 'row content altered (hash mismatch)';
    ELSIF NOT v_started AND r.seq <> 1 AND p_from IS NULL THEN
      chain_ok := false; break_seq := r.seq; break_reason := 'chain does not start at seq 1';
    END IF;
    IF (p_from IS NULL OR r.occurred_at >= p_from) AND (p_to IS NULL OR r.occurred_at < p_to) THEN
      rows_checked := rows_checked + 1;
      IF first_seq IS NULL THEN first_seq := r.seq; first_hash := r.row_hash; END IF;
      last_seq := r.seq; last_hash := r.row_hash;
    END IF;
    EXIT WHEN NOT chain_ok;
    v_prev_hash := r.row_hash;
    v_started := true;
  END LOOP;
  RETURN NEXT;
END $$;

-- -----------------------------------------------------------------------------
-- Sign-in support (E03-02). The login query runs before any tenant context exists,
-- so these SECURITY DEFINER functions expose exactly what authentication needs.
-- -----------------------------------------------------------------------------
CREATE FUNCTION mat.auth_lookup(p_login text)
  RETURNS TABLE (user_id bigint, tenant_id bigint, tenant_code text, tenant_status text,
                 username text, display_name text, password_hash text, status text,
                 failed_attempts integer, locked_until timestamptz, must_change_password boolean,
                 locale text, all_sites boolean, is_demo boolean)
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = mat, public, pg_temp
AS $$
DECLARE
  v_prev text;
  v_name text;
  v_code text;
BEGIN
  IF p_login IS NULL OR position('@' IN p_login) = 0 THEN RETURN; END IF;
  v_name := lower(trim(regexp_replace(p_login, '@[^@]*$', '')));
  v_code := upper(trim(regexp_replace(p_login, '^.*@', '')));
  v_prev := mat._push_platform();
  IF v_code = 'PLATFORM' THEN
    RETURN QUERY
      SELECT u.id, u.tenant_id, 'PLATFORM'::text, 'LIVE'::text, u.username, u.display_name, u.password_hash,
             u.status, u.failed_attempts, u.locked_until, u.must_change_password, u.locale, true, u.is_demo
        FROM mat.app_user u WHERE u.tenant_id IS NULL AND u.username = v_name;
  ELSE
    RETURN QUERY EXECUTE
      'SELECT u.id, u.tenant_id, t.code, t.status, u.username, u.display_name, u.password_hash,
              u.status, u.failed_attempts, u.locked_until, u.must_change_password, u.locale, u.all_sites, u.is_demo
         FROM mat.app_user u JOIN mat.tenant t ON t.id = u.tenant_id
        WHERE t.code = $1 AND u.username = $2'
      USING v_code, v_name;
  END IF;
  PERFORM mat._pop_platform(v_prev);
END $$;

CREATE FUNCTION mat.auth_failure(p_user bigint, p_max_attempts integer, p_lock_minutes integer, p_client_ip text)
  RETURNS boolean   -- true when the account is now locked
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = mat, public, pg_temp
AS $$
DECLARE
  v_prev text;
  v_tenant bigint;
  v_attempts integer;
  v_locked boolean := false;
  v_login text;
BEGIN
  v_prev := mat._push_platform();
  UPDATE mat.app_user
     SET failed_attempts = failed_attempts + 1,
         locked_until = CASE WHEN failed_attempts + 1 >= p_max_attempts
                             THEN now() + make_interval(mins => p_lock_minutes) ELSE locked_until END
   WHERE id = p_user
  RETURNING tenant_id, failed_attempts, username INTO v_tenant, v_attempts, v_login;
  v_locked := v_attempts >= p_max_attempts;
  INSERT INTO mat.audit_event(tenant_id, seq, action, entity, entity_id, after_data, client_ip, actor_login, row_hash)
  VALUES (v_tenant, 0, CASE WHEN v_locked THEN 'ACCOUNT_LOCKED' ELSE 'LOGIN_FAIL' END, 'app_user', p_user::text,
          jsonb_build_object('failed_attempts', v_attempts), p_client_ip, v_login, 'pending');
  PERFORM mat._pop_platform(v_prev);
  RETURN v_locked;
END $$;

CREATE FUNCTION mat.auth_success(p_user bigint, p_client_ip text) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = mat, public, pg_temp
AS $$
DECLARE v_prev text; v_tenant bigint; v_login text;
BEGIN
  v_prev := mat._push_platform();
  UPDATE mat.app_user SET failed_attempts = 0, locked_until = NULL, last_login_at = now()
   WHERE id = p_user RETURNING tenant_id, username INTO v_tenant, v_login;
  INSERT INTO mat.audit_event(tenant_id, seq, action, entity, entity_id, client_ip, actor_user_id, actor_login, row_hash)
  VALUES (v_tenant, 0, 'LOGIN_OK', 'app_user', p_user::text, p_client_ip, p_user, v_login, 'pending');
  PERFORM mat._pop_platform(v_prev);
END $$;

CREATE FUNCTION mat.auth_user_roles(p_user bigint) RETURNS SETOF text
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = mat, public, pg_temp
AS $$
DECLARE v_prev text;
BEGIN
  v_prev := mat._push_platform();
  RETURN QUERY SELECT role_code FROM mat.user_role WHERE user_id = p_user ORDER BY role_code;
  PERFORM mat._pop_platform(v_prev);
END $$;
