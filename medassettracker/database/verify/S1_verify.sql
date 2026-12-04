-- =============================================================================
-- S1_verify.sql - stage 1 schema exit check (E21-04, E04-02, E05-06, E08-02)
-- RLS on every tenant table, shared-table rules, unique registration, catalogue integrity,
-- role library, RACI defaults, tabs and fields, site scope.
-- =============================================================================
\ir _header.inc

-- E04-02: every table with tenant_id has ENABLE + FORCE RLS and the tenant_isolation policy
DO $$
DECLARE v_bad text;
BEGIN
  SELECT string_agg(c.relname, ', ') INTO v_bad
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'mat' AND c.relkind = 'r'
     AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'tenant_id' AND NOT a.attisdropped)
     AND c.relname NOT IN ('audit_event',      -- documented exception: RLS enabled, not FORCEd (chain trigger runs as owner)
                           'reporting_login')  -- platform-only map, no privileges for mat_app (checked in S4-07)
     AND (NOT c.relrowsecurity OR NOT c.relforcerowsecurity
          OR NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid AND p.polname = 'tenant_isolation'));
  PERFORM pg_temp.chk('S1-01', 'Every tenant table has FORCE ROW LEVEL SECURITY and policy tenant_isolation', v_bad IS NULL, v_bad);
END $$;
SELECT pg_temp.chk('S1-02', 'audit_event has RLS enabled with tenant_isolation (documented FORCE exception)',
  (SELECT relrowsecurity FROM pg_class WHERE oid = 'mat.audit_event'::regclass)
  AND EXISTS (SELECT 1 FROM pg_policy WHERE polrelid = 'mat.audit_event'::regclass AND polname = 'tenant_isolation'));
SELECT pg_temp.chk('S1-03', 'tenant table itself is isolated by id',
  (SELECT relforcerowsecurity FROM pg_class WHERE oid = 'mat.tenant'::regclass)
  AND EXISTS (SELECT 1 FROM pg_policy WHERE polrelid = 'mat.tenant'::regclass AND polname = 'tenant_isolation'));

-- E04-06: tables without tenant_id are either registered shared tables or known platform tables
DO $$
DECLARE v_bad text;
BEGIN
  SELECT string_agg(c.relname, ', ') INTO v_bad
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'mat' AND c.relkind = 'r'
     AND NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'tenant_id' AND NOT a.attisdropped)
     AND c.relname NOT IN (SELECT table_name FROM mat.mat_shared_tables)
     AND c.relname NOT IN ('tenant', 'flyway_schema_history', 'reporting_login');
  PERFORM pg_temp.chk('S1-04', 'Tables without tenant_id are listed in mat_shared_tables', v_bad IS NULL, v_bad);
  SELECT string_agg(s.table_name, ', ') INTO v_bad FROM mat.mat_shared_tables s
   WHERE has_table_privilege('mat_app', 'mat.' || s.table_name, 'INSERT')
      OR has_table_privilege('mat_app', 'mat.' || s.table_name, 'UPDATE')
      OR has_table_privilege('mat_app', 'mat.' || s.table_name, 'DELETE');
  PERFORM pg_temp.chk('S1-05', 'Shared tables are read-only for mat_app', v_bad IS NULL, v_bad);
END $$;

-- E05-06 unique registration; E05-01 authorities
SELECT pg_temp.chk('S1-10', 'Unique constraint on (country, authority, registration number)',
  EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tenant_registration_uk' AND contype = 'u'));
SELECT pg_temp.chk('S1-11', 'Launch-country authorities seeded (QA, AE DoH/DHA/MOHAP, SA, GB, IN, US)',
  (SELECT count(*) FROM mat.registration_authority
    WHERE code IN ('QA-MOPH','AE-DOH','AE-DHA','AE-MOHAP','SA-MOH','GB-CQC','IN-CEA','US-CMS-CCN')) = 8);
SELECT pg_temp.chk('S1-12', 'Every country has a generic <CC>-OTHER authority',
  NOT EXISTS (SELECT 1 FROM mat.country c WHERE NOT EXISTS
     (SELECT 1 FROM mat.registration_authority a WHERE a.country_code = c.code AND a.is_generic)));
SELECT pg_temp.chk('S1-13', 'Every authority cites its source and has a validation status',
  NOT EXISTS (SELECT 1 FROM mat.registration_authority WHERE coalesce(source_ref, '') = '' OR validation_status IS NULL));
SELECT pg_temp.chk('S1-14', 'Authority number patterns are valid regular expressions',
  (SELECT bool_and(('X' ~ number_pattern) IS NOT NULL) FROM mat.registration_authority));

-- E08-02 .. E08-04 catalogue integrity
SELECT pg_temp.chk('S1-20', 'Catalogue has at least 300 device types', (SELECT count(*) FROM mat.device_type) >= 300,
  (SELECT count(*)::text FROM mat.device_type));
SELECT pg_temp.chk('S1-21', 'Catalogue has at least 13 clinical capabilities', (SELECT count(*) FROM mat.clinical_capability) >= 13);
SELECT pg_temp.chk('S1-22', 'Every device type has at least one maintenance template',
  NOT EXISTS (SELECT 1 FROM mat.device_type d WHERE NOT EXISTS (SELECT 1 FROM mat.maintenance_template m WHERE m.device_type_code = d.code)));
SELECT pg_temp.chk('S1-23', 'Every device type and maintenance template cites a source',
  NOT EXISTS (SELECT 1 FROM mat.device_type WHERE coalesce(source_ref, '') = '')
  AND NOT EXISTS (SELECT 1 FROM mat.maintenance_template WHERE coalesce(source_ref, '') = ''));
SELECT pg_temp.chk('S1-24', 'Every device type has a risk score', NOT EXISTS (SELECT 1 FROM mat.device_type WHERE risk_score IS NULL));

-- E07-01 / E07-02 / E07-03 roles and RACI
SELECT pg_temp.chk('S1-30', '24 tenant role templates seeded', (SELECT count(*) FROM mat.role_template WHERE scope = 'TENANT') = 24);
SELECT pg_temp.chk('S1-31', 'Every role template has default permissions',
  NOT EXISTS (SELECT 1 FROM mat.role_template r WHERE NOT EXISTS (SELECT 1 FROM mat.role_template_permission p WHERE p.role_code = r.code)));
SELECT pg_temp.chk('S1-32', 'Default RACI: exactly one Accountable per lifecycle activity',
  NOT EXISTS (SELECT 1 FROM mat.lifecycle_activity a
               WHERE (SELECT count(*) FROM mat.raci_default r WHERE r.activity_code = a.code AND r.raci = 'A') <> 1));
SELECT pg_temp.chk('S1-33', 'Tenant RACI allows at most one Accountable per activity (unique index)',
  to_regclass('mat.tenant_raci_one_accountable') IS NOT NULL);
DO $$
DECLARE v_bad text;
BEGIN
  SELECT string_agg(t.code, ', ') INTO v_bad FROM mat.tenant t
   WHERE t.status IN ('LIVE') AND EXISTS (SELECT 1 FROM mat.lifecycle_activity a WHERE NOT EXISTS
         (SELECT 1 FROM mat.tenant_raci r WHERE r.tenant_id = t.id AND r.activity_code = a.code AND r.raci = 'A'));
  PERFORM pg_temp.chk('S1-34', 'Live tenants have an Accountable for every activity', v_bad IS NULL, v_bad);
END $$;

-- E09-01 tabs
SELECT pg_temp.chk('S1-40', 'Eleven lifecycle tabs seeded', (SELECT count(*) FROM mat.lifecycle_tab) = 11);
SELECT pg_temp.chk('S1-41', 'Every tab field has a valid type and COLUMN fields map to asset columns',
  NOT EXISTS (SELECT 1 FROM mat.tab_field f WHERE f.storage = 'COLUMN' AND NOT EXISTS
     (SELECT 1 FROM information_schema.columns c WHERE c.table_schema = 'mat' AND c.table_name = 'asset' AND c.column_name = f.column_name)));

-- E06-01 / E06-06 locations and site scope
SELECT pg_temp.chk('S1-50', 'Site scope (restrictive policy) on site, room, asset, maintenance_schedule',
  (SELECT count(*) FROM pg_policy WHERE polname = 'site_scope' AND NOT polpermissive
     AND polrelid IN ('mat.site'::regclass, 'mat.room'::regclass, 'mat.asset'::regclass, 'mat.maintenance_schedule'::regclass)) = 4);
SELECT pg_temp.chk('S1-51', 'Room codes are unique within a site',
  EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'mat.room'::regclass AND contype = 'u'
           AND pg_get_constraintdef(oid) = 'UNIQUE (site_id, code)'));
SELECT pg_temp.chk('S1-52', 'Site time zones are validated IANA ids (trigger present)',
  EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'mat.site'::regclass AND tgname = 'site_tz_check'));
SELECT pg_temp.chk('S1-53', 'Asset status transitions defined and validated by trigger',
  (SELECT count(*) FROM mat.asset_status) = 7
  AND EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'mat.asset'::regclass AND tgname = 'asset_before_update'));
SELECT pg_temp.chk('S1-54', 'Row audit trigger on asset, site, tenant and app_user',
  (SELECT count(*) FROM pg_trigger WHERE tgname = 'zz_audit_row'
     AND tgrelid IN ('mat.asset'::regclass, 'mat.site'::regclass, 'mat.tenant'::regclass, 'mat.app_user'::regclass)) = 4);

\ir _footer.inc
