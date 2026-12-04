-- =============================================================================
-- V1_0  Stage S1 - tenancy core (E04-01, E04-06, E05-01, E05-06)
-- =============================================================================

-- ---------- shared: countries (ISO 3166-1) ----------
CREATE TABLE mat.country (
  code               char(2) PRIMARY KEY CHECK (code ~ '^[A-Z]{2}$'),
  name               text NOT NULL,
  region             text,
  default_time_zone  text,
  currency_code      char(3),
  default_language   text,
  rtl                boolean NOT NULL DEFAULT false,
  working_week       text NOT NULL DEFAULT 'MON-FRI'
);
SELECT mat.register_shared('mat.country', 'ISO 3166-1 countries with locale defaults');

-- ---------- shared: registration authorities, versioned (E05-01) ----------
CREATE TABLE mat.registration_authority (
  code               text PRIMARY KEY CHECK (code ~ '^[A-Z]{2}-[A-Z0-9_-]{2,20}$'),
  country_code       char(2) NOT NULL REFERENCES mat.country(code),
  name               text NOT NULL,
  name_local         text,
  authority_type     text NOT NULL DEFAULT 'HEALTH_REGULATOR'
                     CHECK (authority_type IN ('HEALTH_REGULATOR', 'ACCREDITOR', 'REGISTRY', 'GENERIC')),
  number_pattern     text NOT NULL,                  -- POSIX regex (also used by Java)
  checksum_rule      text NOT NULL DEFAULT 'NONE' CHECK (checksum_rule IN ('NONE', 'LUHN', 'NPI')),
  number_example     text,
  number_hint        text,
  document_rules     jsonb NOT NULL DEFAULT '{"certificate_required": true, "allowed": ["pdf","jpg","png"], "max_mb": 10}',
  lookup_adapter     text NOT NULL DEFAULT 'none',   -- E05-05
  source_ref         text NOT NULL,
  validation_status  text NOT NULL DEFAULT 'PROVISIONAL' CHECK (validation_status IN ('VALIDATED', 'PROVISIONAL')),
  client_signoff     text,                           -- E05-02 sign-off record
  is_generic         boolean NOT NULL DEFAULT false, -- XX-OTHER entry
  version            integer NOT NULL DEFAULT 1,
  updated_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX registration_authority_country_ix ON mat.registration_authority(country_code);

CREATE TABLE mat.registration_authority_history (
  id          bigserial PRIMARY KEY,
  code        text NOT NULL,
  version     integer NOT NULL,
  snapshot    jsonb NOT NULL,
  changed_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (code, version)
);

CREATE FUNCTION mat.registration_authority_version() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  INSERT INTO mat.registration_authority_history(code, version, snapshot)
  VALUES (OLD.code, OLD.version, to_jsonb(OLD));
  NEW.version := OLD.version + 1;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
CREATE TRIGGER registration_authority_versioning BEFORE UPDATE ON mat.registration_authority
  FOR EACH ROW EXECUTE FUNCTION mat.registration_authority_version();

SELECT mat.register_shared('mat.registration_authority', 'Local licensing / registration authorities per country');
SELECT mat.register_shared('mat.registration_authority_history', 'Version history of registration authorities');

-- ---------- tenant (facility) ----------
CREATE TABLE mat.tenant (
  id                   bigserial PRIMARY KEY,
  code                 text NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9]{2,12}$' AND code <> 'PLATFORM'),
  name                 text NOT NULL,
  country_code         char(2) NOT NULL REFERENCES mat.country(code),
  authority_code       text REFERENCES mat.registration_authority(code),
  registration_no      text,
  status               text NOT NULL DEFAULT 'DRAFT'
                       CHECK (status IN ('DRAFT', 'CONFIGURING', 'LIVE', 'SUSPENDED', 'ARCHIVED')),
  verification_status  text NOT NULL DEFAULT 'UNVERIFIED'
                       CHECK (verification_status IN ('UNVERIFIED', 'SUBMITTED', 'VERIFIED', 'REJECTED')),
  verified_by          bigint,
  verified_at          timestamptz,
  verification_note    text,
  go_live_at           timestamptz,
  config_version       integer NOT NULL DEFAULT 0,
  default_locale       text NOT NULL DEFAULT 'en',
  enabled_locales      text[] NOT NULL DEFAULT '{en}',
  is_demo              boolean NOT NULL DEFAULT false,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  -- E05-06: a facility cannot be registered twice; archived tenants keep the number reserved
  CONSTRAINT tenant_registration_uk UNIQUE (country_code, authority_code, registration_no)
);
CREATE TRIGGER tenant_touch BEFORE UPDATE ON mat.tenant FOR EACH ROW EXECUTE FUNCTION mat.touch_updated_at();

-- Allowed lifecycle transitions (E04-01)
CREATE FUNCTION mat.tenant_status_guard() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status AND NOT (
       (OLD.status = 'DRAFT'       AND NEW.status IN ('CONFIGURING', 'ARCHIVED')) OR
       (OLD.status = 'CONFIGURING' AND NEW.status IN ('LIVE', 'DRAFT', 'SUSPENDED', 'ARCHIVED')) OR
       (OLD.status = 'LIVE'        AND NEW.status IN ('SUSPENDED', 'ARCHIVED')) OR
       (OLD.status = 'SUSPENDED'   AND NEW.status IN ('LIVE', 'CONFIGURING', 'ARCHIVED'))) THEN
    RAISE EXCEPTION 'tenant status change % -> % is not allowed', OLD.status, NEW.status USING ERRCODE = '23514';
  END IF;
  IF OLD.status = 'ARCHIVED' AND NEW IS DISTINCT FROM OLD THEN
    RAISE EXCEPTION 'archived tenants are read-only' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER tenant_status_guard BEFORE UPDATE ON mat.tenant FOR EACH ROW EXECUTE FUNCTION mat.tenant_status_guard();

ALTER TABLE mat.tenant ENABLE ROW LEVEL SECURITY;
ALTER TABLE mat.tenant FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON mat.tenant
  USING (id = (SELECT mat.current_tenant()) OR (SELECT mat.is_platform()) OR id = (SELECT mat.reporting_scope()))
  WITH CHECK (id = (SELECT mat.current_tenant()) OR (SELECT mat.is_platform()));
SELECT mat.enable_row_audit('mat.tenant');

ALTER TABLE mat.app_user  ADD CONSTRAINT app_user_tenant_fk  FOREIGN KEY (tenant_id) REFERENCES mat.tenant(id);
ALTER TABLE mat.user_role ADD CONSTRAINT user_role_tenant_fk FOREIGN KEY (tenant_id) REFERENCES mat.tenant(id);
SELECT mat.enable_row_audit('mat.app_user');
SELECT mat.enable_row_audit('mat.user_role');

-- ---------- per-tenant settings (key/value) ----------
CREATE TABLE mat.tenant_setting (
  tenant_id  bigint NOT NULL REFERENCES mat.tenant(id),
  key        text NOT NULL,
  value      text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, key)
);
SELECT mat.enable_tenant_rls('mat.tenant_setting');
SELECT mat.enable_row_audit('mat.tenant_setting');

-- ---------- per-tenant document numbering (WO-000123 ...) ----------
CREATE TABLE mat.number_sequence (
  tenant_id  bigint NOT NULL REFERENCES mat.tenant(id),
  prefix     text NOT NULL,
  last_value bigint NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, prefix)
);
SELECT mat.enable_tenant_rls('mat.number_sequence');

CREATE FUNCTION mat.next_number(p_prefix text) RETURNS text
  LANGUAGE plpgsql
  SET search_path = mat, pg_temp
AS $$
DECLARE v bigint; v_tenant bigint := mat.current_tenant();
BEGIN
  IF v_tenant IS NULL THEN RAISE EXCEPTION 'next_number needs a tenant context'; END IF;
  INSERT INTO mat.number_sequence(tenant_id, prefix, last_value) VALUES (v_tenant, p_prefix, 1)
  ON CONFLICT (tenant_id, prefix) DO UPDATE SET last_value = mat.number_sequence.last_value + 1
  RETURNING last_value INTO v;
  RETURN p_prefix || '-' || lpad(v::text, 6, '0');
END $$;

-- ---------- registration number validation shared by DB and UI (E05-03) ----------
CREATE FUNCTION mat.luhn_ok(p_digits text) RETURNS boolean
  LANGUAGE plpgsql IMMUTABLE
AS $$
DECLARE s int := 0; d int; i int; alt boolean := false;
BEGIN
  IF p_digits !~ '^[0-9]+$' THEN RETURN false; END IF;
  FOR i IN REVERSE length(p_digits)..1 LOOP
    d := substr(p_digits, i, 1)::int;
    IF alt THEN d := d * 2; IF d > 9 THEN d := d - 9; END IF; END IF;
    s := s + d; alt := NOT alt;
  END LOOP;
  RETURN s % 10 = 0;
END $$;

CREATE FUNCTION mat.registration_number_valid(p_authority text, p_number text) RETURNS boolean
  LANGUAGE plpgsql STABLE
  SET search_path = mat, pg_temp
AS $$
DECLARE a mat.registration_authority;
BEGIN
  SELECT * INTO a FROM mat.registration_authority WHERE code = p_authority;
  IF NOT FOUND OR p_number IS NULL THEN RETURN false; END IF;
  IF p_number !~ a.number_pattern THEN RETURN false; END IF;
  RETURN CASE a.checksum_rule
           WHEN 'LUHN' THEN mat.luhn_ok(regexp_replace(p_number, '[^0-9]', '', 'g'))
           WHEN 'NPI'  THEN mat.luhn_ok('80840' || regexp_replace(p_number, '[^0-9]', '', 'g'))
           ELSE true END;
END $$;
