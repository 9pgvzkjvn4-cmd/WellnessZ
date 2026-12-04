-- =============================================================================
-- V1_6  Stage S1 - asset register, status model, custody chain, schedules, saved views
--        (E10-01, E10-02, E10-04, E10-05, E10-06, E10-07)
-- =============================================================================

CREATE TABLE mat.asset_status (
  code        text PRIMARY KEY,
  sort_order  integer NOT NULL,
  terminal    boolean NOT NULL DEFAULT false
);
SELECT mat.register_shared('mat.asset_status', 'Asset statuses');

CREATE TABLE mat.asset_status_transition (
  from_status  text NOT NULL REFERENCES mat.asset_status(code),
  to_status    text NOT NULL REFERENCES mat.asset_status(code),
  PRIMARY KEY (from_status, to_status)
);
SELECT mat.register_shared('mat.asset_status_transition', 'Allowed asset status transitions');

INSERT INTO mat.asset_status(code, sort_order, terminal) VALUES
  ('IN_STOCK', 1, false), ('IN_SERVICE', 2, false), ('UNDER_REPAIR', 3, false),
  ('QUARANTINED', 4, false), ('RECALLED', 5, false), ('OUT_OF_SERVICE', 6, false), ('DISPOSED', 7, true);

INSERT INTO mat.asset_status_transition(from_status, to_status) VALUES
  ('IN_STOCK', 'IN_SERVICE'), ('IN_STOCK', 'QUARANTINED'), ('IN_STOCK', 'RECALLED'), ('IN_STOCK', 'DISPOSED'),
  ('IN_STOCK', 'OUT_OF_SERVICE'),
  ('IN_SERVICE', 'UNDER_REPAIR'), ('IN_SERVICE', 'QUARANTINED'), ('IN_SERVICE', 'RECALLED'),
  ('IN_SERVICE', 'OUT_OF_SERVICE'), ('IN_SERVICE', 'IN_STOCK'),
  ('UNDER_REPAIR', 'IN_SERVICE'), ('UNDER_REPAIR', 'OUT_OF_SERVICE'), ('UNDER_REPAIR', 'QUARANTINED'),
  ('QUARANTINED', 'IN_SERVICE'), ('QUARANTINED', 'UNDER_REPAIR'), ('QUARANTINED', 'OUT_OF_SERVICE'),
  ('QUARANTINED', 'RECALLED'),
  ('RECALLED', 'IN_SERVICE'), ('RECALLED', 'QUARANTINED'), ('RECALLED', 'OUT_OF_SERVICE'),
  ('OUT_OF_SERVICE', 'IN_SERVICE'), ('OUT_OF_SERVICE', 'UNDER_REPAIR'), ('OUT_OF_SERVICE', 'DISPOSED'),
  ('OUT_OF_SERVICE', 'IN_STOCK');

CREATE TABLE mat.asset (
  id                   bigserial PRIMARY KEY,
  tenant_id            bigint NOT NULL REFERENCES mat.tenant(id),
  asset_tag            text NOT NULL,
  device_type_code     text NOT NULL REFERENCES mat.device_type(code),
  site_id              bigint NOT NULL REFERENCES mat.site(id),
  room_id              bigint REFERENCES mat.room(id),
  status               text NOT NULL DEFAULT 'IN_STOCK' REFERENCES mat.asset_status(code),
  manufacturer         text,
  model                text,
  serial_no            text,
  udi_di               text,                 -- GS1 (01)
  udi_lot              text,                 -- GS1 (10)
  udi_serial           text,                 -- GS1 (21)
  udi_expiry           date,                 -- GS1 (17)
  udi_mfg_date         date,                 -- GS1 (11)
  udi_raw              text,
  owner_department     text,
  custodian_user_id    bigint REFERENCES mat.app_user(id),
  purchase_date        date,
  purchase_cost        numeric(14,2),
  currency_code        char(3),
  supplier             text,
  po_number            text,
  warranty_expiry      date,
  acceptance_date      date,
  commission_date      date,
  expected_life_years  integer,
  risk_score           integer,
  attributes           jsonb NOT NULL DEFAULT '{}',    -- other tab fields + custom fields (E09-03)
  qr_token             uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
  version              integer NOT NULL DEFAULT 1,     -- optimistic locking / offline sync (E14-03)
  created_by           bigint,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, asset_tag)
);
CREATE INDEX asset_site_ix ON mat.asset (tenant_id, site_id, status);
CREATE INDEX asset_type_ix ON mat.asset (tenant_id, device_type_code);
CREATE INDEX asset_serial_ix ON mat.asset (tenant_id, serial_no);
CREATE INDEX asset_model_ix ON mat.asset (tenant_id, lower(model));
CREATE INDEX asset_udi_ix ON mat.asset (udi_di) WHERE udi_di IS NOT NULL;
CREATE INDEX asset_attributes_gin ON mat.asset USING gin (attributes jsonb_path_ops);
CREATE INDEX asset_search_trgm ON mat.asset USING gin
  ((asset_tag || ' ' || coalesce(serial_no, '') || ' ' || coalesce(model, '') || ' ' || coalesce(manufacturer, '')) public.gin_trgm_ops);

CREATE FUNCTION mat.asset_before_update() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = mat, pg_temp
AS $$
BEGIN
  -- E17-03: disposed assets are read-only
  IF OLD.status = 'DISPOSED' THEN
    RAISE EXCEPTION 'asset % is disposed and read-only', OLD.asset_tag USING ERRCODE = '23514';
  END IF;
  -- E10-07: validated transitions + history
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NOT EXISTS (SELECT 1 FROM mat.asset_status_transition WHERE from_status = OLD.status AND to_status = NEW.status) THEN
      RAISE EXCEPTION 'asset status change % -> % is not allowed', OLD.status, NEW.status USING ERRCODE = '23514';
    END IF;
    INSERT INTO mat.asset_status_history(tenant_id, asset_id, from_status, to_status, changed_by, reason)
    VALUES (OLD.tenant_id, OLD.id, OLD.status, NEW.status, mat.current_user_id(),
            nullif(current_setting('mat.status_reason', true), ''));
  END IF;
  NEW.version := OLD.version + 1;
  NEW.updated_at := now();
  RETURN NEW;
END $$;

CREATE TABLE mat.asset_status_history (
  id           bigserial PRIMARY KEY,
  tenant_id    bigint NOT NULL REFERENCES mat.tenant(id),
  asset_id     bigint NOT NULL REFERENCES mat.asset(id),
  from_status  text,
  to_status    text NOT NULL,
  changed_by   bigint,
  changed_at   timestamptz NOT NULL DEFAULT now(),
  reason       text
);
CREATE INDEX asset_status_history_asset_ix ON mat.asset_status_history (asset_id, changed_at);
SELECT mat.enable_tenant_rls('mat.asset_status_history');

CREATE TRIGGER asset_before_update BEFORE UPDATE ON mat.asset FOR EACH ROW EXECUTE FUNCTION mat.asset_before_update();
CREATE FUNCTION mat.asset_no_delete() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'assets are never deleted; use disposal' USING ERRCODE = '23514'; END $$;
CREATE TRIGGER asset_no_delete BEFORE DELETE ON mat.asset FOR EACH ROW EXECUTE FUNCTION mat.asset_no_delete();

SELECT mat.enable_tenant_rls('mat.asset');
SELECT mat.enable_site_scope('mat.asset');
SELECT mat.enable_row_audit('mat.asset');

-- E10-04: moves and transfers with custody chain; site transfers need approval (SoD)
CREATE TABLE mat.custody_move (
  id                 bigserial PRIMARY KEY,
  tenant_id          bigint NOT NULL REFERENCES mat.tenant(id),
  asset_id           bigint NOT NULL REFERENCES mat.asset(id),
  move_type          text NOT NULL CHECK (move_type IN ('ROOM_MOVE', 'SITE_TRANSFER')),
  from_site_id       bigint REFERENCES mat.site(id),
  from_room_id       bigint REFERENCES mat.room(id),
  to_site_id         bigint NOT NULL REFERENCES mat.site(id),
  to_room_id         bigint REFERENCES mat.room(id),
  status             text NOT NULL CHECK (status IN ('COMPLETED', 'PENDING_APPROVAL', 'REJECTED')),
  confirmed_by_scan  boolean NOT NULL DEFAULT false,
  note               text,
  requested_by       bigint NOT NULL,
  requested_at       timestamptz NOT NULL DEFAULT now(),
  approved_by        bigint,
  approved_at        timestamptz,
  CONSTRAINT custody_sod_requester_not_approver CHECK (approved_by IS NULL OR approved_by <> requested_by)
);
CREATE INDEX custody_move_asset_ix ON mat.custody_move (asset_id, requested_at);
SELECT mat.enable_tenant_rls('mat.custody_move');
SELECT mat.enable_row_audit('mat.custody_move');

-- E10-05: generated schedules; regeneration deactivates the previous generation (history kept)
CREATE TABLE mat.maintenance_schedule (
  id              bigserial PRIMARY KEY,
  tenant_id       bigint NOT NULL REFERENCES mat.tenant(id),
  asset_id        bigint NOT NULL REFERENCES mat.asset(id),
  site_id         bigint NOT NULL REFERENCES mat.site(id),
  kind            text NOT NULL CHECK (kind IN ('PM', 'CALIBRATION', 'SAFETY')),
  interval_value  integer NOT NULL,
  interval_unit   text NOT NULL CHECK (interval_unit IN ('DAY', 'WEEK', 'MONTH', 'YEAR')),
  source          text NOT NULL CHECK (source IN ('CATALOGUE', 'OVERRIDE')),
  source_ref      text,
  last_done_date  date,
  next_due_date   date NOT NULL,          -- date in the site's time zone
  generation      integer NOT NULL DEFAULT 1,
  active          boolean NOT NULL DEFAULT true,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX maintenance_schedule_active_uk ON mat.maintenance_schedule (asset_id, kind) WHERE active;
CREATE INDEX maintenance_schedule_due_ix ON mat.maintenance_schedule (tenant_id, active, next_due_date);
SELECT mat.enable_tenant_rls('mat.maintenance_schedule');
SELECT mat.enable_site_scope('mat.maintenance_schedule');
SELECT mat.enable_row_audit('mat.maintenance_schedule');

-- E10-06: saved filtered views per user
CREATE TABLE mat.saved_view (
  id         bigserial PRIMARY KEY,
  tenant_id  bigint NOT NULL REFERENCES mat.tenant(id),
  user_id    bigint NOT NULL REFERENCES mat.app_user(id) ON DELETE CASCADE,
  name       text NOT NULL,
  filters    jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, name)
);
SELECT mat.enable_tenant_rls('mat.saved_view');
