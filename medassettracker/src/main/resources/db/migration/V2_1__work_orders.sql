-- =============================================================================
-- V2_1  Stage S2 - work orders, checklists incl. IEC 62353, technician execution,
--        sign-off with SoD, fault reports, test equipment, vendors and contracts
--        (E13-01 .. E13-07)
-- =============================================================================

-- ---------- shared checklist templates (versioned) ----------
CREATE TABLE mat.checklist_template (
  id                bigserial PRIMARY KEY,
  code              text NOT NULL,
  version           integer NOT NULL DEFAULT 1,
  name              text NOT NULL,
  kind              text NOT NULL CHECK (kind IN ('PM', 'CALIBRATION', 'SAFETY', 'ACCEPTANCE')),
  device_type_code  text REFERENCES mat.device_type(code),   -- NULL = generic
  electrical_class  text,                                     -- generic safety templates per class/applied part
  applied_part      text,
  standard_ref      text,
  active            boolean NOT NULL DEFAULT true,
  UNIQUE (code, version)
);
SELECT mat.register_shared('mat.checklist_template', 'Checklist templates (PM, calibration, IEC 62353 safety, acceptance)');

CREATE TABLE mat.checklist_item (
  id           bigserial PRIMARY KEY,
  template_id  bigint NOT NULL REFERENCES mat.checklist_template(id),
  seq          integer NOT NULL,
  item_type    text NOT NULL CHECK (item_type IN ('CHECK', 'READING')),
  label        text NOT NULL,
  unit         text,
  min_value    numeric,
  max_value    numeric,
  required     boolean NOT NULL DEFAULT true,
  guidance     text,
  UNIQUE (template_id, seq)
);
SELECT mat.register_shared('mat.checklist_item', 'Checklist items with measurement limits');

-- ---------- vendors, contracts, test equipment ----------
CREATE TABLE mat.service_vendor (
  id             bigserial PRIMARY KEY,
  tenant_id      bigint NOT NULL REFERENCES mat.tenant(id),
  name           text NOT NULL,
  contact_email  text,
  phone          text,
  active         boolean NOT NULL DEFAULT true,
  UNIQUE (tenant_id, name)
);
SELECT mat.enable_tenant_rls('mat.service_vendor');

-- SERVICE_VENDOR users belong to a vendor and see only work assigned to it (E13-06)
CREATE TABLE mat.vendor_user (
  vendor_id  bigint NOT NULL REFERENCES mat.service_vendor(id),
  user_id    bigint NOT NULL REFERENCES mat.app_user(id) ON DELETE CASCADE,
  tenant_id  bigint NOT NULL REFERENCES mat.tenant(id),
  PRIMARY KEY (vendor_id, user_id)
);
SELECT mat.enable_tenant_rls('mat.vendor_user');

CREATE TABLE mat.service_contract (
  id                  bigserial PRIMARY KEY,
  tenant_id           bigint NOT NULL REFERENCES mat.tenant(id),
  vendor_id           bigint NOT NULL REFERENCES mat.service_vendor(id),
  reference           text NOT NULL,
  scope               text,
  start_date          date NOT NULL,
  end_date            date NOT NULL,
  sla_response_hours  integer NOT NULL DEFAULT 24,
  sla_fix_hours       integer NOT NULL DEFAULT 72,
  annual_value        numeric(14,2),
  currency_code       char(3),
  created_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, reference),
  CHECK (end_date >= start_date)
);
SELECT mat.enable_tenant_rls('mat.service_contract');
SELECT mat.enable_row_audit('mat.service_contract');

CREATE TABLE mat.contract_asset (
  contract_id  bigint NOT NULL REFERENCES mat.service_contract(id),
  asset_id     bigint NOT NULL REFERENCES mat.asset(id),
  tenant_id    bigint NOT NULL REFERENCES mat.tenant(id),
  PRIMARY KEY (contract_id, asset_id)
);
SELECT mat.enable_tenant_rls('mat.contract_asset');

-- E13-07: reference test equipment with its own calibration due date
CREATE TABLE mat.test_equipment (
  id                bigserial PRIMARY KEY,
  tenant_id         bigint NOT NULL REFERENCES mat.tenant(id),
  name              text NOT NULL,
  manufacturer      text,
  model             text,
  serial_no         text NOT NULL,
  calibration_due   date NOT NULL,
  certificate_ref   text,
  active            boolean NOT NULL DEFAULT true,
  UNIQUE (tenant_id, serial_no)
);
SELECT mat.enable_tenant_rls('mat.test_equipment');
SELECT mat.enable_row_audit('mat.test_equipment');

-- ---------- fault reports from clinical users (E13-05) ----------
CREATE TABLE mat.fault_report (
  id              bigserial PRIMARY KEY,
  tenant_id       bigint NOT NULL REFERENCES mat.tenant(id),
  asset_id        bigint NOT NULL REFERENCES mat.asset(id),
  site_id         bigint NOT NULL REFERENCES mat.site(id),
  description     text NOT NULL,
  severity        text NOT NULL DEFAULT 'MEDIUM' CHECK (severity IN ('LOW', 'MEDIUM', 'HIGH', 'URGENT')),
  out_of_service  boolean NOT NULL DEFAULT false,
  status          text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'WO_CREATED', 'RESOLVED')),
  work_order_id   bigint,
  reported_by     bigint NOT NULL,
  reported_at     timestamptz NOT NULL DEFAULT now()
);
SELECT mat.enable_tenant_rls('mat.fault_report');
SELECT mat.enable_site_scope('mat.fault_report');
SELECT mat.enable_row_audit('mat.fault_report');

-- ---------- work orders (E13-01) ----------
CREATE TABLE mat.work_order (
  id                     bigserial PRIMARY KEY,
  tenant_id              bigint NOT NULL REFERENCES mat.tenant(id),
  wo_number              text NOT NULL,
  asset_id               bigint NOT NULL REFERENCES mat.asset(id),
  site_id                bigint NOT NULL REFERENCES mat.site(id),
  kind                   text NOT NULL CHECK (kind IN ('PM', 'CALIBRATION', 'SAFETY', 'CORRECTIVE', 'ACCEPTANCE')),
  status                 text NOT NULL DEFAULT 'OPEN'
                         CHECK (status IN ('OPEN', 'ASSIGNED', 'IN_PROGRESS', 'AWAITING_SIGNOFF', 'CLOSED', 'CANCELLED')),
  priority               text NOT NULL DEFAULT 'MEDIUM' CHECK (priority IN ('LOW', 'MEDIUM', 'HIGH', 'URGENT')),
  title                  text NOT NULL,
  schedule_id            bigint REFERENCES mat.maintenance_schedule(id),
  fault_report_id        bigint REFERENCES mat.fault_report(id),
  parent_wo_id           bigint REFERENCES mat.work_order(id),
  checklist_template_id  bigint REFERENCES mat.checklist_template(id),
  vendor_id              bigint REFERENCES mat.service_vendor(id),
  test_equipment_id      bigint REFERENCES mat.test_equipment(id),
  due_date               date,
  assigned_to            bigint REFERENCES mat.app_user(id),
  performed_by           bigint REFERENCES mat.app_user(id),
  started_at             timestamptz,
  completed_at           timestamptz,
  result                 text CHECK (result IN ('PASS', 'FAIL', 'NA')),
  labour_minutes         integer CHECK (labour_minutes >= 0),
  findings               text,
  signed_off_by          bigint REFERENCES mat.app_user(id),
  signed_off_at          timestamptz,
  signature_hash         text,
  cancel_reason          text,
  version                integer NOT NULL DEFAULT 1,
  created_by             bigint,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, wo_number),
  -- E13-04 / E07-04: the performer can never sign off their own work
  CONSTRAINT wo_sod_performer_not_signer CHECK (signed_off_by IS NULL OR signed_off_by <> performed_by),
  CONSTRAINT wo_closed_is_signed CHECK (status <> 'CLOSED' OR signed_off_by IS NOT NULL)
);
CREATE INDEX work_order_status_ix ON mat.work_order (tenant_id, status, due_date);
CREATE INDEX work_order_asset_ix ON mat.work_order (asset_id, created_at DESC);
CREATE INDEX work_order_assignee_ix ON mat.work_order (assigned_to, status);
CREATE UNIQUE INDEX work_order_open_schedule_uk ON mat.work_order (schedule_id)
  WHERE schedule_id IS NOT NULL AND status NOT IN ('CLOSED', 'CANCELLED');

ALTER TABLE mat.fault_report ADD CONSTRAINT fault_report_wo_fk FOREIGN KEY (work_order_id) REFERENCES mat.work_order(id);

-- Signed records are immutable (E13-04)
CREATE FUNCTION mat.work_order_guard() RETURNS trigger
  LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'work orders are never deleted; cancel instead' USING ERRCODE = '23514';
  END IF;
  IF OLD.signed_off_at IS NOT NULL THEN
    RAISE EXCEPTION 'work order % is signed off and immutable', OLD.wo_number USING ERRCODE = '23514';
  END IF;
  IF OLD.status = 'CANCELLED' THEN
    RAISE EXCEPTION 'work order % is cancelled', OLD.wo_number USING ERRCODE = '23514';
  END IF;
  NEW.version := OLD.version + 1;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
CREATE TRIGGER work_order_guard BEFORE UPDATE OR DELETE ON mat.work_order FOR EACH ROW EXECUTE FUNCTION mat.work_order_guard();

SELECT mat.enable_tenant_rls('mat.work_order');
SELECT mat.enable_site_scope('mat.work_order');
SELECT mat.enable_row_audit('mat.work_order');

CREATE TABLE mat.wo_reading (
  id                 bigserial PRIMARY KEY,
  tenant_id          bigint NOT NULL REFERENCES mat.tenant(id),
  work_order_id      bigint NOT NULL REFERENCES mat.work_order(id),
  checklist_item_id  bigint NOT NULL REFERENCES mat.checklist_item(id),
  value_numeric      numeric,
  value_bool         boolean,
  note               text,
  pass               boolean NOT NULL,
  recorded_by        bigint,
  recorded_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (work_order_id, checklist_item_id)
);
SELECT mat.enable_tenant_rls('mat.wo_reading');
SELECT mat.enable_row_audit('mat.wo_reading');

CREATE TABLE mat.wo_part (
  id             bigserial PRIMARY KEY,
  tenant_id      bigint NOT NULL REFERENCES mat.tenant(id),
  work_order_id  bigint NOT NULL REFERENCES mat.work_order(id),
  part_no        text,
  description    text NOT NULL,
  quantity       numeric(10,2) NOT NULL CHECK (quantity > 0),
  unit_cost      numeric(14,2),
  created_at     timestamptz NOT NULL DEFAULT now()
);
SELECT mat.enable_tenant_rls('mat.wo_part');
SELECT mat.enable_row_audit('mat.wo_part');

-- readings and parts of a signed work order are immutable too
CREATE FUNCTION mat.wo_child_guard() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = mat, pg_temp
AS $$
DECLARE v_signed timestamptz;
BEGIN
  SELECT signed_off_at INTO v_signed FROM mat.work_order
   WHERE id = CASE WHEN TG_OP = 'DELETE' THEN OLD.work_order_id ELSE NEW.work_order_id END;
  IF v_signed IS NOT NULL THEN
    RAISE EXCEPTION 'work order is signed off; % on % rejected', TG_OP, TG_TABLE_NAME USING ERRCODE = '23514';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER wo_reading_guard BEFORE INSERT OR UPDATE OR DELETE ON mat.wo_reading FOR EACH ROW EXECUTE FUNCTION mat.wo_child_guard();
CREATE TRIGGER wo_part_guard BEFORE INSERT OR UPDATE OR DELETE ON mat.wo_part FOR EACH ROW EXECUTE FUNCTION mat.wo_child_guard();

CREATE TABLE mat.vendor_visit (
  id             bigserial PRIMARY KEY,
  tenant_id      bigint NOT NULL REFERENCES mat.tenant(id),
  vendor_id      bigint NOT NULL REFERENCES mat.service_vendor(id),
  contract_id    bigint REFERENCES mat.service_contract(id),
  work_order_id  bigint REFERENCES mat.work_order(id),
  called_at      timestamptz NOT NULL,
  arrived_at     timestamptz,
  completed_at   timestamptz,
  report         text,
  sla_breached   boolean NOT NULL DEFAULT false,
  created_at     timestamptz NOT NULL DEFAULT now()
);
SELECT mat.enable_tenant_rls('mat.vendor_visit');
SELECT mat.enable_row_audit('mat.vendor_visit');
