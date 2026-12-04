package com.medassettracker.service;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;

/**
 * Planned maintenance (E10): schedules come from the catalogue templates or the tenant's documented OEM overrides;
 * the generator opens one work order per due schedule; closing a work order rolls the schedule forward.
 */
@Service
public class ScheduleService {

    private final JdbcClient jdbc;

    public ScheduleService(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    /** Create the maintenance schedules of a newly registered asset; first due date counts from commissioning. */
    @Transactional
    public int createSchedules(long assetId) {
        return jdbc.sql("""
                INSERT INTO mat.maintenance_schedule(tenant_id, asset_id, site_id, kind, interval_value, interval_unit, source,
                                                     source_ref, next_due_date)
                SELECT a.tenant_id, a.id, a.site_id, mt.kind,
                       coalesce(o.interval_value, mt.interval_value), coalesce(o.interval_unit, mt.interval_unit),
                       CASE WHEN o.id IS NULL THEN 'CATALOGUE' ELSE 'OVERRIDE' END, coalesce(o.source_ref, mt.source_ref),
                       (coalesce(a.commission_date, current_date) + CASE coalesce(o.interval_unit, mt.interval_unit)
                            WHEN 'DAY' THEN make_interval(days => coalesce(o.interval_value, mt.interval_value))
                            WHEN 'WEEK' THEN make_interval(weeks => coalesce(o.interval_value, mt.interval_value))
                            WHEN 'MONTH' THEN make_interval(months => coalesce(o.interval_value, mt.interval_value))
                            ELSE make_interval(years => coalesce(o.interval_value, mt.interval_value)) END)::date
                  FROM mat.asset a
                  JOIN mat.maintenance_template mt ON mt.device_type_code = a.device_type_code
                  LEFT JOIN mat.tenant_maintenance_override o
                         ON o.device_type_code = mt.device_type_code AND o.kind = mt.kind AND o.is_current
                 WHERE a.id = ?
                   AND NOT EXISTS (SELECT 1 FROM mat.maintenance_schedule s WHERE s.asset_id = a.id AND s.kind = mt.kind AND s.active)
                """).param(assetId).update();
    }

    /**
     * Open work orders for active schedules due within the horizon (current tenant only), skipping schedules that
     * already have an open work order and assets that are not in service or in stock.
     */
    @Transactional
    public int generateDueWorkOrders(int horizonDays, Long createdBy) {
        var due = jdbc.sql("""
                SELECT s.id, s.asset_id, s.site_id, s.kind, s.next_due_date
                  FROM mat.maintenance_schedule s JOIN mat.asset a ON a.id = s.asset_id
                 WHERE s.active AND s.next_due_date <= current_date + ?
                   AND a.status IN ('IN_SERVICE', 'IN_STOCK')
                   AND NOT EXISTS (SELECT 1 FROM mat.work_order w WHERE w.schedule_id = s.id AND w.status NOT IN ('CLOSED', 'CANCELLED'))
                 ORDER BY s.next_due_date, s.id""").param(horizonDays).query().listOfRows();
        for (var s : due) {
            LocalDate dueDate = ((java.sql.Date) s.get("next_due_date")).toLocalDate();
            jdbc.sql("""
                    INSERT INTO mat.work_order(tenant_id, wo_number, asset_id, site_id, kind, status, priority, title, schedule_id,
                                               due_date, created_by)
                    VALUES (mat.current_tenant(), mat.next_number('WO'), ?, ?, ?, 'OPEN', ?, ?, ?, ?, ?)""")
                    .params(s.get("asset_id"), s.get("site_id"), s.get("kind"),
                            dueDate.isBefore(LocalDate.now()) ? "HIGH" : "MEDIUM",
                            title((String) s.get("kind")) + " due " + dueDate, s.get("id"), dueDate, createdBy)
                    .update();
        }
        return due.size();
    }

    /** Roll the schedule forward from the completion date once its work order is signed off. */
    public void rollForward(long scheduleId, LocalDate doneOn) {
        jdbc.sql("""
                UPDATE mat.maintenance_schedule
                   SET last_done_date = :done, generation = generation + 1,
                       next_due_date = (CAST(:done AS date) + CASE interval_unit WHEN 'DAY' THEN make_interval(days => interval_value)
                                         WHEN 'WEEK' THEN make_interval(weeks => interval_value)
                                         WHEN 'MONTH' THEN make_interval(months => interval_value)
                                         ELSE make_interval(years => interval_value) END)::date
                 WHERE id = :id""").param("done", doneOn).param("id", scheduleId).update();
    }

    static String title(String kind) {
        return switch (kind) {
            case "PM" -> "Planned maintenance";
            case "CALIBRATION" -> "Calibration";
            case "SAFETY" -> "Electrical safety test";
            default -> kind;
        };
    }
}
