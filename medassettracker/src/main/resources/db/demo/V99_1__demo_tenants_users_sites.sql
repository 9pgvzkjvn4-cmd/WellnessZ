-- =============================================================================
-- V99_1  DEV / SANDBOX ONLY - synthetic demo tenants, users per role, sites, rooms
-- (E03-08, E21-01, E25-02). Loaded only when Flyway locations include classpath:db/demo
-- (profiles local, dev, sandbox). Contains NO real patient, staff or facility data.
--   GEMS  multi-country 100-site remote network (QA / AE / SA), LIVE
--   SAMC  6-site specialist centre (AE), LIVE
--   SOLO  single clinic (GB), DRAFT - for running the configuration wizard from scratch
-- Every demo user has password "dev" and is flagged is_demo (pre-prod refuses to start
-- while any demo user exists).
-- =============================================================================
SELECT set_config('mat.platform', 'on', true);

-- Helper: adopt the global libraries for a tenant (roles, RACI, SoD, tabs) - temp function
CREATE FUNCTION pg_temp.demo_adopt(p_tenant bigint) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO mat.tenant_role(tenant_id, role_code, version, local_names, permissions)
  SELECT p_tenant, r.code, 1, jsonb_build_object('en', r.name),
         ARRAY(SELECT permission_code FROM mat.role_template_permission p WHERE p.role_code = r.code ORDER BY 1)
    FROM mat.role_template r WHERE r.scope = 'TENANT';
  INSERT INTO mat.tenant_raci(tenant_id, role_code, activity_code, raci)
  SELECT p_tenant, role_code, activity_code, raci FROM mat.raci_default;
  INSERT INTO mat.tenant_sod_rule(tenant_id, rule_code, enabled)
  SELECT p_tenant, code, enabled_default FROM mat.sod_rule;
  INSERT INTO mat.tenant_tab(tenant_id, tab_code, enabled) SELECT p_tenant, code, true FROM mat.lifecycle_tab;
  INSERT INTO mat.wizard_step_state(tenant_id, step_no, status) SELECT p_tenant, s, 'COMPLETE' FROM generate_series(1, 6) s;
END $$;

-- Helper: one demo user
CREATE FUNCTION pg_temp.demo_user(p_tenant bigint, p_username text, p_display text, p_roles text[],
                                  p_hash text, p_all_sites boolean, p_locale text DEFAULT 'en') RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE v_id bigint; r text;
BEGIN
  INSERT INTO mat.app_user(tenant_id, username, display_name, email, password_hash, must_change_password,
                           is_demo, all_sites, locale, password_changed_at)
  VALUES (p_tenant, p_username, p_display, p_username || '@demo.invalid', p_hash, false, true, p_all_sites, p_locale, now())
  RETURNING id INTO v_id;
  FOREACH r IN ARRAY p_roles LOOP
    INSERT INTO mat.user_role(user_id, tenant_id, role_code) VALUES (v_id, p_tenant, r);
  END LOOP;
  RETURN v_id;
END $$;

DO $demo$
DECLARE
  v_hash   text := crypt('dev', gen_salt('bf', 12));
  t_gems   bigint;
  t_samc   bigint;
  t_solo   bigint;
  v_region bigint;
  v_site   bigint;
  v_bld    bigint;
  v_floor  bigint;
  v_cc     text;
  v_tz     text;
  v_cur    text;
  v_city   text;
  v_type   text;
  v_rooms  int;
  i        int;
  j        int;
  r        record;
  qa_cities text[] := ARRAY['Doha','Al Wakrah','Al Khor','Dukhan','Mesaieed','Al Shamal','Umm Salal','Al Rayyan'];
  ae_cities text[] := ARRAY['Abu Dhabi','Al Ain','Ruwais','Madinat Zayed','Liwa','Dubai','Fujairah','Ras Al Khaimah'];
  sa_cities text[] := ARRAY['Riyadh','Dammam','Jubail','Al Ahsa','Tabuk','Hail','Najran','Jizan'];
BEGIN
  PERFORM setseed(0.20261204);

  -- ---------------- platform users ----------------
  PERFORM pg_temp.demo_user(NULL, 'platform', 'Platform operator (demo)',
                            ARRAY['PLATFORM_OPERATOR','PLATFORM_VERIFIER','PLATFORM_CURATOR'], v_hash, true);
  PERFORM pg_temp.demo_user(NULL, 'verifier', 'Platform verifier (demo)', ARRAY['PLATFORM_VERIFIER'], v_hash, true);
  PERFORM pg_temp.demo_user(NULL, 'curator', 'Platform curator (demo)', ARRAY['PLATFORM_CURATOR'], v_hash, true);

  -- ---------------- tenants ----------------
  INSERT INTO mat.tenant(code, name, country_code, authority_code, registration_no, status, verification_status,
                         verified_at, go_live_at, config_version, default_locale, enabled_locales, is_demo)
  VALUES ('GEMS', 'Gulf Emergency & Mobile Services (demo)', 'QA', 'QA-MOPH', 'HFL-DEMO-0001', 'LIVE', 'VERIFIED',
          now() - interval '400 days', now() - interval '380 days', 1, 'en', '{en,ar}', true) RETURNING id INTO t_gems;
  INSERT INTO mat.tenant(code, name, country_code, authority_code, registration_no, status, verification_status,
                         verified_at, go_live_at, config_version, default_locale, enabled_locales, is_demo)
  VALUES ('SAMC', 'Sample Advanced Medical Centre (demo)', 'AE', 'AE-DOH', 'MF9001', 'LIVE', 'VERIFIED',
          now() - interval '420 days', now() - interval '390 days', 1, 'en', '{en,ar}', true) RETURNING id INTO t_samc;
  INSERT INTO mat.tenant(code, name, country_code, authority_code, registration_no, status, verification_status,
                         default_locale, enabled_locales, is_demo)
  VALUES ('SOLO', 'Solo Street Clinic (demo)', 'GB', 'GB-CQC', '1-999000111', 'DRAFT', 'UNVERIFIED', 'en', '{en}', true)
  RETURNING id INTO t_solo;

  INSERT INTO mat.facility_profile(tenant_id, legal_names, facility_type, licence_expiry, accreditations, contact_email, address)
  VALUES
   (t_gems, '{"en": "Gulf Emergency & Mobile Services (demo)", "ar": "خدمات الطوارئ والخدمات المتنقلة الخليجية (تجريبي)"}',
    'HEALTHCARE_NETWORK', current_date + 45, '[{"body": "JCI (demo)", "expiry": "2027-11-30"}]', 'biomed@gems.demo.invalid', 'Doha, Qatar'),
   (t_samc, '{"en": "Sample Advanced Medical Centre (demo)", "ar": "المركز الطبي المتقدم النموذجي (تجريبي)"}',
    'HOSPITAL', current_date + 300, '[{"body": "DoH Jawda (demo)", "expiry": "2028-03-31"}]', 'biomed@samc.demo.invalid', 'Abu Dhabi, UAE'),
   (t_solo, '{"en": "Solo Street Clinic (demo)"}', 'CLINIC', NULL, '[]', NULL, NULL);
  INSERT INTO mat.reminder(tenant_id, kind, ref_entity, ref_id, title, due_date)
  VALUES (t_gems, 'LICENCE_EXPIRY', 'TENANT', t_gems, 'MOPH facility licence HFL-DEMO-0001', current_date + 45),
         (t_samc, 'LICENCE_EXPIRY', 'TENANT', t_samc, 'DoH facility licence MF9001', current_date + 300);

  PERFORM pg_temp.demo_adopt(t_gems);
  PERFORM pg_temp.demo_adopt(t_samc);
  INSERT INTO mat.wizard_step_state(tenant_id, step_no, status) SELECT t_solo, s, 'NOT_STARTED' FROM generate_series(1, 6) s;

  INSERT INTO mat.tenant_setting(tenant_id, key, value) VALUES
    (t_gems, 'idle_threshold_days', '90'), (t_gems, 'disposal_retention_years', '10'), (t_gems, 'golive_requires_verification', 'true'),
    (t_samc, 'idle_threshold_days', '60'), (t_samc, 'disposal_retention_years', '15'), (t_samc, 'golive_requires_verification', 'true'),
    (t_solo, 'golive_requires_verification', 'false');

  -- ---------------- GEMS: 100 sites across QA / AE / SA ----------------
  FOR i IN 1..100 LOOP
    IF i <= 40 THEN v_cc := 'QA'; v_tz := 'Asia/Qatar';  v_cur := 'QAR'; v_city := qa_cities[1 + (i % 8)];
    ELSIF i <= 70 THEN v_cc := 'AE'; v_tz := 'Asia/Dubai'; v_cur := 'AED'; v_city := ae_cities[1 + (i % 8)];
    ELSE v_cc := 'SA'; v_tz := 'Asia/Riyadh'; v_cur := 'SAR'; v_city := sa_cities[1 + (i % 8)];
    END IF;
    SELECT id INTO v_region FROM mat.region WHERE tenant_id = t_gems AND code = 'GEMS-' || v_cc;
    IF v_region IS NULL THEN
      INSERT INTO mat.region(tenant_id, country_code, code, name)
      VALUES (t_gems, v_cc, 'GEMS-' || v_cc, (SELECT name FROM mat.country WHERE code = v_cc) || ' region')
      RETURNING id INTO v_region;
    END IF;
    v_type := CASE WHEN i IN (1, 41, 71) THEN 'HOSPITAL'
                   WHEN i IN (2, 3, 42, 72) THEN 'CLINIC'
                   WHEN i % 10 = 5 THEN 'MOBILE'
                   WHEN i % 17 = 0 THEN 'OFFSHORE'
                   ELSE 'REMOTE' END;
    INSERT INTO mat.site(tenant_id, region_id, code, name, site_type, country_code, time_zone, currency_code, languages,
                         local_regulator, working_week, latitude, longitude)
    VALUES (t_gems, v_region, 'G' || lpad(i::text, 3, '0'),
            v_city || ' ' || CASE v_type WHEN 'HOSPITAL' THEN 'General Hospital' WHEN 'CLINIC' THEN 'Polyclinic'
                                         WHEN 'MOBILE' THEN 'Mobile Unit' WHEN 'OFFSHORE' THEN 'Offshore Platform Clinic'
                                         ELSE 'Remote Medical Post' END || ' ' || lpad(i::text, 3, '0'),
            v_type, v_cc, v_tz, v_cur, '{en,ar}',
            CASE v_cc WHEN 'QA' THEN 'QA-MOPH' WHEN 'AE' THEN 'AE-DOH' ELSE 'SA-MOH' END,
            CASE v_cc WHEN 'AE' THEN 'MON-FRI' ELSE 'SUN-THU' END,
            CASE v_cc WHEN 'QA' THEN 25.2 WHEN 'AE' THEN 24.4 ELSE 24.7 END + (random() - 0.5) * 2,
            CASE v_cc WHEN 'QA' THEN 51.4 WHEN 'AE' THEN 54.4 ELSE 46.7 END + (random() - 0.5) * 3)
    RETURNING id INTO v_site;

    v_rooms := CASE v_type WHEN 'HOSPITAL' THEN 0 WHEN 'CLINIC' THEN 8 WHEN 'OFFSHORE' THEN 2 WHEN 'MOBILE' THEN 1 ELSE 3 END;
    IF v_type = 'HOSPITAL' THEN
      FOR j IN 1..2 LOOP
        INSERT INTO mat.building(tenant_id, site_id, code, name) VALUES (t_gems, v_site, 'B' || j, 'Block ' || chr(64 + j))
        RETURNING id INTO v_bld;
        FOR r IN SELECT g AS lvl FROM generate_series(0, 2) g LOOP
          INSERT INTO mat.floor(tenant_id, site_id, building_id, code, name, level_no)
          VALUES (t_gems, v_site, v_bld, 'F' || r.lvl, 'Floor ' || r.lvl, r.lvl) RETURNING id INTO v_floor;
          INSERT INTO mat.room(tenant_id, site_id, floor_id, code, name, room_type)
          SELECT t_gems, v_site, v_floor, 'B' || j || '-' || r.lvl || lpad(k::text, 2, '0'),
                 (ARRAY['ICU bay','Theatre','Emergency bay','Ward','Imaging room','Laboratory','Store'])[1 + (k % 7)] || ' ' || k,
                 (ARRAY['ICU','THEATRE','ED','WARD','IMAGING','LAB','STORE'])[1 + (k % 7)]
            FROM generate_series(1, 5) k;
        END LOOP;
      END LOOP;
    ELSE
      INSERT INTO mat.room(tenant_id, site_id, code, name, room_type)
      SELECT t_gems, v_site, 'R' || lpad(k::text, 2, '0'),
             CASE v_type WHEN 'MOBILE' THEN 'Vehicle treatment bay' ELSE (ARRAY['Treatment room','Consulting room','Store','Dental room','Lab corner'])[1 + (k % 5)] || ' ' || k END,
             CASE v_type WHEN 'MOBILE' THEN 'VEHICLE' ELSE 'CLINIC' END
        FROM generate_series(1, v_rooms) k;
    END IF;
  END LOOP;

  -- ---------------- SAMC: 6 sites in Abu Dhabi ----------------
  INSERT INTO mat.region(tenant_id, country_code, code, name) VALUES (t_samc, 'AE', 'SAMC-AD', 'Abu Dhabi') RETURNING id INTO v_region;
  FOR i IN 1..6 LOOP
    v_type := CASE WHEN i = 1 THEN 'HOSPITAL' WHEN i = 6 THEN 'LABORATORY' ELSE 'CLINIC' END;
    INSERT INTO mat.site(tenant_id, region_id, code, name, site_type, country_code, time_zone, currency_code, languages,
                         local_regulator, working_week, latitude, longitude)
    VALUES (t_samc, v_region, 'S' || i,
            CASE i WHEN 1 THEN 'SAMC Main Hospital' WHEN 2 THEN 'SAMC Khalifa City Clinic' WHEN 3 THEN 'SAMC Al Reem Clinic'
                   WHEN 4 THEN 'SAMC Mussafah Clinic' WHEN 5 THEN 'SAMC Al Ain Clinic' ELSE 'SAMC Reference Laboratory' END,
            v_type, 'AE', 'Asia/Dubai', 'AED', '{en,ar}', 'AE-DOH', 'MON-FRI', 24.45 + random() * 0.2, 54.35 + random() * 0.3)
    RETURNING id INTO v_site;
    INSERT INTO mat.building(tenant_id, site_id, code, name) VALUES (t_samc, v_site, 'MAIN', 'Main building') RETURNING id INTO v_bld;
    FOR r IN SELECT g AS lvl FROM generate_series(0, CASE WHEN i = 1 THEN 4 ELSE 1 END) g LOOP
      INSERT INTO mat.floor(tenant_id, site_id, building_id, code, name, level_no)
      VALUES (t_samc, v_site, v_bld, 'L' || r.lvl, 'Level ' || r.lvl, r.lvl) RETURNING id INTO v_floor;
      INSERT INTO mat.room(tenant_id, site_id, floor_id, code, name, room_type)
      SELECT t_samc, v_site, v_floor, 'L' || r.lvl || '-' || lpad(k::text, 2, '0'),
             (ARRAY['ICU bay','Theatre','Emergency bay','Ward','Imaging room','Laboratory','Dialysis bay','Eye clinic','Physio gym','Store'])[1 + (k % 10)] || ' ' || k,
             (ARRAY['ICU','THEATRE','ED','WARD','IMAGING','LAB','DIALYSIS','EYE','REHAB','STORE'])[1 + (k % 10)]
        FROM generate_series(1, CASE WHEN i = 1 THEN 10 ELSE 6 END) k;
    END LOOP;
  END LOOP;

  -- ---------------- one user per role code (password "dev") ----------------
  FOR r IN SELECT code, name, network_role FROM mat.role_template WHERE scope = 'TENANT' ORDER BY sort_order LOOP
    PERFORM pg_temp.demo_user(t_gems, lower(r.code), r.name || ' (GEMS demo)', ARRAY[r.code], v_hash, r.network_role,
                              CASE WHEN r.code = 'CLINICAL_USER' THEN 'ar' ELSE 'en' END);
    PERFORM pg_temp.demo_user(t_samc, lower(r.code), r.name || ' (SAMC demo)', ARRAY[r.code], v_hash, r.network_role);
  END LOOP;
  PERFORM pg_temp.demo_user(t_solo, 'facility_admin', 'Facility administrator (SOLO demo)', ARRAY['FACILITY_ADMIN'], v_hash, true);
  -- extra technicians to make the worklists realistic
  FOR i IN 1..4 LOOP
    PERFORM pg_temp.demo_user(t_gems, 'tech' || i, 'Biomedical technician ' || i || ' (GEMS demo)', ARRAY['BIOMED_TECHNICIAN'], v_hash, true);
  END LOOP;
  FOR i IN 1..2 LOOP
    PERFORM pg_temp.demo_user(t_samc, 'tech' || i, 'Biomedical technician ' || i || ' (SAMC demo)', ARRAY['BIOMED_TECHNICIAN'], v_hash, true);
  END LOOP;

  -- site assignments for site-scoped roles: first sites of each tenant
  INSERT INTO mat.user_site(user_id, site_id, tenant_id)
  SELECT u.id, s.id, u.tenant_id
    FROM mat.app_user u JOIN mat.site s ON s.tenant_id = u.tenant_id
   WHERE NOT u.all_sites AND u.tenant_id IN (t_gems, t_samc)
     AND s.code IN ('G001', 'G002', 'G003', 'S1', 'S2');

  -- reporting login for BI tools maps to GEMS (E18-03)
  INSERT INTO mat.reporting_login(role_name, tenant_id) VALUES ('mat_reporting', t_gems)
  ON CONFLICT (role_name) DO UPDATE SET tenant_id = EXCLUDED.tenant_id;
END $demo$;
