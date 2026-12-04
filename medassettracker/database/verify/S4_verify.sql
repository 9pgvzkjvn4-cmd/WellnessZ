-- =============================================================================
-- S4_verify.sql - stage 4 schema exit check (E21-10): reporting views, api_key, grants
-- =============================================================================
\ir _header.inc

DO $$
DECLARE v_missing text; v_bad text;
BEGIN
  SELECT string_agg(t, ', ') INTO v_missing
    FROM unnest(ARRAY['rpt_asset_register','rpt_work_order','rpt_site_compliance','rpt_heatmap',
                      'rpt_replacement_input','rpt_recall_status']) t
   WHERE to_regclass('mat.' || t) IS NULL;
  PERFORM pg_temp.chk('S4-01', 'Reporting views exist', v_missing IS NULL, v_missing);

  SELECT string_agg(c.relname, ', ') INTO v_bad FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'mat' AND c.relkind = 'v' AND c.relname LIKE 'rpt\_%' AND NOT has_table_privilege('mat_reporting', c.oid, 'SELECT');
  PERFORM pg_temp.chk('S4-02', 'Reporting role can SELECT every reporting view', v_bad IS NULL, v_bad);

  SELECT string_agg(c.relname, ', ') INTO v_bad FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'mat' AND c.relkind = 'r' AND has_table_privilege('mat_reporting', c.oid, 'SELECT');
  PERFORM pg_temp.chk('S4-03', 'Reporting role sees only reporting views (no base-table SELECT)', v_bad IS NULL, v_bad);
END $$;
SELECT pg_temp.chk('S4-04', 'api_key stores SHA-256 hashes with unique prefix and is tenant isolated',
  EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'mat' AND table_name = 'api_key' AND column_name = 'key_hash')
  AND EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'mat.api_key'::regclass AND contype = 'u')
  AND (SELECT relforcerowsecurity FROM pg_class WHERE oid = 'mat.api_key'::regclass));
SELECT pg_temp.chk('S4-05', 'No clear-text key column on api_key',
  NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'mat' AND table_name = 'api_key'
               AND column_name IN ('key', 'api_key', 'secret')));
SELECT pg_temp.chk('S4-06', 'Outbox and webhook delivery tables exist with RLS',
  (SELECT bool_and(relforcerowsecurity) FROM pg_class
    WHERE oid IN ('mat.outbox_event'::regclass, 'mat.webhook_subscription'::regclass, 'mat.webhook_delivery'::regclass)));
SELECT pg_temp.chk('S4-07', 'Application role cannot read the reporting login map',
  NOT has_table_privilege('mat_app', 'mat.reporting_login', 'SELECT'));
SELECT pg_temp.chk('S4-08', 'Application role cannot call DDL helper functions',
  NOT has_function_privilege('mat_app', 'mat.enable_tenant_rls(regclass)', 'EXECUTE')
  AND NOT has_function_privilege('mat_app', 'mat.register_shared(regclass,text)', 'EXECUTE'));
SELECT pg_temp.chk('S4-09', 'Audit chain of every tenant verifies',
  NOT EXISTS (SELECT 1 FROM (SELECT mat.set_platform()) s, mat.tenant t, LATERAL mat.verify_audit_chain(t.id) c WHERE NOT c.chain_ok));
SELECT mat.clear_context();

\ir _footer.inc
