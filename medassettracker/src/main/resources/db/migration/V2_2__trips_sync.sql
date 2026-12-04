-- =============================================================================
-- V2_2  Stage S2 - field trips, offline work list download and conflict-safe sync
--        (E14-01, E14-02, E14-03)
-- =============================================================================

CREATE TABLE mat.field_trip (
  id            bigserial PRIMARY KEY,
  tenant_id     bigint NOT NULL REFERENCES mat.tenant(id),
  trip_code     text NOT NULL,
  name          text NOT NULL,
  site_ids      bigint[] NOT NULL,
  window_start  date NOT NULL,
  window_end    date NOT NULL,
  lead_user_id  bigint REFERENCES mat.app_user(id),
  status        text NOT NULL DEFAULT 'PLANNED' CHECK (status IN ('PLANNED', 'IN_PROGRESS', 'RETURNED', 'CLOSED')),
  kit_list      jsonb NOT NULL DEFAULT '[]',
  travel_notes  text,
  report        text,
  created_by    bigint,
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, trip_code),
  CHECK (window_end >= window_start)
);
SELECT mat.enable_tenant_rls('mat.field_trip');
SELECT mat.enable_row_audit('mat.field_trip');

CREATE TABLE mat.trip_work_order (
  trip_id        bigint NOT NULL REFERENCES mat.field_trip(id) ON DELETE CASCADE,
  work_order_id  bigint NOT NULL REFERENCES mat.work_order(id),
  tenant_id      bigint NOT NULL REFERENCES mat.tenant(id),
  PRIMARY KEY (trip_id, work_order_id)
);
SELECT mat.enable_tenant_rls('mat.trip_work_order');

CREATE TABLE mat.sync_batch (
  id           bigserial PRIMARY KEY,
  tenant_id    bigint NOT NULL REFERENCES mat.tenant(id),
  user_id      bigint NOT NULL REFERENCES mat.app_user(id),
  trip_id      bigint REFERENCES mat.field_trip(id),
  device_label text,
  items        integer NOT NULL DEFAULT 0,
  applied      integer NOT NULL DEFAULT 0,
  conflicts    integer NOT NULL DEFAULT 0,
  received_at  timestamptz NOT NULL DEFAULT now()
);
SELECT mat.enable_tenant_rls('mat.sync_batch');
SELECT mat.enable_row_audit('mat.sync_batch');

-- Nothing is silently overwritten: a stale client version becomes a conflict for decision
CREATE TABLE mat.sync_conflict (
  id              bigserial PRIMARY KEY,
  tenant_id       bigint NOT NULL REFERENCES mat.tenant(id),
  batch_id        bigint NOT NULL REFERENCES mat.sync_batch(id),
  entity          text NOT NULL,
  entity_id       bigint NOT NULL,
  client_version  integer NOT NULL,
  server_version  integer NOT NULL,
  client_data     jsonb NOT NULL,
  server_data     jsonb NOT NULL,
  status          text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'KEPT_SERVER', 'APPLIED_CLIENT')),
  resolved_by     bigint,
  resolved_at     timestamptz
);
SELECT mat.enable_tenant_rls('mat.sync_conflict');
SELECT mat.enable_row_audit('mat.sync_conflict');
