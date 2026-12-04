-- =============================================================================
-- V4_0  Stage S4 - reporting views for dashboards and open-source BI (E18-01, E18-02, E18-03)
-- Views are owned by mat_owner; FORCE RLS on the base tables still applies, so tenant and
-- site scope follow the session (application) or the reporting_login mapping (BI login).
-- =============================================================================

CREATE VIEW mat.rpt_asset_register AS
SELECT a.tenant_id, a.id AS asset_id, a.asset_tag, a.status, a.manufacturer, a.model, a.serial_no,
       a.udi_di, a.purchase_date, a.purchase_cost, a.currency_code, a.warranty_expiry,
       s.id AS site_id, s.code AS site_code, s.name AS site_name, s.country_code, s.site_type,
       dt.code AS device_type_code, dt.name AS device_type_name, dt.capability_code,
       coalesce(a.risk_score, dt.risk_score) AS risk_score,
       coalesce(a.expected_life_years, dt.expected_life_years) AS expected_life_years,
       a.created_at
  FROM mat.asset a
  JOIN mat.site s ON s.id = a.site_id
  JOIN mat.device_type dt ON dt.code = a.device_type_code;

CREATE VIEW mat.rpt_work_order AS
SELECT w.tenant_id, w.id AS work_order_id, w.wo_number, w.kind, w.status, w.priority, w.result,
       w.due_date, w.completed_at, w.signed_off_at, w.labour_minutes,
       (w.status = 'CLOSED' AND w.due_date IS NOT NULL AND w.completed_at::date <= w.due_date) AS on_time,
       (w.status NOT IN ('CLOSED', 'CANCELLED') AND w.due_date < current_date) AS overdue,
       w.asset_id, a.asset_tag, a.device_type_code, dt.capability_code,
       s.id AS site_id, s.code AS site_code, s.name AS site_name, s.country_code
  FROM mat.work_order w
  JOIN mat.asset a ON a.id = w.asset_id
  JOIN mat.device_type dt ON dt.code = a.device_type_code
  JOIN mat.site s ON s.id = w.site_id;

-- Network compliance by site (E18-01): PM on-time % (planned kinds, last 12 months),
-- overdue work, availability (assets in service among deployed), open recall matches
CREATE VIEW mat.rpt_site_compliance AS
WITH wo AS (
  SELECT site_id,
         count(*) FILTER (WHERE kind IN ('PM', 'CALIBRATION', 'SAFETY') AND status = 'CLOSED'
                          AND completed_at >= now() - interval '12 months') AS planned_closed,
         count(*) FILTER (WHERE kind IN ('PM', 'CALIBRATION', 'SAFETY') AND status = 'CLOSED'
                          AND completed_at >= now() - interval '12 months'
                          AND completed_at::date <= due_date) AS planned_on_time,
         count(*) FILTER (WHERE status NOT IN ('CLOSED', 'CANCELLED') AND due_date < current_date) AS overdue,
         count(*) FILTER (WHERE status NOT IN ('CLOSED', 'CANCELLED')) AS open_work
    FROM mat.work_order GROUP BY site_id
), ast AS (
  SELECT a.site_id,
         count(*) FILTER (WHERE a.status <> 'DISPOSED') AS assets,
         count(*) FILTER (WHERE a.status = 'IN_SERVICE') AS in_service,
         count(*) FILTER (WHERE a.status IN ('IN_SERVICE', 'UNDER_REPAIR', 'OUT_OF_SERVICE', 'QUARANTINED', 'RECALLED')) AS deployed,
         round(avg(coalesce(a.risk_score, dt.risk_score))) AS avg_risk
    FROM mat.asset a JOIN mat.device_type dt ON dt.code = a.device_type_code GROUP BY a.site_id
), rc AS (
  SELECT a.site_id, count(*) AS open_recall_matches
    FROM mat.recall_match m JOIN mat.asset a ON a.id = m.asset_id JOIN mat.recall r ON r.id = m.recall_id
   WHERE m.status = 'MATCHED' AND r.status <> 'CLOSED'
   GROUP BY a.site_id
)
SELECT s.tenant_id, s.id AS site_id, s.code AS site_code, s.name AS site_name, s.country_code, s.site_type,
       coalesce(ast.assets, 0) AS assets,
       coalesce(ast.in_service, 0) AS in_service,
       CASE WHEN coalesce(ast.deployed, 0) = 0 THEN NULL
            ELSE round(100.0 * ast.in_service / ast.deployed, 1) END AS availability_pct,
       coalesce(wo.planned_closed, 0) AS planned_closed_12m,
       CASE WHEN coalesce(wo.planned_closed, 0) = 0 THEN NULL
            ELSE round(100.0 * wo.planned_on_time / wo.planned_closed, 1) END AS pm_on_time_pct,
       coalesce(wo.overdue, 0) AS overdue_work,
       coalesce(wo.open_work, 0) AS open_work,
       coalesce(rc.open_recall_matches, 0) AS open_recall_matches,
       ast.avg_risk
  FROM mat.site s
  LEFT JOIN wo ON wo.site_id = s.id
  LEFT JOIN ast ON ast.site_id = s.id
  LEFT JOIN rc ON rc.site_id = s.id;

-- Heatmap source (E18-04): overdue work and mean risk per site x capability
CREATE VIEW mat.rpt_heatmap AS
SELECT a.tenant_id, a.site_id, s.code AS site_code, dt.capability_code,
       count(DISTINCT a.id) AS assets,
       count(w.id) FILTER (WHERE w.status NOT IN ('CLOSED', 'CANCELLED') AND w.due_date < current_date) AS overdue_work,
       round(avg(coalesce(a.risk_score, dt.risk_score))) AS avg_risk
  FROM mat.asset a
  JOIN mat.site s ON s.id = a.site_id
  JOIN mat.device_type dt ON dt.code = a.device_type_code
  LEFT JOIN mat.work_order w ON w.asset_id = a.id
 WHERE a.status <> 'DISPOSED'
 GROUP BY a.tenant_id, a.site_id, s.code, dt.capability_code;

-- Replacement planning input (E18-02): age, condition (corrective work), cost of ownership, risk
CREATE VIEW mat.rpt_replacement_input AS
SELECT a.tenant_id, a.id AS asset_id, a.asset_tag, a.site_id, s.code AS site_code, a.device_type_code,
       dt.name AS device_type_name, a.status, a.purchase_date, a.purchase_cost, a.currency_code,
       coalesce(a.expected_life_years, dt.expected_life_years) AS expected_life_years,
       round((current_date - coalesce(a.purchase_date, a.created_at::date)) / 365.25, 1) AS age_years,
       coalesce(a.risk_score, dt.risk_score) AS risk_score,
       (SELECT count(*) FROM mat.work_order w
         WHERE w.asset_id = a.id AND w.kind = 'CORRECTIVE' AND w.created_at >= now() - interval '24 months') AS corrective_24m,
       coalesce((SELECT sum(p.quantity * coalesce(p.unit_cost, 0)) FROM mat.wo_part p
                   JOIN mat.work_order w ON w.id = p.work_order_id
                  WHERE w.asset_id = a.id AND w.created_at >= now() - interval '24 months'), 0) AS parts_cost_24m,
       coalesce((SELECT sum(w.labour_minutes) FROM mat.work_order w
                  WHERE w.asset_id = a.id AND w.created_at >= now() - interval '24 months'), 0) AS labour_minutes_24m
  FROM mat.asset a
  JOIN mat.site s ON s.id = a.site_id
  JOIN mat.device_type dt ON dt.code = a.device_type_code
 WHERE a.status <> 'DISPOSED';

CREATE VIEW mat.rpt_recall_status AS
SELECT r.tenant_id, r.id AS recall_id, r.reference, r.title, r.severity, r.status, r.issued_date,
       count(m.id) FILTER (WHERE m.status = 'MATCHED') AS open_matches,
       count(m.id) FILTER (WHERE m.status = 'ACTIONED') AS actioned,
       count(m.id) FILTER (WHERE m.status = 'DISMISSED') AS dismissed
  FROM mat.recall r LEFT JOIN mat.recall_match m ON m.recall_id = r.id
 GROUP BY r.tenant_id, r.id;

-- Read-only reporting role: views only (E02-03, E18-03)
GRANT SELECT ON mat.rpt_asset_register, mat.rpt_work_order, mat.rpt_site_compliance, mat.rpt_heatmap,
                mat.rpt_replacement_input, mat.rpt_recall_status TO mat_reporting;
GRANT EXECUTE ON FUNCTION mat.current_tenant(), mat.is_platform(), mat.site_ids() TO mat_reporting;

-- Map a reporting login to one tenant (run by a platform operator / DBA)
CREATE FUNCTION mat.map_reporting_login(p_role text, p_tenant bigint) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = mat, pg_temp
AS $$
BEGIN
  IF NOT mat.is_platform() THEN RAISE EXCEPTION 'platform mode required' USING ERRCODE = '42501'; END IF;
  INSERT INTO mat.reporting_login(role_name, tenant_id) VALUES (p_role, p_tenant)
  ON CONFLICT (role_name) DO UPDATE SET tenant_id = EXCLUDED.tenant_id;
END $$;
