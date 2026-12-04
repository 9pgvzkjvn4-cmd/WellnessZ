-- =============================================================================
-- V3_0  Stage S3 - recalls and field safety notices (E15-01 .. E15-04)
-- =============================================================================

CREATE TABLE mat.recall (
  id                bigserial PRIMARY KEY,
  tenant_id         bigint NOT NULL REFERENCES mat.tenant(id),
  reference         text NOT NULL,
  source            text NOT NULL CHECK (source IN ('MANUFACTURER', 'AUTHORITY', 'FEED')),
  source_ref        text,
  title             text NOT NULL,
  description       text,
  manufacturer      text,
  affected_models   text[] NOT NULL DEFAULT '{}',
  serial_from       text,
  serial_to         text,
  lots              text[] NOT NULL DEFAULT '{}',
  udi_dis           text[] NOT NULL DEFAULT '{}',
  severity          text NOT NULL DEFAULT 'FSN' CHECK (severity IN ('CLASS_I', 'CLASS_II', 'CLASS_III', 'FSN')),
  issued_date       date,
  status            text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('PENDING_CONFIRMATION', 'OPEN', 'ACTIONING', 'CLOSED')),
  closure_evidence  text,
  closed_by         bigint,
  closed_at         timestamptz,
  created_by        bigint,
  created_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, reference),
  CONSTRAINT recall_closure_needs_evidence CHECK (status <> 'CLOSED' OR (closure_evidence IS NOT NULL AND closed_by IS NOT NULL))
);
SELECT mat.enable_tenant_rls('mat.recall');
SELECT mat.enable_row_audit('mat.recall');

CREATE TABLE mat.recall_match (
  id              bigserial PRIMARY KEY,
  tenant_id       bigint NOT NULL REFERENCES mat.tenant(id),
  recall_id       bigint NOT NULL REFERENCES mat.recall(id),
  asset_id        bigint NOT NULL REFERENCES mat.asset(id),
  match_reason    text NOT NULL,
  status          text NOT NULL DEFAULT 'MATCHED' CHECK (status IN ('MATCHED', 'DISMISSED', 'ACTIONED')),
  dismiss_reason  text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (recall_id, asset_id),
  CONSTRAINT dismiss_needs_reason CHECK (status <> 'DISMISSED' OR length(coalesce(dismiss_reason, '')) >= 3)
);
SELECT mat.enable_tenant_rls('mat.recall_match');
SELECT mat.enable_row_audit('mat.recall_match');

CREATE TABLE mat.recall_action (
  id            bigserial PRIMARY KEY,
  tenant_id     bigint NOT NULL REFERENCES mat.tenant(id),
  recall_id     bigint NOT NULL REFERENCES mat.recall(id),
  asset_id      bigint REFERENCES mat.asset(id),
  action_type   text NOT NULL CHECK (action_type IN ('QUARANTINE', 'INSPECT', 'SOFTWARE_UPDATE', 'REPLACE_PART',
                                                     'RETURN_TO_VENDOR', 'USER_NOTICE', 'VERIFY')),
  assigned_to   bigint REFERENCES mat.app_user(id),
  due_date      date NOT NULL,
  status        text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'DONE', 'VERIFIED')),
  performed_by  bigint,
  performed_at  timestamptz,
  evidence      text,
  verified_by   bigint,
  verified_at   timestamptz,
  escalated_at  timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT recall_action_sod_performer_not_verifier CHECK (verified_by IS NULL OR verified_by <> performed_by)
);
CREATE INDEX recall_action_due_ix ON mat.recall_action (tenant_id, status, due_date);
SELECT mat.enable_tenant_rls('mat.recall_action');
SELECT mat.enable_row_audit('mat.recall_action');

-- E15-02: matching by model, serial range, lot or UDI-DI across the sites the caller may see
CREATE FUNCTION mat.recall_find_matches(p_recall bigint)
  RETURNS TABLE (asset_id bigint, match_reason text)
  LANGUAGE sql STABLE
  SET search_path = mat, pg_temp
AS $$
  SELECT a.id,
         concat_ws(', ',
           CASE WHEN lower(a.model) = ANY (SELECT lower(m) FROM unnest(r.affected_models) m) THEN 'model ' || a.model END,
           CASE WHEN r.serial_from IS NOT NULL AND a.serial_no BETWEEN r.serial_from AND coalesce(r.serial_to, r.serial_from)
                THEN 'serial in range' END,
           CASE WHEN a.udi_lot = ANY (r.lots) THEN 'lot ' || a.udi_lot END,
           CASE WHEN a.udi_di = ANY (r.udi_dis) THEN 'UDI-DI ' || a.udi_di END)
    FROM mat.recall r
    JOIN mat.asset a ON a.tenant_id = r.tenant_id
   WHERE r.id = p_recall
     AND a.status <> 'DISPOSED'
     AND (r.manufacturer IS NULL OR a.manufacturer IS NULL OR lower(a.manufacturer) = lower(r.manufacturer))
     AND (   lower(a.model) = ANY (SELECT lower(m) FROM unnest(r.affected_models) m)
          OR a.udi_di = ANY (r.udi_dis)
          OR a.udi_lot = ANY (r.lots))
     AND (r.serial_from IS NULL OR a.serial_no BETWEEN r.serial_from AND coalesce(r.serial_to, r.serial_from)
          OR a.udi_di = ANY (r.udi_dis) OR a.udi_lot = ANY (r.lots))
$$;
