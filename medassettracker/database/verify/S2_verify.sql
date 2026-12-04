-- =============================================================================
-- S2_verify.sql - stage 2 schema exit check (E21-06): work orders, documents, sync
-- =============================================================================
\ir _header.inc

DO $$
DECLARE v_missing text; v_bad text;
BEGIN
  SELECT string_agg(t, ', ') INTO v_missing
    FROM unnest(ARRAY['document','document_version','notification','work_order','wo_reading','wo_part','fault_report',
                      'test_equipment','service_vendor','service_contract','vendor_visit','field_trip','trip_work_order',
                      'sync_batch','sync_conflict','checklist_template','checklist_item']) t
   WHERE to_regclass('mat.' || t) IS NULL;
  PERFORM pg_temp.chk('S2-01', 'Stage 2 tables exist', v_missing IS NULL, v_missing);
  SELECT string_agg(c.relname, ', ') INTO v_bad FROM pg_class c
   WHERE c.oid IN ('mat.document'::regclass, 'mat.document_version'::regclass, 'mat.work_order'::regclass,
                   'mat.wo_reading'::regclass, 'mat.wo_part'::regclass, 'mat.field_trip'::regclass,
                   'mat.sync_batch'::regclass, 'mat.sync_conflict'::regclass, 'mat.notification'::regclass)
     AND NOT (c.relrowsecurity AND c.relforcerowsecurity);
  PERFORM pg_temp.chk('S2-02', 'RLS forced on stage 2 tenant tables', v_bad IS NULL, v_bad);
END $$;
SELECT pg_temp.chk('S2-03', 'Work order state machine values enforced',
  EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'mat.work_order'::regclass AND contype = 'c'
           AND pg_get_constraintdef(oid) LIKE '%AWAITING_SIGNOFF%'));
SELECT pg_temp.chk('S2-04', 'SoD constraint: performer cannot sign off (wo_sod_performer_not_signer)',
  EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'wo_sod_performer_not_signer'));
SELECT pg_temp.chk('S2-05', 'Signed work orders, readings and parts are immutable (guards present)',
  (SELECT count(*) FROM pg_trigger WHERE tgname IN ('work_order_guard', 'wo_reading_guard', 'wo_part_guard')) = 3);
SELECT pg_temp.chk('S2-06', 'At most one open work order per schedule',
  to_regclass('mat.work_order_open_schedule_uk') IS NOT NULL);
SELECT pg_temp.chk('S2-07', 'IEC 62353 safety templates seeded with measurement limits',
  (SELECT count(*) FROM mat.checklist_template WHERE kind = 'SAFETY') >= 10
  AND EXISTS (SELECT 1 FROM mat.checklist_item i JOIN mat.checklist_template t ON t.id = i.template_id
               WHERE t.kind = 'SAFETY' AND i.item_type = 'READING' AND i.max_value IS NOT NULL));
SELECT pg_temp.chk('S2-08', 'PM checklist templates seeded for at least 50 device types',
  (SELECT count(DISTINCT device_type_code) FROM mat.checklist_template WHERE kind = 'PM' AND device_type_code IS NOT NULL) >= 50);
SELECT pg_temp.chk('S2-09', 'Document types seeded incl. expiring certificates',
  (SELECT count(*) FROM mat.document_type WHERE has_expiry) >= 5);
SELECT pg_temp.chk('S2-10', 'Document versions store SHA-256 and scan status',
  (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'mat' AND table_name = 'document_version'
     AND column_name IN ('sha256', 'scan_status')) = 2);
SELECT pg_temp.chk('S2-11', 'Sync conflicts are recorded, never overwritten (status column with OPEN default)',
  EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'mat' AND table_name = 'sync_conflict'
           AND column_name = 'status' AND column_default LIKE '%OPEN%'));
SELECT pg_temp.chk('S2-12', 'Asset carries a version for optimistic locking / sync',
  EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'mat' AND table_name = 'asset' AND column_name = 'version'));

\ir _footer.inc
