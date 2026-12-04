-- =============================================================================
-- V3_2  Stage S3 - controlled disposal: request and approval, sanitisation and
--        environmental evidence, write-off, archive (E17-01, E17-02, E17-03)
-- =============================================================================

CREATE TABLE mat.disposal_request (
  id                        bigserial PRIMARY KEY,
  tenant_id                 bigint NOT NULL REFERENCES mat.tenant(id),
  disposal_no               text NOT NULL,
  asset_id                  bigint NOT NULL REFERENCES mat.asset(id),
  site_id                   bigint NOT NULL REFERENCES mat.site(id),
  reason_code               text NOT NULL CHECK (reason_code IN ('END_OF_LIFE', 'BEYOND_REPAIR', 'RECALL',
                                                                 'OBSOLETE', 'LOST_OR_STOLEN', 'DAMAGED')),
  justification             text NOT NULL,
  status                    text NOT NULL DEFAULT 'REQUESTED'
                            CHECK (status IN ('REQUESTED', 'APPROVED', 'REJECTED', 'EVIDENCED', 'WRITTEN_OFF')),
  requested_by              bigint NOT NULL,
  requested_at              timestamptz NOT NULL DEFAULT now(),
  approved_by               bigint,
  approved_at               timestamptz,
  decision_comment          text,
  data_bearing              boolean NOT NULL DEFAULT false,
  data_wipe_document_id     bigint REFERENCES mat.document(id),
  environmental_document_id bigint REFERENCES mat.document(id),
  disposal_method           text,
  UNIQUE (tenant_id, disposal_no),
  -- E17-01 requester cannot approve
  CONSTRAINT disposal_sod_requester_not_approver CHECK (approved_by IS NULL OR approved_by <> requested_by),
  -- E17-02 certificate upload mandatory where the device type is data-bearing
  CONSTRAINT disposal_evidence_required CHECK (
      status NOT IN ('EVIDENCED', 'WRITTEN_OFF')
      OR (environmental_document_id IS NOT NULL AND (NOT data_bearing OR data_wipe_document_id IS NOT NULL)))
);
CREATE UNIQUE INDEX disposal_one_open_per_asset ON mat.disposal_request (asset_id)
  WHERE status IN ('REQUESTED', 'APPROVED', 'EVIDENCED');
SELECT mat.enable_tenant_rls('mat.disposal_request');
SELECT mat.enable_site_scope('mat.disposal_request');
SELECT mat.enable_row_audit('mat.disposal_request');

CREATE TABLE mat.write_off (
  id                 bigserial PRIMARY KEY,
  tenant_id          bigint NOT NULL REFERENCES mat.tenant(id),
  disposal_id        bigint NOT NULL UNIQUE REFERENCES mat.disposal_request(id),
  asset_id           bigint NOT NULL REFERENCES mat.asset(id),
  book_value         numeric(14,2) NOT NULL DEFAULT 0,
  currency_code      char(3) NOT NULL,
  finance_reference  text,
  retention_until    date NOT NULL,
  written_off_by     bigint NOT NULL,
  written_off_at     timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER write_off_immutable BEFORE UPDATE OR DELETE ON mat.write_off
  FOR EACH ROW EXECUTE FUNCTION mat.immutable_row();
SELECT mat.enable_tenant_rls('mat.write_off');
SELECT mat.enable_row_audit('mat.write_off');
