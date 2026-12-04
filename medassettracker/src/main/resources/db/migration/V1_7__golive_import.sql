-- =============================================================================
-- V1_7  Stage S1 - configuration versions, equipment / location import, go-live job
--        (E06-04, E11-01, E11-03, E11-04)
-- =============================================================================

CREATE TABLE mat.config_version (
  id          bigserial PRIMARY KEY,
  tenant_id   bigint NOT NULL REFERENCES mat.tenant(id),
  version     integer NOT NULL,
  snapshot    jsonb NOT NULL,             -- roles, RACI, SoD, catalogue selection, tabs, field rules
  note        text,
  is_active   boolean NOT NULL DEFAULT true,
  created_by  bigint,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, version)
);
CREATE UNIQUE INDEX config_version_active_uk ON mat.config_version (tenant_id) WHERE is_active;
SELECT mat.enable_tenant_rls('mat.config_version');
SELECT mat.enable_row_audit('mat.config_version');

CREATE TABLE mat.import_batch (
  id            bigserial PRIMARY KEY,
  tenant_id     bigint NOT NULL REFERENCES mat.tenant(id),
  kind          text NOT NULL CHECK (kind IN ('EQUIPMENT', 'LOCATIONS')),
  filename      text NOT NULL,
  status        text NOT NULL DEFAULT 'VALIDATED' CHECK (status IN ('VALIDATED', 'COMMITTED', 'DISCARDED')),
  total_rows    integer NOT NULL DEFAULT 0,
  ok_rows       integer NOT NULL DEFAULT 0,
  error_rows    integer NOT NULL DEFAULT 0,
  created_by    bigint,
  created_at    timestamptz NOT NULL DEFAULT now(),
  committed_at  timestamptz
);
SELECT mat.enable_tenant_rls('mat.import_batch');
SELECT mat.enable_row_audit('mat.import_batch');

CREATE TABLE mat.import_row (
  id                        bigserial PRIMARY KEY,
  tenant_id                 bigint NOT NULL REFERENCES mat.tenant(id),
  batch_id                  bigint NOT NULL REFERENCES mat.import_batch(id) ON DELETE CASCADE,
  row_no                    integer NOT NULL,
  raw                       jsonb NOT NULL,
  matched_device_type_code  text REFERENCES mat.device_type(code),
  match_confidence          numeric(4,3),
  confirmed                 boolean NOT NULL DEFAULT false,
  errors                    text[] NOT NULL DEFAULT '{}',
  created_entity_id         bigint
);
CREATE INDEX import_row_batch_ix ON mat.import_row (batch_id, row_no);
SELECT mat.enable_tenant_rls('mat.import_row');

-- E11-03: resumable bulk generation at go-live
CREATE TABLE mat.golive_job (
  id           bigserial PRIMARY KEY,
  tenant_id    bigint NOT NULL REFERENCES mat.tenant(id),
  status       text NOT NULL DEFAULT 'RUNNING' CHECK (status IN ('RUNNING', 'DONE', 'FAILED')),
  total        integer NOT NULL DEFAULT 0,
  processed    integer NOT NULL DEFAULT 0,
  last_asset_id bigint NOT NULL DEFAULT 0,
  message      text,
  started_by   bigint,
  started_at   timestamptz NOT NULL DEFAULT now(),
  finished_at  timestamptz
);
SELECT mat.enable_tenant_rls('mat.golive_job');
