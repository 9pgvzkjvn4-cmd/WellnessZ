-- =============================================================================
-- V1_1  Stage S1 - wizard framework state, facility identity, reminders
--        (E01-09, E05-03, E05-04)
-- =============================================================================

-- E01-09: wizard step status and draft per step and tenant
CREATE TABLE mat.wizard_step_state (
  tenant_id   bigint NOT NULL REFERENCES mat.tenant(id),
  step_no     integer NOT NULL CHECK (step_no BETWEEN 1 AND 6),
  status      text NOT NULL DEFAULT 'NOT_STARTED'
              CHECK (status IN ('NOT_STARTED', 'IN_PROGRESS', 'COMPLETE', 'BLOCKED')),
  draft       jsonb NOT NULL DEFAULT '{}',
  updated_by  bigint,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, step_no)
);
SELECT mat.enable_tenant_rls('mat.wizard_step_state');

-- E05-03 / E05-04: facility identity (wizard step 1)
CREATE TABLE mat.facility_profile (
  tenant_id               bigint PRIMARY KEY REFERENCES mat.tenant(id),
  legal_names             jsonb NOT NULL DEFAULT '{}',       -- {"en": "...", "ar": "..."}
  facility_type           text NOT NULL DEFAULT 'HOSPITAL'
                          CHECK (facility_type IN ('HOSPITAL', 'CLINIC', 'HEALTHCARE_NETWORK', 'LABORATORY',
                                                   'DIAGNOSTIC_CENTRE', 'AMBULANCE_SERVICE', 'DENTAL', 'OTHER')),
  licence_expiry          date,
  accreditations          jsonb NOT NULL DEFAULT '[]',       -- [{"body":"JCI","expiry":"2028-01-01"}]
  contact_email           text,
  address                 text,
  certificate_object_key  text,
  certificate_filename    text,
  certificate_content_type text,
  certificate_size        bigint,
  certificate_uploaded_at timestamptz,
  updated_by              bigint,
  updated_at              timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER facility_profile_touch BEFORE UPDATE ON mat.facility_profile FOR EACH ROW EXECUTE FUNCTION mat.touch_updated_at();
SELECT mat.enable_tenant_rls('mat.facility_profile');
SELECT mat.enable_row_audit('mat.facility_profile');

-- Generic reminders (licence expiry, document expiry, contract expiry ...) at 60/30/7 days
CREATE TABLE mat.reminder (
  id              bigserial PRIMARY KEY,
  tenant_id       bigint NOT NULL REFERENCES mat.tenant(id),
  kind            text NOT NULL CHECK (kind IN ('LICENCE_EXPIRY', 'ACCREDITATION_EXPIRY', 'DOCUMENT_EXPIRY',
                                                'CONTRACT_EXPIRY', 'TEST_EQUIPMENT_CALIBRATION')),
  ref_entity      text NOT NULL,
  ref_id          bigint NOT NULL,
  title           text NOT NULL,
  due_date        date NOT NULL,
  remind_days     integer[] NOT NULL DEFAULT '{60,30,7}',
  last_sent_days  integer,
  status          text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'DONE')),
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, kind, ref_entity, ref_id)
);
CREATE INDEX reminder_due_ix ON mat.reminder (status, due_date);
SELECT mat.enable_tenant_rls('mat.reminder');
