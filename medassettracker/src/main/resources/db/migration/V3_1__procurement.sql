-- =============================================================================
-- V3_1  Stage S3 - needs and replacement requests, stock check, approvals by threshold,
--        ERP-neutral PO link, goods receipt, acceptance and training (E16-01 .. E16-05)
-- =============================================================================

CREATE TABLE mat.equipment_request (
  id                      bigserial PRIMARY KEY,
  tenant_id               bigint NOT NULL REFERENCES mat.tenant(id),
  request_no              text NOT NULL,
  site_id                 bigint NOT NULL REFERENCES mat.site(id),
  request_type            text NOT NULL CHECK (request_type IN ('NEW', 'REPLACEMENT')),
  device_type_code        text NOT NULL REFERENCES mat.device_type(code),
  replaces_asset_id       bigint REFERENCES mat.asset(id),
  quantity                integer NOT NULL DEFAULT 1 CHECK (quantity > 0),
  clinical_justification  text NOT NULL,
  estimated_cost          numeric(14,2) NOT NULL CHECK (estimated_cost >= 0),
  currency_code           char(3) NOT NULL,
  status                  text NOT NULL DEFAULT 'SUBMITTED'
                          CHECK (status IN ('SUBMITTED', 'STOCK_CHECKED', 'TRANSFER_OFFERED', 'PENDING_APPROVAL',
                                            'APPROVED', 'REJECTED', 'ORDERED', 'RECEIVED', 'CLOSED', 'WITHDRAWN')),
  requested_by            bigint NOT NULL,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, request_no),
  CONSTRAINT replacement_links_asset CHECK (request_type <> 'REPLACEMENT' OR replaces_asset_id IS NOT NULL)
);
CREATE TRIGGER equipment_request_touch BEFORE UPDATE ON mat.equipment_request FOR EACH ROW EXECUTE FUNCTION mat.touch_updated_at();
SELECT mat.enable_tenant_rls('mat.equipment_request');
SELECT mat.enable_site_scope('mat.equipment_request');
SELECT mat.enable_row_audit('mat.equipment_request');

CREATE TABLE mat.stock_check (
  id                   bigserial PRIMARY KEY,
  tenant_id            bigint NOT NULL REFERENCES mat.tenant(id),
  request_id           bigint NOT NULL REFERENCES mat.equipment_request(id),
  idle_threshold_days  integer NOT NULL,
  candidates           jsonb NOT NULL DEFAULT '[]',
  outcome              text NOT NULL CHECK (outcome IN ('NONE_AVAILABLE', 'TRANSFER_OFFERED', 'TRANSFER_ACCEPTED', 'TRANSFER_DECLINED')),
  checked_by           bigint,
  checked_at           timestamptz NOT NULL DEFAULT now()
);
SELECT mat.enable_tenant_rls('mat.stock_check');
SELECT mat.enable_row_audit('mat.stock_check');

-- thresholds per currency (E16-03)
CREATE TABLE mat.approval_threshold (
  id             bigserial PRIMARY KEY,
  tenant_id      bigint NOT NULL REFERENCES mat.tenant(id),
  currency_code  char(3) NOT NULL,
  level_no       integer NOT NULL CHECK (level_no BETWEEN 1 AND 5),
  min_amount     numeric(14,2) NOT NULL,
  approver_role  text NOT NULL REFERENCES mat.role_template(code),
  UNIQUE (tenant_id, currency_code, level_no)
);
SELECT mat.enable_tenant_rls('mat.approval_threshold');
SELECT mat.enable_row_audit('mat.approval_threshold');

CREATE TABLE mat.request_approval (
  id             bigserial PRIMARY KEY,
  tenant_id      bigint NOT NULL REFERENCES mat.tenant(id),
  request_id     bigint NOT NULL REFERENCES mat.equipment_request(id),
  level_no       integer NOT NULL,
  approver_role  text NOT NULL,
  requested_by   bigint NOT NULL,              -- copy of the requester, for the SoD constraint
  decided_by     bigint NOT NULL,
  decision       text NOT NULL CHECK (decision IN ('APPROVED', 'REJECTED')),
  comment        text,
  decided_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (request_id, level_no),
  CONSTRAINT approval_sod_requester_not_approver CHECK (decided_by <> requested_by)
);
-- approval history is immutable
CREATE FUNCTION mat.immutable_row() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION '% rows are immutable', TG_TABLE_NAME USING ERRCODE = '23514'; END $$;
CREATE TRIGGER request_approval_immutable BEFORE UPDATE OR DELETE ON mat.request_approval
  FOR EACH ROW EXECUTE FUNCTION mat.immutable_row();
SELECT mat.enable_tenant_rls('mat.request_approval');
SELECT mat.enable_row_audit('mat.request_approval');

-- E16-04: ERP-neutral PO reference (CSV export + outbox event, no ERP-specific code)
CREATE TABLE mat.purchase_order_ref (
  id             bigserial PRIMARY KEY,
  tenant_id      bigint NOT NULL REFERENCES mat.tenant(id),
  request_id     bigint NOT NULL REFERENCES mat.equipment_request(id),
  po_number      text NOT NULL,
  supplier       text NOT NULL,
  amount         numeric(14,2) NOT NULL,
  currency_code  char(3) NOT NULL,
  erp_reference  text,
  ordered_at     date NOT NULL DEFAULT current_date,
  created_by     bigint,
  UNIQUE (tenant_id, po_number)
);
SELECT mat.enable_tenant_rls('mat.purchase_order_ref');
SELECT mat.enable_row_audit('mat.purchase_order_ref');

-- E16-05: goods receipt creates assets IN_STOCK and acceptance work orders
CREATE TABLE mat.goods_receipt (
  id           bigserial PRIMARY KEY,
  tenant_id    bigint NOT NULL REFERENCES mat.tenant(id),
  request_id   bigint NOT NULL REFERENCES mat.equipment_request(id),
  received_by  bigint NOT NULL,
  received_at  timestamptz NOT NULL DEFAULT now(),
  asset_ids    bigint[] NOT NULL DEFAULT '{}',
  note         text
);
SELECT mat.enable_tenant_rls('mat.goods_receipt');
SELECT mat.enable_row_audit('mat.goods_receipt');

CREATE TABLE mat.training_record (
  id           bigserial PRIMARY KEY,
  tenant_id    bigint NOT NULL REFERENCES mat.tenant(id),
  asset_id     bigint NOT NULL REFERENCES mat.asset(id),
  trainee      text NOT NULL,
  trainer      text NOT NULL,
  trained_on   date NOT NULL,
  notes        text,
  created_by   bigint,
  created_at   timestamptz NOT NULL DEFAULT now()
);
SELECT mat.enable_tenant_rls('mat.training_record');
SELECT mat.enable_row_audit('mat.training_record');
