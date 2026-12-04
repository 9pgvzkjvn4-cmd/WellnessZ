-- =============================================================================
-- V1_5  Stage S1 - lifecycle tabs, field metadata, field rules, custom fields
--        (E09-01, E09-02, E09-03)
-- =============================================================================

CREATE TABLE mat.lifecycle_tab (
  code          text PRIMARY KEY,
  label_key     text NOT NULL,           -- message bundle key
  name          text NOT NULL,
  sort_order    integer NOT NULL,
  always_on     boolean NOT NULL DEFAULT false
);
SELECT mat.register_shared('mat.lifecycle_tab', 'The eleven lifecycle tabs of the asset record');

CREATE TABLE mat.tab_field (
  code          text PRIMARY KEY CHECK (code ~ '^[a-z][a-z0-9_]*$'),
  tab_code      text NOT NULL REFERENCES mat.lifecycle_tab(code),
  label_key     text NOT NULL,
  name          text NOT NULL,
  field_type    text NOT NULL CHECK (field_type IN ('TEXT', 'NUMBER', 'DATE', 'LIST', 'BOOLEAN', 'LOOKUP')),
  storage       text NOT NULL CHECK (storage IN ('COLUMN', 'ATTRIBUTE', 'DERIVED')),
  column_name   text,                    -- asset column when storage = COLUMN
  list_values   text[],
  lookup        text,                    -- SITE / ROOM / DEVICE_TYPE / USER
  default_rule  text NOT NULL DEFAULT 'OPTIONAL' CHECK (default_rule IN ('MANDATORY', 'OPTIONAL', 'HIDDEN')),
  system_locked boolean NOT NULL DEFAULT false,   -- rule cannot be changed (e.g. asset tag)
  sort_order    integer NOT NULL,
  CONSTRAINT column_storage_has_column CHECK (storage <> 'COLUMN' OR column_name IS NOT NULL)
);
SELECT mat.register_shared('mat.tab_field', 'Standard fields per lifecycle tab');

CREATE TABLE mat.tenant_tab (
  tenant_id   bigint NOT NULL REFERENCES mat.tenant(id),
  tab_code    text NOT NULL REFERENCES mat.lifecycle_tab(code),
  enabled     boolean NOT NULL DEFAULT true,
  PRIMARY KEY (tenant_id, tab_code)
);
SELECT mat.enable_tenant_rls('mat.tenant_tab');
SELECT mat.enable_row_audit('mat.tenant_tab');

-- E09-02: rule per field per tenant, optionally per device type (device type wins)
CREATE TABLE mat.field_rule (
  id                bigserial PRIMARY KEY,
  tenant_id         bigint NOT NULL REFERENCES mat.tenant(id),
  field_code        text NOT NULL,       -- tab_field.code or custom_field_def.code
  device_type_code  text REFERENCES mat.device_type(code),
  rule              text NOT NULL CHECK (rule IN ('MANDATORY', 'OPTIONAL', 'HIDDEN')),
  version           integer NOT NULL DEFAULT 1,
  updated_by        bigint,
  updated_at        timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX field_rule_uk ON mat.field_rule (tenant_id, field_code, coalesce(device_type_code, ''));
CREATE FUNCTION mat.field_rule_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.rule IS DISTINCT FROM OLD.rule THEN NEW.version := OLD.version + 1; NEW.updated_at := now(); END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER field_rule_versioning BEFORE UPDATE ON mat.field_rule FOR EACH ROW EXECUTE FUNCTION mat.field_rule_version();
SELECT mat.enable_tenant_rls('mat.field_rule');
SELECT mat.enable_row_audit('mat.field_rule');

-- E09-03: typed custom fields stored in asset.attributes (JSONB) with schema validation
CREATE TABLE mat.custom_field_def (
  id           bigserial PRIMARY KEY,
  tenant_id    bigint NOT NULL REFERENCES mat.tenant(id),
  tab_code     text NOT NULL REFERENCES mat.lifecycle_tab(code),
  code         text NOT NULL CHECK (code ~ '^cf_[a-z0-9_]{2,40}$'),
  label        text NOT NULL,
  field_type   text NOT NULL CHECK (field_type IN ('TEXT', 'NUMBER', 'DATE', 'LIST')),
  list_values  text[],
  rule         text NOT NULL DEFAULT 'OPTIONAL' CHECK (rule IN ('MANDATORY', 'OPTIONAL', 'HIDDEN')),
  sort_order   integer NOT NULL DEFAULT 100,
  active       boolean NOT NULL DEFAULT true,
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code),
  CONSTRAINT list_needs_values CHECK (field_type <> 'LIST' OR cardinality(list_values) > 0)
);
SELECT mat.enable_tenant_rls('mat.custom_field_def');
SELECT mat.enable_row_audit('mat.custom_field_def');
