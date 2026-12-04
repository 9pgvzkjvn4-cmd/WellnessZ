-- =============================================================================
-- S3_verify.sql - stage 3 schema exit check (E21-08): recalls, requests, disposal, SoD
-- =============================================================================
\ir _header.inc

DO $$
DECLARE v_missing text; v_bad text;
BEGIN
  SELECT string_agg(t, ', ') INTO v_missing
    FROM unnest(ARRAY['recall','recall_match','recall_action','equipment_request','stock_check','approval_threshold',
                      'request_approval','purchase_order_ref','goods_receipt','training_record','disposal_request','write_off']) t
   WHERE to_regclass('mat.' || t) IS NULL;
  PERFORM pg_temp.chk('S3-01', 'Recall, request and disposal tables exist', v_missing IS NULL, v_missing);
  SELECT string_agg(c.relname, ', ') INTO v_bad FROM pg_class c
   WHERE c.oid IN ('mat.recall'::regclass, 'mat.recall_match'::regclass, 'mat.recall_action'::regclass,
                   'mat.equipment_request'::regclass, 'mat.request_approval'::regclass,
                   'mat.disposal_request'::regclass, 'mat.write_off'::regclass)
     AND NOT (c.relrowsecurity AND c.relforcerowsecurity);
  PERFORM pg_temp.chk('S3-02', 'RLS forced on stage 3 tenant tables', v_bad IS NULL, v_bad);
  -- every hard-enforced SoD rule has its database constraint
  SELECT string_agg(r.code || ' -> ' || r.db_constraint, ', ') INTO v_bad FROM mat.sod_rule r
   WHERE r.hard_enforced AND NOT EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conname = r.db_constraint AND c.contype = 'c');
  PERFORM pg_temp.chk('S3-03', 'Every hard-enforced SoD rule has a CHECK constraint', v_bad IS NULL, v_bad);
END $$;
SELECT pg_temp.chk('S3-04', 'Requester cannot approve (approval_sod_requester_not_approver)',
  EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'approval_sod_requester_not_approver'));
SELECT pg_temp.chk('S3-05', 'Disposal requester cannot approve (disposal_sod_requester_not_approver)',
  EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'disposal_sod_requester_not_approver'));
SELECT pg_temp.chk('S3-06', 'Recall action performer cannot verify', EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'recall_action_sod_performer_not_verifier'));
SELECT pg_temp.chk('S3-07', 'Recall closure requires evidence', EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'recall_closure_needs_evidence'));
SELECT pg_temp.chk('S3-08', 'Disposal evidence required for data-bearing devices', EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'disposal_evidence_required'));
SELECT pg_temp.chk('S3-09', 'Approval history and write-offs are immutable',
  (SELECT count(*) FROM pg_trigger WHERE tgname IN ('request_approval_immutable', 'write_off_immutable')) = 2);
SELECT pg_temp.chk('S3-10', 'Disposed assets are read-only (asset_before_update guard)',
  position('DISPOSED' IN pg_get_functiondef('mat.asset_before_update()'::regprocedure)) > 0);
SELECT pg_temp.chk('S3-11', 'Recall matching function present', to_regprocedure('mat.recall_find_matches(bigint)') IS NOT NULL);
SELECT pg_temp.chk('S3-12', 'Replacement requests must link the asset being replaced',
  EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'replacement_links_asset'));

\ir _footer.inc
