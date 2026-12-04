-- =============================================================================
-- V99_2  DEV / SANDBOX ONLY - catalogue selection, assets, schedules and one year of
-- synthetic lifecycle history (PM, calibration, safety, repairs, recalls, procurement,
-- disposal, documents, vendors, trips) for GEMS and SAMC (E25-03).
-- Manufacturer names are fictitious.
-- =============================================================================
SELECT set_config('mat.platform', 'on', true);

CREATE FUNCTION pg_temp.uid(p_tenant bigint, p_username text) RETURNS bigint LANGUAGE sql AS
$$ SELECT id FROM mat.app_user WHERE tenant_id = p_tenant AND username = p_username $$;

CREATE FUNCTION pg_temp.add_months(p_date date, p_value int, p_unit text) RETURNS date LANGUAGE sql IMMUTABLE AS $$
  SELECT (p_date + CASE p_unit WHEN 'DAY' THEN make_interval(days => p_value) WHEN 'WEEK' THEN make_interval(weeks => p_value)
                               WHEN 'MONTH' THEN make_interval(months => p_value) ELSE make_interval(years => p_value) END)::date
$$;

DO $demo$
DECLARE
  t        record;
  s        record;
  a        record;
  m        record;
  v_caps   text[];
  v_n      int;
  v_dt     text;
  v_mfr    text;
  v_asset  bigint;
  v_status text;
  v_age    int;
  v_wo     int;
  v_d      date;
  v_last   date;
  v_next   date;
  v_sched  bigint;
  v_done   timestamptz;
  v_perf   bigint;
  v_sign   bigint;
  v_techs  bigint[];
  v_vendor bigint;
  v_fault  bigint;
  v_req    bigint;
  v_recall bigint;
  v_model  text;
  v_cnt    int;
  v_doc    bigint;
  v_cur    text;
  v_tag    int;
  i        int;
  mfrs     text[] := ARRAY['Alderon Medical', 'Brightwave Devices', 'Corvan Biomedical', 'Delmar Instruments',
                           'Everline Health', 'Fairmont Clinical Systems', 'Glenridge Medtech', 'Halvorsen Diagnostics'];
BEGIN
  PERFORM setseed(0.4242);

  FOR t IN SELECT id, code FROM mat.tenant WHERE code IN ('GEMS', 'SAMC') ORDER BY code LOOP
    v_wo := 0; v_tag := 0;
    v_techs := ARRAY(SELECT id FROM mat.app_user WHERE tenant_id = t.id
                      AND (username LIKE 'tech%' OR username IN ('biomed_technician', 'biomed_engineer')) ORDER BY id);

    -- catalogue selection (wizard step 4)
    v_caps := CASE t.code WHEN 'GEMS'
                THEN ARRAY['CRITICAL_CARE','THEATRES','EMERGENCY','IMAGING','MATERNITY','CARDIOLOGY','GENERAL_WARD','LABORATORY',
                           'STERILE_SERVICES','PRIMARY_CARE','DENTAL','OCCUPATIONAL_HEALTH','EMS']
                ELSE ARRAY['CRITICAL_CARE','THEATRES','EMERGENCY','IMAGING','CARDIOLOGY','GENERAL_WARD','LABORATORY','DIALYSIS',
                           'OPHTHALMOLOGY','REHABILITATION','PRIMARY_CARE','STERILE_SERVICES'] END;
    INSERT INTO mat.tenant_capability(tenant_id, capability_code) SELECT t.id, unnest(v_caps);
    INSERT INTO mat.tenant_device_type(tenant_id, device_type_code)
    SELECT t.id, code FROM mat.device_type WHERE capability_code = ANY (v_caps);
    -- one documented OEM override (E08-06)
    INSERT INTO mat.tenant_maintenance_override(tenant_id, device_type_code, kind, interval_value, interval_unit, source_ref, version)
    SELECT t.id, code, 'PM', 4, 'MONTH', 'OEM service manual rev. C, section 7.2 page 112 (demo)', 1
      FROM mat.device_type WHERE name = 'Ventilator, intensive care';

    -- field rules and a custom field (wizard step 5)
    INSERT INTO mat.field_rule(tenant_id, field_code, device_type_code, rule) VALUES
      (t.id, 'udi_di', NULL, CASE t.code WHEN 'GEMS' THEN 'MANDATORY' ELSE 'OPTIONAL' END),
      (t.id, 'funding_source', NULL, CASE t.code WHEN 'SAMC' THEN 'HIDDEN' ELSE 'OPTIONAL' END),
      (t.id, 'software_version', (SELECT code FROM mat.device_type WHERE name = 'Ventilator, intensive care'), 'MANDATORY');
    IF t.code = 'GEMS' THEN
      INSERT INTO mat.custom_field_def(tenant_id, tab_code, code, label, field_type, rule)
      VALUES (t.id, 'LOCATION', 'cf_vehicle_reg', 'Vehicle registration (mobile units)', 'TEXT', 'OPTIONAL'),
             (t.id, 'RISK_INCIDENTS', 'cf_heat_exposure', 'Heat exposure class', 'LIST', 'OPTIONAL');
      UPDATE mat.custom_field_def SET list_values = '{LOW,MEDIUM,HIGH}' WHERE tenant_id = t.id AND code = 'cf_heat_exposure';
    END IF;

    -- approval thresholds per currency (E16-03)
    FOR v_cur IN SELECT DISTINCT currency_code FROM mat.site WHERE tenant_id = t.id LOOP
      INSERT INTO mat.approval_threshold(tenant_id, currency_code, level_no, min_amount, approver_role) VALUES
        (t.id, v_cur, 1, 0, 'FINANCE_APPROVER'),
        (t.id, v_cur, 2, 50000, 'MEDICAL_DIRECTOR'),
        (t.id, v_cur, 3, 250000, 'EQUIPMENT_COMMITTEE');
    END LOOP;

    -- vendors, contracts, test equipment
    INSERT INTO mat.service_vendor(tenant_id, name, contact_email) VALUES
      (t.id, 'Alderon Medical Service (demo)', 'service@alderon.demo.invalid'),
      (t.id, 'Corvan Field Engineering (demo)', 'field@corvan.demo.invalid'),
      (t.id, 'Regional Biomed Partners (demo)', 'ops@rbp.demo.invalid');
    SELECT id INTO v_vendor FROM mat.service_vendor WHERE tenant_id = t.id ORDER BY id LIMIT 1;
    INSERT INTO mat.vendor_user(vendor_id, user_id, tenant_id) VALUES (v_vendor, pg_temp.uid(t.id, 'service_vendor'), t.id);
    INSERT INTO mat.service_contract(tenant_id, vendor_id, reference, scope, start_date, end_date, sla_response_hours, sla_fix_hours, annual_value, currency_code)
    SELECT t.id, v.id, t.code || '-SC-' || row_number() OVER (ORDER BY v.id), 'Comprehensive service incl. parts (demo)',
           current_date - 300, current_date + (CASE WHEN v.id = v_vendor THEN 50 ELSE 400 END), 8, 48, 120000,
           CASE t.code WHEN 'GEMS' THEN 'QAR' ELSE 'AED' END
      FROM mat.service_vendor v WHERE v.tenant_id = t.id;
    INSERT INTO mat.test_equipment(tenant_id, name, manufacturer, model, serial_no, calibration_due, certificate_ref) VALUES
      (t.id, 'Electrical safety analyser', 'Delmar Instruments', 'ESA-62353', t.code || '-TE-001', current_date + 120, 'CAL-2026-0911'),
      (t.id, 'Patient simulator, multiparameter', 'Delmar Instruments', 'PS-420', t.code || '-TE-002', current_date + 200, 'CAL-2026-1002'),
      (t.id, 'Defibrillator / pacer analyser', 'Halvorsen Diagnostics', 'DPA-7', t.code || '-TE-003', current_date + 30, 'CAL-2026-0105'),
      (t.id, 'Infusion device analyser', 'Halvorsen Diagnostics', 'IDA-4', t.code || '-TE-004', current_date - 10, 'CAL-2025-1120'),
      (t.id, 'Gas flow analyser', 'Delmar Instruments', 'GFA-2', t.code || '-TE-005', current_date + 260, 'CAL-2026-0300');

    -- ---------------- assets per site ----------------
    FOR s IN SELECT id, site_type, currency_code, code FROM mat.site WHERE tenant_id = t.id ORDER BY id LOOP
      v_n := CASE s.site_type WHEN 'HOSPITAL' THEN CASE t.code WHEN 'SAMC' THEN 260 ELSE 150 END
                              WHEN 'CLINIC' THEN CASE t.code WHEN 'SAMC' THEN 45 ELSE 30 END
                              WHEN 'LABORATORY' THEN 60 WHEN 'OFFSHORE' THEN 8 WHEN 'MOBILE' THEN 6 ELSE 10 END;
      FOR i IN 1..v_n LOOP
        SELECT d.code INTO v_dt FROM mat.device_type d
         WHERE d.capability_code = ANY (
               CASE s.site_type
                 WHEN 'HOSPITAL' THEN ARRAY['CRITICAL_CARE','THEATRES','EMERGENCY','IMAGING','MATERNITY','CARDIOLOGY',
                                            'GENERAL_WARD','LABORATORY','STERILE_SERVICES','DIALYSIS','OPHTHALMOLOGY','REHABILITATION']
                 WHEN 'CLINIC' THEN ARRAY['PRIMARY_CARE','LABORATORY','DENTAL','OPHTHALMOLOGY','OCCUPATIONAL_HEALTH','EMERGENCY','REHABILITATION']
                 WHEN 'LABORATORY' THEN ARRAY['LABORATORY']
                 WHEN 'MOBILE' THEN ARRAY['EMS']
                 WHEN 'OFFSHORE' THEN ARRAY['EMERGENCY','PRIMARY_CARE','OCCUPATIONAL_HEALTH']
                 ELSE ARRAY['PRIMARY_CARE','EMERGENCY','OCCUPATIONAL_HEALTH','EMS'] END)
           AND d.capability_code = ANY (v_caps)
         ORDER BY random() LIMIT 1;
        CONTINUE WHEN v_dt IS NULL;
        v_mfr := mfrs[1 + floor(random() * 8)::int];
        v_age := floor(random() * 365 * 11)::int;
        v_status := CASE WHEN random() < 0.03 THEN 'UNDER_REPAIR' WHEN random() < 0.03 THEN 'IN_STOCK'
                         WHEN random() < 0.02 THEN 'OUT_OF_SERVICE' WHEN random() < 0.01 THEN 'QUARANTINED' ELSE 'IN_SERVICE' END;
        v_tag := v_tag + 1;
        INSERT INTO mat.asset(tenant_id, asset_tag, device_type_code, site_id, room_id, status, manufacturer, model, serial_no,
                              udi_di, udi_lot, udi_serial, owner_department, purchase_date, purchase_cost, currency_code, supplier,
                              po_number, warranty_expiry, acceptance_date, commission_date, attributes)
        SELECT t.id, t.code || '-' || lpad(v_tag::text, 6, '0'), v_dt, s.id,
               (SELECT id FROM mat.room WHERE site_id = s.id ORDER BY random() LIMIT 1), v_status, v_mfr,
               upper(substr(v_mfr, 1, 3)) || '-' || right(v_dt, 4) || (ARRAY['A','B','X'])[1 + floor(random() * 3)::int],
               upper(substr(v_mfr, 1, 2)) || to_char(current_date - v_age, 'YY') || lpad(floor(random() * 999999)::text, 6, '0'),
               '0' || lpad((abs(hashtext(v_mfr || v_dt)) % 10000000000000)::text, 13, '0'),
               'L' || to_char(current_date - v_age, 'YYMM') || lpad(floor(random() * 99)::text, 2, '0'),
               NULL,
               (ARRAY['Biomedical engineering','Emergency','Critical care','Theatres','Outpatients','Laboratory','Imaging'])[1 + floor(random() * 7)::int],
               current_date - v_age - 20,
               round((300 + power(d.score_function, 3) * (20 + random() * 80))::numeric, -1),
               s.currency_code, v_mfr || ' Distribution (demo)', 'PO-' || to_char(current_date - v_age, 'YY') || '-' || lpad(v_tag::text, 5, '0'),
               current_date - v_age + 730, current_date - v_age - 5, current_date - v_age,
               jsonb_build_object('funding_source', (ARRAY['CAPITAL','OPERATING','DONATION'])[1 + floor(random() * 3)::int],
                                  'service_provider', (ARRAY['IN_HOUSE','VENDOR','MIXED'])[1 + floor(random() * 3)::int],
                                  'software_version', CASE WHEN d.electrical_class <> 'NA' THEN 'v' || (1 + floor(random() * 5)::int) || '.' || floor(random() * 10)::int END)
          FROM mat.device_type d WHERE d.code = v_dt
        RETURNING id INTO v_asset;
      END LOOP;
    END LOOP;

    -- ---------------- schedules + one year of planned work history ----------------
    FOR a IN SELECT x.id, x.site_id, x.device_type_code, x.status, x.commission_date FROM mat.asset x WHERE x.tenant_id = t.id ORDER BY x.id LOOP
      FOR m IN SELECT mt.kind, coalesce(o.interval_value, mt.interval_value) AS iv, coalesce(o.interval_unit, mt.interval_unit) AS iu,
                      CASE WHEN o.id IS NULL THEN 'CATALOGUE' ELSE 'OVERRIDE' END AS src, coalesce(o.source_ref, mt.source_ref) AS sref
                 FROM mat.maintenance_template mt
                 LEFT JOIN mat.tenant_maintenance_override o
                        ON o.tenant_id = t.id AND o.device_type_code = mt.device_type_code AND o.kind = mt.kind AND o.is_current
                WHERE mt.device_type_code = a.device_type_code LOOP
        -- last done somewhere in the last interval; ~8% of schedules are overdue
        v_next := pg_temp.add_months(current_date, m.iv, m.iu);
        v_last := current_date - floor(random() * (v_next - current_date) * CASE WHEN random() < 0.08 THEN 1.3 ELSE 0.97 END)::int;
        IF v_last < a.commission_date THEN v_last := a.commission_date; END IF;
        v_next := pg_temp.add_months(v_last, m.iv, m.iu);
        INSERT INTO mat.maintenance_schedule(tenant_id, asset_id, site_id, kind, interval_value, interval_unit, source, source_ref,
                                             last_done_date, next_due_date)
        VALUES (t.id, a.id, a.site_id, m.kind, m.iv, m.iu, m.src, m.sref, v_last, v_next)
        RETURNING id INTO v_sched;

        -- closed history going back 12 months from the last service
        v_d := v_last;
        WHILE v_d > current_date - 365 AND v_d >= a.commission_date LOOP
          v_wo := v_wo + 1;
          v_perf := v_techs[1 + floor(random() * array_length(v_techs, 1))::int];
          v_sign := CASE WHEN v_perf = pg_temp.uid(t.id, 'biomed_engineer') THEN pg_temp.uid(t.id, 'biomed_head')
                         WHEN random() < 0.6 THEN pg_temp.uid(t.id, 'biomed_head') ELSE pg_temp.uid(t.id, 'biomed_engineer') END;
          v_done := (v_d + CASE WHEN random() < 0.88 THEN -floor(random() * 6)::int ELSE floor(random() * 20)::int END) + time '10:30';
          INSERT INTO mat.work_order(tenant_id, wo_number, asset_id, site_id, kind, status, priority, title, schedule_id, due_date,
                                     assigned_to, performed_by, started_at, completed_at, result, labour_minutes, findings,
                                     signed_off_by, signed_off_at, signature_hash, created_at, created_by,
                                     test_equipment_id)
          VALUES (t.id, 'WO-' || lpad(v_wo::text, 6, '0'), a.id, a.site_id, m.kind, 'CLOSED', 'MEDIUM',
                  initcap(lower(m.kind)) || ' - scheduled', NULL, v_d, v_perf, v_perf, v_done - interval '1 hour', v_done,
                  CASE WHEN random() < 0.03 THEN 'FAIL' ELSE 'PASS' END, 30 + floor(random() * 90)::int,
                  'Completed per checklist (demo history)', v_sign, v_done + interval '1 day',
                  encode(digest(t.code || v_wo || v_sign, 'sha256'), 'hex'), v_d - 21, NULL,
                  CASE WHEN m.kind = 'SAFETY' THEN (SELECT id FROM mat.test_equipment WHERE tenant_id = t.id ORDER BY id LIMIT 1) END);
          v_d := pg_temp.add_months(v_d, -m.iv, m.iu);
        END LOOP;

        -- open work for overdue and due-within-30-days schedules (active assets only)
        IF v_next <= current_date + 30 AND a.status IN ('IN_SERVICE', 'IN_STOCK') THEN
          v_wo := v_wo + 1;
          INSERT INTO mat.work_order(tenant_id, wo_number, asset_id, site_id, kind, status, priority, title, schedule_id, due_date,
                                     assigned_to, vendor_id, created_at)
          VALUES (t.id, 'WO-' || lpad(v_wo::text, 6, '0'), a.id, a.site_id, m.kind,
                  CASE WHEN random() < 0.5 THEN 'ASSIGNED' ELSE 'OPEN' END,
                  CASE WHEN v_next < current_date THEN 'HIGH' ELSE 'MEDIUM' END,
                  initcap(lower(m.kind)) || ' due ' || v_next, v_sched, v_next,
                  CASE WHEN random() < 0.5 THEN v_techs[1 + floor(random() * array_length(v_techs, 1))::int] END,
                  CASE WHEN random() < 0.08 THEN v_vendor END, now() - interval '3 days');
        END IF;
      END LOOP;
    END LOOP;

    -- ---------------- faults and corrective work ----------------
    FOR a IN SELECT x.id, x.site_id, x.status FROM mat.asset x WHERE x.tenant_id = t.id
              AND (x.status = 'UNDER_REPAIR' OR random() < 0.05) ORDER BY x.id LOOP
      INSERT INTO mat.fault_report(tenant_id, asset_id, site_id, description, severity, out_of_service, status, reported_by, reported_at)
      VALUES (t.id, a.id, a.site_id,
              (ARRAY['Alarm sounding intermittently','Display flickering','Battery does not hold charge','Error code on start-up',
                     'Cracked casing','Inaccurate readings reported by nurse'])[1 + floor(random() * 6)::int],
              (ARRAY['LOW','MEDIUM','HIGH'])[1 + floor(random() * 3)::int], a.status = 'UNDER_REPAIR', 'WO_CREATED',
              pg_temp.uid(t.id, 'clinical_user'), now() - make_interval(days => floor(random() * 300)::int))
      RETURNING id INTO v_fault;
      v_wo := v_wo + 1;
      v_perf := v_techs[1 + floor(random() * array_length(v_techs, 1))::int];
      IF a.status = 'UNDER_REPAIR' OR random() < 0.25 THEN
        INSERT INTO mat.work_order(tenant_id, wo_number, asset_id, site_id, kind, status, priority, title, fault_report_id, due_date,
                                   assigned_to, performed_by, started_at, created_at)
        VALUES (t.id, 'WO-' || lpad(v_wo::text, 6, '0'), a.id, a.site_id, 'CORRECTIVE', 'IN_PROGRESS', 'HIGH', 'Repair: reported fault',
                v_fault, current_date + 3, v_perf, v_perf, now() - interval '1 day', now() - interval '2 days');
      ELSE
        v_done := now() - make_interval(days => floor(random() * 250)::int);
        INSERT INTO mat.work_order(tenant_id, wo_number, asset_id, site_id, kind, status, priority, title, fault_report_id, due_date,
                                   assigned_to, performed_by, started_at, completed_at, result, labour_minutes, findings, created_at)
        VALUES (t.id, 'WO-' || lpad(v_wo::text, 6, '0'), a.id, a.site_id, 'CORRECTIVE', 'AWAITING_SIGNOFF', 'HIGH', 'Repair: reported fault',
                v_fault, v_done::date + 2, v_perf, v_perf, v_done - interval '3 hours', v_done, 'PASS', 60 + floor(random() * 180)::int,
                'Faulty module replaced; performance and safety re-tested', v_done - interval '2 days');
        INSERT INTO mat.wo_part(tenant_id, work_order_id, part_no, description, quantity, unit_cost)
        SELECT t.id, w.id, 'P-' || floor(random() * 90000 + 10000)::int, 'Replacement module (demo)', 1, round((50 + random() * 900)::numeric, 2)
          FROM mat.work_order w WHERE w.tenant_id = t.id AND w.wo_number = 'WO-' || lpad(v_wo::text, 6, '0');
        UPDATE mat.work_order SET status = 'CLOSED', signed_off_by = pg_temp.uid(t.id, 'biomed_head'), signed_off_at = v_done + interval '4 hours',
               signature_hash = encode(digest(t.code || v_wo, 'sha256'), 'hex')
         WHERE tenant_id = t.id AND wo_number = 'WO-' || lpad(v_wo::text, 6, '0');
        UPDATE mat.fault_report SET status = 'RESOLVED' WHERE id = v_fault;
      END IF;
      UPDATE mat.fault_report SET work_order_id = (SELECT id FROM mat.work_order WHERE tenant_id = t.id AND wo_number = 'WO-' || lpad(v_wo::text, 6, '0'))
       WHERE id = v_fault;
    END LOOP;

    INSERT INTO mat.number_sequence(tenant_id, prefix, last_value) VALUES (t.id, 'WO', v_wo);
    INSERT INTO mat.number_sequence(tenant_id, prefix, last_value) VALUES (t.id, t.code, v_tag);

    -- ---------------- recalls (E15) ----------------
    SELECT model INTO v_model FROM mat.asset WHERE tenant_id = t.id AND status = 'IN_SERVICE' GROUP BY model ORDER BY count(*) DESC, model LIMIT 1;
    INSERT INTO mat.recall(tenant_id, reference, source, source_ref, title, description, manufacturer, affected_models, severity,
                           issued_date, status, created_by)
    SELECT t.id, 'FSN-' || t.code || '-001', 'MANUFACTURER', 'FSN 2026-117 (demo)', 'Firmware fault may cause unexpected restart (demo)',
           'Manufacturer field safety notice: update firmware to v5.2 or later.', a2.manufacturer, ARRAY[v_model], 'CLASS_II',
           current_date - 20, 'OPEN', pg_temp.uid(t.id, 'quality_safety_officer')
      FROM mat.asset a2 WHERE a2.tenant_id = t.id AND a2.model = v_model LIMIT 1
    RETURNING id INTO v_recall;
    INSERT INTO mat.recall_match(tenant_id, recall_id, asset_id, match_reason)
    SELECT t.id, v_recall, f.asset_id, f.match_reason FROM mat.recall_find_matches(v_recall) f;
    INSERT INTO mat.recall_action(tenant_id, recall_id, action_type, assigned_to, due_date)
    VALUES (t.id, v_recall, 'SOFTWARE_UPDATE', pg_temp.uid(t.id, 'biomed_engineer'), current_date - 2),
           (t.id, v_recall, 'USER_NOTICE', pg_temp.uid(t.id, 'quality_safety_officer'), current_date + 10);

    SELECT model INTO v_model FROM mat.asset WHERE tenant_id = t.id GROUP BY model ORDER BY count(*) DESC, model OFFSET 3 LIMIT 1;
    INSERT INTO mat.recall(tenant_id, reference, source, source_ref, title, manufacturer, affected_models, severity, issued_date,
                           status, closure_evidence, closed_by, closed_at, created_by)
    SELECT t.id, 'FSN-' || t.code || '-000', 'AUTHORITY', 'Regulator alert 2025-44 (demo)', 'Battery pack overheating (demo)',
           a2.manufacturer, ARRAY[v_model], 'CLASS_I', current_date - 200, 'CLOSED',
           'All affected batteries replaced; verification signed (demo)', pg_temp.uid(t.id, 'quality_safety_officer'), now() - interval '150 days',
           pg_temp.uid(t.id, 'quality_safety_officer')
      FROM mat.asset a2 WHERE a2.tenant_id = t.id AND a2.model = v_model LIMIT 1
    RETURNING id INTO v_recall;
    INSERT INTO mat.recall_match(tenant_id, recall_id, asset_id, match_reason, status)
    SELECT t.id, v_recall, f.asset_id, f.match_reason, 'ACTIONED' FROM mat.recall_find_matches(v_recall) f;
    INSERT INTO mat.recall_action(tenant_id, recall_id, action_type, assigned_to, due_date, status, performed_by, performed_at,
                                  evidence, verified_by, verified_at)
    VALUES (t.id, v_recall, 'REPLACE_PART', pg_temp.uid(t.id, 'biomed_technician'), current_date - 180, 'VERIFIED',
            pg_temp.uid(t.id, 'biomed_technician'), now() - interval '170 days', 'Battery packs replaced, serials logged',
            pg_temp.uid(t.id, 'biomed_engineer'), now() - interval '160 days');

    -- ---------------- procurement (E16) ----------------
    v_cur := CASE t.code WHEN 'GEMS' THEN 'QAR' ELSE 'AED' END;
    FOR i IN 1..6 LOOP
      SELECT x.id, x.site_id, x.device_type_code INTO a FROM mat.asset x
       WHERE x.tenant_id = t.id AND x.status = 'IN_SERVICE' ORDER BY x.purchase_date, x.id OFFSET i LIMIT 1;
      INSERT INTO mat.equipment_request(tenant_id, request_no, site_id, request_type, device_type_code, replaces_asset_id, quantity,
                                        clinical_justification, estimated_cost, currency_code, status, requested_by, created_at)
      VALUES (t.id, 'REQ-' || lpad(i::text, 6, '0'), a.site_id, CASE WHEN i % 2 = 0 THEN 'NEW' ELSE 'REPLACEMENT' END,
              a.device_type_code, CASE WHEN i % 2 = 0 THEN NULL ELSE a.id END, 1 + (i % 2),
              CASE WHEN i % 2 = 0 THEN 'Additional unit needed for increased activity (demo)' ELSE 'Device beyond expected life; rising repair cost (demo)' END,
              (ARRAY[18000, 65000, 420000, 9000, 31000, 120000])[i], v_cur,
              (ARRAY['SUBMITTED','PENDING_APPROVAL','APPROVED','ORDERED','REJECTED','RECEIVED'])[i],
              pg_temp.uid(t.id, 'department_head'), now() - make_interval(days => 10 * i))
      RETURNING id INTO v_req;
      IF i >= 3 THEN
        INSERT INTO mat.stock_check(tenant_id, request_id, idle_threshold_days, candidates, outcome, checked_by)
        VALUES (t.id, v_req, 90, '[]', 'NONE_AVAILABLE', pg_temp.uid(t.id, 'procurement_officer'));
        INSERT INTO mat.request_approval(tenant_id, request_id, level_no, approver_role, requested_by, decided_by, decision, comment)
        VALUES (t.id, v_req, 1, 'FINANCE_APPROVER', pg_temp.uid(t.id, 'department_head'), pg_temp.uid(t.id, 'finance_approver'),
                CASE WHEN i = 5 THEN 'REJECTED' ELSE 'APPROVED' END, CASE WHEN i = 5 THEN 'Defer to next budget cycle (demo)' ELSE 'Within budget (demo)' END);
      END IF;
      IF i IN (4, 6) THEN
        INSERT INTO mat.purchase_order_ref(tenant_id, request_id, po_number, supplier, amount, currency_code, erp_reference, created_by)
        VALUES (t.id, v_req, 'PO-' || t.code || '-' || (7000 + i), 'Brightwave Devices Distribution (demo)',
                (ARRAY[18000, 65000, 420000, 9000, 31000, 120000])[i], v_cur, 'ERP-' || (55000 + i), pg_temp.uid(t.id, 'procurement_officer'));
      END IF;
    END LOOP;

    -- ---------------- disposal (E17) ----------------
    i := 0;
    FOR a IN SELECT x.id, x.site_id, x.purchase_cost, x.currency_code, d.data_bearing FROM mat.asset x
               JOIN mat.device_type d ON d.code = x.device_type_code
              WHERE x.tenant_id = t.id AND x.status = 'OUT_OF_SERVICE' ORDER BY x.id LIMIT 3 LOOP
      i := i + 1;
      INSERT INTO mat.disposal_request(tenant_id, disposal_no, asset_id, site_id, reason_code, justification, status, requested_by,
                                       approved_by, approved_at, data_bearing)
      VALUES (t.id, 'DSP-' || lpad(i::text, 6, '0'), a.id, a.site_id, (ARRAY['END_OF_LIFE','BEYOND_REPAIR','OBSOLETE'])[i],
              'Assessed by biomedical engineering (demo)', CASE i WHEN 1 THEN 'REQUESTED' ELSE 'APPROVED' END,
              pg_temp.uid(t.id, 'biomed_head'), CASE WHEN i > 1 THEN pg_temp.uid(t.id, 'equipment_committee') END,
              CASE WHEN i > 1 THEN now() - interval '5 days' END, a.data_bearing);
    END LOOP;

    -- ---------------- documents with expiry (E12-02) - metadata only, no file content ----------------
    INSERT INTO mat.document(tenant_id, document_type_code, title, entity, entity_id, expiry_date, created_by)
    VALUES (t.id, 'FACILITY_LICENCE', 'Facility licence (demo)', 'TENANT', t.id,
            (SELECT licence_expiry FROM mat.facility_profile WHERE tenant_id = t.id), pg_temp.uid(t.id, 'facility_admin'));
    INSERT INTO mat.document(tenant_id, document_type_code, title, entity, entity_id, expiry_date, created_by)
    SELECT t.id, 'CALIBRATION_CERT', 'Calibration certificate ' || te.serial_no, 'TEST_EQUIPMENT', te.id, te.calibration_due,
           pg_temp.uid(t.id, 'lab_quality_lead')
      FROM mat.test_equipment te WHERE te.tenant_id = t.id;
    INSERT INTO mat.document(tenant_id, document_type_code, title, entity, entity_id, expiry_date, created_by)
    SELECT t.id, 'SERVICE_CONTRACT', 'Service contract ' || c.reference, 'CONTRACT', c.id, c.end_date, pg_temp.uid(t.id, 'procurement_officer')
      FROM mat.service_contract c WHERE c.tenant_id = t.id;
    INSERT INTO mat.reminder(tenant_id, kind, ref_entity, ref_id, title, due_date)
    SELECT t.id, 'CONTRACT_EXPIRY', 'CONTRACT', c.id, 'Service contract ' || c.reference, c.end_date
      FROM mat.service_contract c WHERE c.tenant_id = t.id;
    INSERT INTO mat.reminder(tenant_id, kind, ref_entity, ref_id, title, due_date)
    SELECT t.id, 'TEST_EQUIPMENT_CALIBRATION', 'TEST_EQUIPMENT', te.id, te.name || ' ' || te.serial_no, te.calibration_due
      FROM mat.test_equipment te WHERE te.tenant_id = t.id;

    -- ---------------- training records ----------------
    INSERT INTO mat.training_record(tenant_id, asset_id, trainee, trainer, trained_on, notes)
    SELECT t.id, x.id, 'Ward nursing team (demo)', 'Clinical educator (demo)', x.commission_date + 3, 'Operator training at commissioning'
      FROM mat.asset x WHERE x.tenant_id = t.id ORDER BY x.id LIMIT 25;

    -- ---------------- configuration version 1 snapshot (E11-03) ----------------
    INSERT INTO mat.config_version(tenant_id, version, snapshot, note, created_by, created_at)
    VALUES (t.id, 1, jsonb_build_object(
              'roles', (SELECT jsonb_agg(jsonb_build_object('role', role_code, 'version', version, 'permissions', permissions)) FROM mat.tenant_role WHERE tenant_id = t.id),
              'raci', (SELECT jsonb_agg(jsonb_build_object('role', role_code, 'activity', activity_code, 'raci', raci)) FROM mat.tenant_raci WHERE tenant_id = t.id),
              'sod', (SELECT jsonb_object_agg(rule_code, enabled) FROM mat.tenant_sod_rule WHERE tenant_id = t.id),
              'capabilities', (SELECT jsonb_agg(capability_code) FROM mat.tenant_capability WHERE tenant_id = t.id),
              'device_types', (SELECT count(*) FROM mat.tenant_device_type WHERE tenant_id = t.id),
              'tabs', (SELECT jsonb_object_agg(tab_code, enabled) FROM mat.tenant_tab WHERE tenant_id = t.id),
              'field_rules', (SELECT jsonb_agg(jsonb_build_object('field', field_code, 'device_type', device_type_code, 'rule', rule)) FROM mat.field_rule WHERE tenant_id = t.id)),
            'Go-live configuration (demo)', pg_temp.uid(t.id, 'facility_admin'), now() - interval '380 days');

    -- ---------------- in-app notifications ----------------
    INSERT INTO mat.notification(tenant_id, user_id, channel, template_code, subject, body, link, status)
    VALUES (t.id, pg_temp.uid(t.id, 'biomed_head'), 'IN_APP', 'RECALL_NEW', 'New field safety notice FSN-' || t.code || '-001',
            'Affected assets have been matched. Review and assign actions.', '/recalls', 'SENT'),
           (t.id, pg_temp.uid(t.id, 'facility_admin'), 'IN_APP', 'LICENCE_EXPIRY', 'Facility licence expiry approaching',
            'Upload the renewed licence before it expires.', '/documents/expiry', 'SENT');
  END LOOP;

  -- number sequences used by the application for records created above
  INSERT INTO mat.number_sequence(tenant_id, prefix, last_value)
  SELECT t2.id, x.prefix, x.n FROM mat.tenant t2
   CROSS JOIN LATERAL (VALUES ('REQ', (SELECT count(*) FROM mat.equipment_request r WHERE r.tenant_id = t2.id)),
                              ('DSP', (SELECT count(*) FROM mat.disposal_request d WHERE d.tenant_id = t2.id)),
                              ('TRIP', CASE t2.code WHEN 'GEMS' THEN 1 ELSE 0 END::bigint)) AS x(prefix, n)
   WHERE t2.code IN ('GEMS', 'SAMC');

  -- ---------------- GEMS: field trips to remote sites (E14) ----------------
  SELECT id, code INTO t FROM mat.tenant WHERE code = 'GEMS';
  INSERT INTO mat.field_trip(tenant_id, trip_code, name, site_ids, window_start, window_end, lead_user_id, status, kit_list, travel_notes, created_by)
  VALUES (t.id, 'TRIP-000001', 'Western region remote posts (demo)',
          ARRAY(SELECT id FROM mat.site WHERE tenant_id = t.id AND site_type = 'REMOTE' AND country_code = 'AE' ORDER BY id LIMIT 4),
          current_date + 7, current_date + 11, pg_temp.uid(t.id, 'tech1'), 'PLANNED',
          '["Electrical safety analyser","Patient simulator","Defibrillator analyser","PM kits"]',
          '4x4 vehicle; desert route; satellite phone', pg_temp.uid(t.id, 'biomed_head'));
  INSERT INTO mat.trip_work_order(trip_id, work_order_id, tenant_id)
  SELECT ft.id, w.id, t.id FROM mat.field_trip ft JOIN mat.work_order w ON w.site_id = ANY (ft.site_ids)
   WHERE ft.tenant_id = t.id AND ft.trip_code = 'TRIP-000001' AND w.status IN ('OPEN', 'ASSIGNED');

  -- ---------------- GEMS demo API key (E19-03) ----------------
  -- key: matk_GEMSdemo_7f3c9a1e5b2d4c6f8a0b1c2d3e4f5a6b   (dev only; listed in docs/DEV_USERS.md)
  INSERT INTO mat.api_key(tenant_id, name, key_prefix, key_hash, permissions, created_by)
  VALUES (t.id, 'Demo BI integration (dev only)', 'matk_GEMSdem',
          encode(digest('matk_GEMSdemo_7f3c9a1e5b2d4c6f8a0b1c2d3e4f5a6b', 'sha256'), 'hex'), '{API_READ}',
          pg_temp.uid(t.id, 'facility_admin'));
  INSERT INTO mat.webhook_subscription(tenant_id, name, url, secret, event_types, active, created_by)
  VALUES (t.id, 'Example ERP listener (inactive)', 'http://localhost:9099/webhooks/mat', 'dev-webhook-secret-change-me',
          '{workorder.closed,po.created,asset.created}', false, pg_temp.uid(t.id, 'facility_admin'));

  -- ---------------- dispose one asset fully (written off) per tenant ----------------
  FOR t IN SELECT id, code FROM mat.tenant WHERE code IN ('GEMS', 'SAMC') LOOP
    SELECT d.id, d.asset_id, x.purchase_cost, x.currency_code INTO a
      FROM mat.disposal_request d JOIN mat.asset x ON x.id = d.asset_id
     WHERE d.tenant_id = t.id AND d.status = 'APPROVED' ORDER BY d.id LIMIT 1;
    IF a.id IS NOT NULL THEN
      INSERT INTO mat.document(tenant_id, document_type_code, title, entity, entity_id, created_by)
      VALUES (t.id, 'WEEE_CERT', 'WEEE disposal certificate (demo)', 'DISPOSAL', a.id, pg_temp.uid(t.id, 'biomed_head'))
      RETURNING id INTO v_doc;
      UPDATE mat.disposal_request SET status = 'WRITTEN_OFF', environmental_document_id = v_doc,
             data_wipe_document_id = CASE WHEN data_bearing THEN v_doc END, disposal_method = 'Licensed WEEE recycler'
       WHERE id = a.id;
      INSERT INTO mat.write_off(tenant_id, disposal_id, asset_id, book_value, currency_code, finance_reference, retention_until, written_off_by)
      VALUES (t.id, a.id, a.asset_id, 0, coalesce(a.currency_code, 'QAR'), 'FA-WO-' || a.id, current_date + interval '10 years',
              pg_temp.uid(t.id, 'fixed_asset_accountant'));
      UPDATE mat.work_order SET status = 'CANCELLED', cancel_reason = 'Asset disposed'
       WHERE asset_id = a.asset_id AND status NOT IN ('CLOSED', 'CANCELLED');
      UPDATE mat.maintenance_schedule SET active = false WHERE asset_id = a.asset_id;
      UPDATE mat.asset SET status = 'DISPOSED' WHERE id = a.asset_id;
    END IF;
  END LOOP;
END $demo$;

-- three PM work orders per tenant completed by tech1 and waiting for sign-off (try: biomed_head signs off)
UPDATE mat.work_order w
   SET status = 'AWAITING_SIGNOFF', assigned_to = u.id, performed_by = u.id, started_at = now() - interval '2 hours',
       completed_at = now() - interval '1 hour', result = 'PASS', labour_minutes = 45,
       findings = 'All checks within limits (demo)'
  FROM mat.app_user u
 WHERE u.tenant_id = w.tenant_id AND u.username = 'tech1'
   AND w.id IN (SELECT x.id FROM mat.work_order x JOIN mat.tenant t ON t.id = x.tenant_id
                 WHERE t.code IN ('GEMS', 'SAMC') AND x.kind = 'PM' AND x.status IN ('OPEN', 'ASSIGNED')
                   AND (SELECT count(*) FROM mat.work_order y WHERE y.tenant_id = x.tenant_id AND y.kind = 'PM'
                          AND y.status IN ('OPEN', 'ASSIGNED') AND y.id < x.id) < 3);

ANALYZE mat.asset; ANALYZE mat.work_order; ANALYZE mat.maintenance_schedule; ANALYZE mat.audit_event;
