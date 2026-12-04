-- =============================================================================
-- V1_4  Stage S1 - global device catalogue and maintenance templates (E08-01, E08-02,
--        E08-05, E08-06, E08-07)
-- Nomenclature decision (E08-01): EMDN is the open default; GMDN / UMDNS codes are
-- optional mapping columns, populated only where the client holds a licence.
-- Risk score: Fennigkoh-Smith style  EM = function(2-10) + physical risk(1-5)
--             + maintenance requirement(1-5) + incident history(-2..+2); EM >= 12 => PM programme
-- =============================================================================

CREATE TABLE mat.clinical_capability (
  code         text PRIMARY KEY,
  name         text NOT NULL,
  description  text NOT NULL,
  sort_order   integer NOT NULL DEFAULT 0
);
SELECT mat.register_shared('mat.clinical_capability', 'Clinical capabilities (catalogue grouping)');

CREATE TABLE mat.device_type (
  code                    text PRIMARY KEY CHECK (code ~ '^DT-[0-9]{4}$'),
  name                    text NOT NULL,
  capability_code         text NOT NULL REFERENCES mat.clinical_capability(code),
  emdn_code               text,                  -- open default nomenclature
  gmdn_code               text,                  -- optional, licensed
  umdns_code              text,                  -- optional, licensed
  regulatory_class        text CHECK (regulatory_class IN ('I', 'IIa', 'IIb', 'III')),
  electrical_class        text NOT NULL DEFAULT 'I' CHECK (electrical_class IN ('I', 'II', 'IP', 'NA')),
  applied_part            text NOT NULL DEFAULT 'NA' CHECK (applied_part IN ('B', 'BF', 'CF', 'NA')),
  data_bearing            boolean NOT NULL DEFAULT false,   -- E17-02 wipe evidence required
  expected_life_years     integer NOT NULL CHECK (expected_life_years BETWEEN 1 AND 40),
  score_function          integer NOT NULL CHECK (score_function BETWEEN 2 AND 10),
  score_physical_risk     integer NOT NULL CHECK (score_physical_risk BETWEEN 1 AND 5),
  score_maintenance       integer NOT NULL CHECK (score_maintenance BETWEEN 1 AND 5),
  score_incident_history  integer NOT NULL DEFAULT 0 CHECK (score_incident_history BETWEEN -2 AND 2),
  risk_score              integer GENERATED ALWAYS AS
                          (score_function + score_physical_risk + score_maintenance + score_incident_history) STORED,
  risk_explanation        text,
  synonyms                text,
  status                  text NOT NULL DEFAULT 'PROVISIONAL' CHECK (status IN ('APPROVED', 'PROVISIONAL')),
  source_ref              text NOT NULL,
  created_at              timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX device_type_capability_ix ON mat.device_type(capability_code);
CREATE INDEX device_type_name_trgm ON mat.device_type USING gin (name public.gin_trgm_ops);
SELECT mat.register_shared('mat.device_type', 'Global device type catalogue');

CREATE TABLE mat.maintenance_template (
  id                bigserial PRIMARY KEY,
  device_type_code  text NOT NULL REFERENCES mat.device_type(code),
  kind              text NOT NULL CHECK (kind IN ('PM', 'CALIBRATION', 'SAFETY')),
  interval_value    integer NOT NULL CHECK (interval_value > 0),
  interval_unit     text NOT NULL CHECK (interval_unit IN ('DAY', 'WEEK', 'MONTH', 'YEAR')),
  est_minutes       integer NOT NULL DEFAULT 60,
  performer_role    text NOT NULL DEFAULT 'BIOMED_TECHNICIAN' REFERENCES mat.role_template(code),
  standard_ref      text,                         -- e.g. IEC 62353:2014
  source_ref        text NOT NULL,                -- OEM / AAMI / WHO / national guidance
  UNIQUE (device_type_code, kind)
);
SELECT mat.register_shared('mat.maintenance_template', 'Standard PM / calibration / electrical safety cycles');

-- ---------- tenant selections and overrides (wizard step 4) ----------
CREATE TABLE mat.tenant_capability (
  tenant_id        bigint NOT NULL REFERENCES mat.tenant(id),
  capability_code  text NOT NULL REFERENCES mat.clinical_capability(code),
  selected_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, capability_code)
);
SELECT mat.enable_tenant_rls('mat.tenant_capability');

CREATE TABLE mat.tenant_device_type (
  tenant_id             bigint NOT NULL REFERENCES mat.tenant(id),
  device_type_code      text NOT NULL REFERENCES mat.device_type(code),
  in_pm_programme       boolean,                 -- NULL = follow risk score
  risk_override         integer CHECK (risk_override BETWEEN 1 AND 22),
  risk_override_reason  text,
  version               integer NOT NULL DEFAULT 1,
  selected_by           bigint,
  selected_at           timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, device_type_code),
  CONSTRAINT risk_override_needs_reason CHECK (risk_override IS NULL OR length(coalesce(risk_override_reason, '')) >= 5)
);
SELECT mat.enable_tenant_rls('mat.tenant_device_type');
SELECT mat.enable_row_audit('mat.tenant_device_type');

-- E08-06: overriding a cycle requires an OEM source reference (manual, page)
CREATE TABLE mat.tenant_maintenance_override (
  id                bigserial PRIMARY KEY,
  tenant_id         bigint NOT NULL REFERENCES mat.tenant(id),
  device_type_code  text NOT NULL REFERENCES mat.device_type(code),
  kind              text NOT NULL CHECK (kind IN ('PM', 'CALIBRATION', 'SAFETY')),
  interval_value    integer NOT NULL CHECK (interval_value > 0),
  interval_unit     text NOT NULL CHECK (interval_unit IN ('DAY', 'WEEK', 'MONTH', 'YEAR')),
  source_ref        text NOT NULL CHECK (length(source_ref) >= 5),
  version           integer NOT NULL,
  is_current        boolean NOT NULL DEFAULT true,
  created_by        bigint,
  created_at        timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX tenant_maint_override_current_uk
  ON mat.tenant_maintenance_override (tenant_id, device_type_code, kind) WHERE is_current;
SELECT mat.enable_tenant_rls('mat.tenant_maintenance_override');
SELECT mat.enable_row_audit('mat.tenant_maintenance_override');

-- E08-07: catalogue governance - proposals from tenants, decided by the platform curator
CREATE TABLE mat.catalogue_proposal (
  id                    bigserial PRIMARY KEY,
  tenant_id             bigint NOT NULL REFERENCES mat.tenant(id),
  proposed_name         text NOT NULL,
  capability_code       text NOT NULL REFERENCES mat.clinical_capability(code),
  details               jsonb NOT NULL DEFAULT '{}',
  status                text NOT NULL DEFAULT 'SUBMITTED' CHECK (status IN ('SUBMITTED', 'APPROVED', 'REJECTED')),
  decision_reason       text,
  approved_type_code    text REFERENCES mat.device_type(code),
  created_by            bigint,
  created_at            timestamptz NOT NULL DEFAULT now(),
  decided_by            bigint,
  decided_at            timestamptz,
  CONSTRAINT rejection_needs_reason CHECK (status <> 'REJECTED' OR decision_reason IS NOT NULL)
);
SELECT mat.enable_tenant_rls('mat.catalogue_proposal');
SELECT mat.enable_row_audit('mat.catalogue_proposal');

-- Approve a proposal into the global library (platform mode only; shared tables are
-- read-only for the application role, so the write happens here as the owner).
CREATE FUNCTION mat.approve_catalogue_proposal(p_proposal bigint, p_function int, p_physical int,
                                               p_maintenance int, p_life int, p_pm_months int,
                                               p_source text)
  RETURNS text
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = mat, public, pg_temp
AS $$
DECLARE
  v_code text;
  p mat.catalogue_proposal;
BEGIN
  IF NOT mat.is_platform() THEN
    RAISE EXCEPTION 'only the platform curator can approve catalogue proposals' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO p FROM mat.catalogue_proposal WHERE id = p_proposal AND status = 'SUBMITTED' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'proposal % not open', p_proposal; END IF;
  SELECT 'DT-' || lpad((coalesce(max(substr(code, 4)::int), 0) + 1)::text, 4, '0') INTO v_code FROM mat.device_type;
  INSERT INTO mat.device_type(code, name, capability_code, expected_life_years, score_function,
                              score_physical_risk, score_maintenance, status, source_ref, risk_explanation)
  VALUES (v_code, p.proposed_name, p.capability_code, p_life, p_function, p_physical, p_maintenance,
          'PROVISIONAL', p_source, 'Approved from tenant proposal #' || p_proposal);
  INSERT INTO mat.maintenance_template(device_type_code, kind, interval_value, interval_unit, source_ref)
  VALUES (v_code, 'PM', p_pm_months, 'MONTH', p_source);
  UPDATE mat.catalogue_proposal
     SET status = 'APPROVED', approved_type_code = v_code, decided_by = mat.current_user_id(), decided_at = now()
   WHERE id = p_proposal;
  RETURN v_code;
END $$;
