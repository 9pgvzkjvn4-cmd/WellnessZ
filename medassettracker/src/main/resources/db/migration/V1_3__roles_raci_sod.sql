-- =============================================================================
-- V1_3  Stage S1 - permissions, universal role library (24 templates), RACI,
--        separation of duties, tenant role adoption with versions
--        (E03-03, E07-01, E07-02, E07-03, E07-04, E07-05)
-- =============================================================================

-- ---------- shared ----------
CREATE TABLE mat.permission (
  code         text PRIMARY KEY CHECK (code ~ '^[A-Z_]+$'),   -- exposed as PERM_<code>
  category     text NOT NULL,
  description  text NOT NULL
);
SELECT mat.register_shared('mat.permission', 'Permission catalogue (PERM_<CODE>)');

CREATE TABLE mat.role_template (
  code         text PRIMARY KEY CHECK (code ~ '^[A-Z_]+$'),
  scope        text NOT NULL DEFAULT 'TENANT' CHECK (scope IN ('TENANT', 'PLATFORM')),
  name         text NOT NULL,
  description  text NOT NULL,
  discipline   text NOT NULL,
  group_name   text NOT NULL,
  network_role boolean NOT NULL DEFAULT false,   -- default to all sites (E06-06)
  sort_order   integer NOT NULL DEFAULT 0
);
SELECT mat.register_shared('mat.role_template', 'Universal role library (24 tenant templates + platform roles)');

CREATE TABLE mat.role_template_permission (
  role_code        text NOT NULL REFERENCES mat.role_template(code),
  permission_code  text NOT NULL REFERENCES mat.permission(code),
  PRIMARY KEY (role_code, permission_code)
);
SELECT mat.register_shared('mat.role_template_permission', 'Default permissions per role template');

CREATE TABLE mat.lifecycle_activity (
  code        text PRIMARY KEY,
  name        text NOT NULL,
  sort_order  integer NOT NULL
);
SELECT mat.register_shared('mat.lifecycle_activity', 'Lifecycle activities used by the RACI matrix');

CREATE TABLE mat.raci_default (
  role_code      text NOT NULL REFERENCES mat.role_template(code),
  activity_code  text NOT NULL REFERENCES mat.lifecycle_activity(code),
  raci           char(1) NOT NULL CHECK (raci IN ('R', 'A', 'C', 'I')),
  PRIMARY KEY (role_code, activity_code)
);
SELECT mat.register_shared('mat.raci_default', 'Default RACI from role templates');

CREATE TABLE mat.sod_rule (
  code           text PRIMARY KEY,
  activity_code  text NOT NULL REFERENCES mat.lifecycle_activity(code),
  rule_type      text NOT NULL CHECK (rule_type IN ('PERFORMER_NOT_SIGNER', 'REQUESTER_NOT_APPROVER',
                                                    'PERFORMER_NOT_VERIFIER', 'RECEIVER_NOT_APPROVER')),
  description    text NOT NULL,
  enabled_default boolean NOT NULL DEFAULT true,
  hard_enforced  boolean NOT NULL DEFAULT false,   -- also a database CHECK constraint; cannot be disabled
  db_constraint  text                              -- name of that constraint (checked by S3_verify)
);
SELECT mat.register_shared('mat.sod_rule', 'Separation-of-duties rules (defaults)');

-- user_role.role_code must be a known role code
ALTER TABLE mat.user_role ADD CONSTRAINT user_role_code_fk FOREIGN KEY (role_code) REFERENCES mat.role_template(code);

-- ---------- tenant adoption with version history (E07-02, E07-05) ----------
CREATE TABLE mat.tenant_role (
  id              bigserial PRIMARY KEY,
  tenant_id       bigint NOT NULL REFERENCES mat.tenant(id),
  role_code       text NOT NULL REFERENCES mat.role_template(code),
  version         integer NOT NULL,
  enabled         boolean NOT NULL DEFAULT true,
  local_names     jsonb NOT NULL DEFAULT '{}',        -- {"en": "Ward sister", "ar": "..."}
  permissions     text[] NOT NULL,
  effective_from  date NOT NULL DEFAULT current_date,
  is_current      boolean NOT NULL DEFAULT true,
  created_by      bigint,
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, role_code, version)
);
CREATE UNIQUE INDEX tenant_role_current_uk ON mat.tenant_role (tenant_id, role_code) WHERE is_current;
SELECT mat.enable_tenant_rls('mat.tenant_role');
SELECT mat.enable_row_audit('mat.tenant_role');

CREATE TABLE mat.tenant_raci (
  tenant_id      bigint NOT NULL REFERENCES mat.tenant(id),
  role_code      text NOT NULL REFERENCES mat.role_template(code),
  activity_code  text NOT NULL REFERENCES mat.lifecycle_activity(code),
  raci           char(1) NOT NULL CHECK (raci IN ('R', 'A', 'C', 'I')),
  PRIMARY KEY (tenant_id, role_code, activity_code)
);
-- exactly one Accountable per activity (E07-03); enforced as "at most one" by index,
-- "at least one" by the wizard readiness check and S1_verify
CREATE UNIQUE INDEX tenant_raci_one_accountable ON mat.tenant_raci (tenant_id, activity_code) WHERE raci = 'A';
SELECT mat.enable_tenant_rls('mat.tenant_raci');
SELECT mat.enable_row_audit('mat.tenant_raci');

CREATE TABLE mat.tenant_sod_rule (
  tenant_id   bigint NOT NULL REFERENCES mat.tenant(id),
  rule_code   text NOT NULL REFERENCES mat.sod_rule(code),
  enabled     boolean NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, rule_code)
);
SELECT mat.enable_tenant_rls('mat.tenant_sod_rule');
SELECT mat.enable_row_audit('mat.tenant_sod_rule');

-- ---------- effective permissions of a user (E03-03) ----------
-- Tenant users: permissions of the CURRENT tenant_role version (users keep access until
-- reassigned); before the tenant adopted a role, the template defaults apply.
CREATE FUNCTION mat.auth_user_permissions(p_user bigint) RETURNS SETOF text
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = mat, public, pg_temp
AS $$
DECLARE v_prev text;
BEGIN
  v_prev := mat._push_platform();
  RETURN QUERY
    SELECT DISTINCT p
      FROM mat.user_role ur
      LEFT JOIN mat.tenant_role tr
             ON tr.tenant_id = ur.tenant_id AND tr.role_code = ur.role_code AND tr.is_current
      CROSS JOIN LATERAL unnest(
             CASE WHEN tr.id IS NOT NULL THEN tr.permissions
                  ELSE ARRAY(SELECT permission_code FROM mat.role_template_permission rp
                              WHERE rp.role_code = ur.role_code) END) AS p
     WHERE ur.user_id = p_user
     ORDER BY 1;
  PERFORM mat._pop_platform(v_prev);
END $$;

-- SoD rule switch for the current tenant (default when not overridden)
CREATE FUNCTION mat.sod_enabled(p_rule text) RETURNS boolean
  LANGUAGE sql STABLE
  SET search_path = mat, pg_temp
AS $$
  SELECT coalesce((SELECT enabled FROM mat.tenant_sod_rule
                    WHERE tenant_id = mat.current_tenant() AND rule_code = p_rule),
                  (SELECT enabled_default FROM mat.sod_rule WHERE code = p_rule), true)
$$;
