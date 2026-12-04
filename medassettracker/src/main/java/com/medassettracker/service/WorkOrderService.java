package com.medassettracker.service;

import com.medassettracker.security.ApiKeyAuthFilter;
import com.medassettracker.security.MatUser;
import com.medassettracker.web.BusinessRuleException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * Work order execution (E13): checklist chosen by kind and device type, readings judged against limits,
 * completion, and sign-off by a second person who re-enters their password. Separation of duties and immutability
 * after sign-off are enforced by the database (wo_sod_performer_not_signer, work_order_guard, wo_child_guard).
 */
@Service
public class WorkOrderService {

    private final JdbcClient jdbc;
    private final ScheduleService schedules;
    private final PasswordEncoder encoder;
    private final OutboxService outbox;

    public WorkOrderService(JdbcClient jdbc, ScheduleService schedules, PasswordEncoder encoder, OutboxService outbox) {
        this.jdbc = jdbc;
        this.schedules = schedules;
        this.encoder = encoder;
        this.outbox = outbox;
    }

    public Optional<Map<String, Object>> find(long id) {
        return jdbc.sql("""
                SELECT w.*, a.asset_tag, a.manufacturer, a.model, a.serial_no, a.device_type_code, a.status AS asset_status,
                       dt.name AS device_type_name, dt.electrical_class, dt.applied_part, s.code AS site_code, s.name AS site_name,
                       asg.display_name AS assigned_name, pf.display_name AS performer_name, sg.display_name AS signer_name,
                       v.name AS vendor_name, te.name AS test_equipment_name, te.serial_no AS test_equipment_serial,
                       te.calibration_due AS test_equipment_cal_due, fr.description AS fault_description
                  FROM mat.work_order w
                  JOIN mat.asset a ON a.id = w.asset_id JOIN mat.device_type dt ON dt.code = a.device_type_code
                  JOIN mat.site s ON s.id = w.site_id
                  LEFT JOIN mat.app_user asg ON asg.id = w.assigned_to LEFT JOIN mat.app_user pf ON pf.id = w.performed_by
                  LEFT JOIN mat.app_user sg ON sg.id = w.signed_off_by LEFT JOIN mat.service_vendor v ON v.id = w.vendor_id
                  LEFT JOIN mat.test_equipment te ON te.id = w.test_equipment_id LEFT JOIN mat.fault_report fr ON fr.id = w.fault_report_id
                 WHERE w.id = ?""").param(id).query().listOfRows().stream().findFirst();
    }

    /** Checklist template: the one fixed on the work order, else the device-specific one, else the generic one for the kind. */
    public Optional<Long> checklistFor(Map<String, Object> wo) {
        if (wo.get("checklist_template_id") != null) {
            return Optional.of(((Number) wo.get("checklist_template_id")).longValue());
        }
        String kind = (String) wo.get("kind");
        String dt = (String) wo.get("device_type_code");
        List<String> candidates = switch (kind) {
            case "SAFETY" -> List.of("SAFETY-" + nz(wo.get("electrical_class"), "I") + "-" + nz(wo.get("applied_part"), "NA"),
                    "SAFETY-" + nz(wo.get("electrical_class"), "I") + "-NA", "SAFETY-I-NA");
            case "PM" -> List.of("PM-" + dt, "PM-GENERIC");
            case "CALIBRATION" -> List.of("CAL-" + dt, "CAL-GENERIC");
            case "ACCEPTANCE" -> List.of("ACCEPTANCE-GENERIC");
            default -> List.of("CORRECTIVE-GENERIC");
        };
        for (String code : candidates) {
            Optional<Long> id = jdbc.sql("SELECT id FROM mat.checklist_template WHERE code = ? AND active ORDER BY version DESC LIMIT 1")
                    .param(code).query(Long.class).optional();
            if (id.isPresent()) {
                return id;
            }
        }
        return Optional.empty();
    }

    public List<Map<String, Object>> checklist(long templateId, long woId) {
        return jdbc.sql("""
                SELECT i.id, i.seq, i.item_type, i.label, i.unit, i.min_value, i.max_value, i.required, i.guidance,
                       r.value_numeric, r.value_bool, r.note, r.pass
                  FROM mat.checklist_item i LEFT JOIN mat.wo_reading r ON r.checklist_item_id = i.id AND r.work_order_id = ?
                 WHERE i.template_id = ? ORDER BY i.seq""").params(woId, templateId).query().listOfRows();
    }

    @Transactional
    public void assign(long id, Long userId, Long vendorId) {
        int n = jdbc.sql("""
                UPDATE mat.work_order SET assigned_to = ?, vendor_id = ?, status = CASE WHEN status = 'OPEN' THEN 'ASSIGNED' ELSE status END
                 WHERE id = ? AND status IN ('OPEN', 'ASSIGNED', 'IN_PROGRESS')""").params(userId, vendorId, id).update();
        requireOne(n, "Work order can no longer be assigned.");
    }

    @Transactional
    public void start(long id, Long testEquipmentId, MatUser me) {
        Map<String, Object> wo = find(id).orElseThrow();
        if (testEquipmentId != null) {
            Boolean calOk = jdbc.sql("SELECT calibration_due >= current_date FROM mat.test_equipment WHERE id = ? AND active")
                    .param(testEquipmentId).query(Boolean.class).optional().orElse(false);
            if (!calOk) {
                throw new BusinessRuleException("The selected test equipment is out of calibration and cannot be used.");
            }
        }
        Long tpl = checklistFor(wo).orElse(null);
        int n = jdbc.sql("""
                UPDATE mat.work_order SET status = 'IN_PROGRESS', performed_by = ?, assigned_to = coalesce(assigned_to, ?),
                       started_at = coalesce(started_at, now()), test_equipment_id = coalesce(?, test_equipment_id),
                       checklist_template_id = coalesce(checklist_template_id, ?)
                 WHERE id = ? AND status IN ('OPEN', 'ASSIGNED', 'IN_PROGRESS')""")
                .params(me.getUserId(), me.getUserId(), testEquipmentId, tpl, id).update();
        requireOne(n, "Work order cannot be started in its current status.");
    }

    /** Record checklist readings; pass/fail is computed from the item limits, never taken from the client. */
    @Transactional
    public int saveReadings(long id, Map<String, String> form, MatUser me) {
        Map<String, Object> wo = find(id).orElseThrow();
        if (!"IN_PROGRESS".equals(wo.get("status"))) {
            throw new BusinessRuleException("Start the work order before recording readings.");
        }
        long tpl = checklistFor(wo).orElseThrow(() -> new BusinessRuleException("No checklist for this work order."));
        int saved = 0;
        for (Map<String, Object> item : checklist(tpl, id)) {
            long itemId = ((Number) item.get("id")).longValue();
            String raw = form.get("item_" + itemId);
            String note = form.get("note_" + itemId);
            String type = (String) item.get("item_type");
            BigDecimal num = null;
            Boolean bool = null;
            boolean pass;
            if ("READING".equals(type)) {
                if (raw == null || raw.isBlank()) {
                    continue;
                }
                try {
                    num = new BigDecimal(raw.trim());
                } catch (NumberFormatException e) {
                    throw new BusinessRuleException("'" + item.get("label") + "' must be a number.");
                }
                BigDecimal min = (BigDecimal) item.get("min_value");
                BigDecimal max = (BigDecimal) item.get("max_value");
                pass = (min == null || num.compareTo(min) >= 0) && (max == null || num.compareTo(max) <= 0);
            } else {
                // CHECK: PASS / FAIL / NA (not applicable counts as passed)
                if (raw == null || raw.isBlank()) {
                    continue;
                }
                bool = "PASS".equals(raw) ? Boolean.TRUE : "FAIL".equals(raw) ? Boolean.FALSE : null;
                pass = !"FAIL".equals(raw);
            }
            jdbc.sql("""
                    INSERT INTO mat.wo_reading(tenant_id, work_order_id, checklist_item_id, value_numeric, value_bool, note, pass, recorded_by)
                    VALUES (mat.current_tenant(), ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT (work_order_id, checklist_item_id) DO UPDATE
                       SET value_numeric = EXCLUDED.value_numeric, value_bool = EXCLUDED.value_bool, note = EXCLUDED.note,
                           pass = EXCLUDED.pass, recorded_by = EXCLUDED.recorded_by, recorded_at = now()""")
                    .params(id, itemId, num, bool, note == null || note.isBlank() ? null : note.trim(), pass, me.getUserId()).update();
            saved++;
        }
        return saved;
    }

    @Transactional
    public void addPart(long id, String partNo, String description, BigDecimal qty, BigDecimal unitCost) {
        if (description == null || description.isBlank() || qty == null || qty.signum() <= 0) {
            throw new BusinessRuleException("Part description and a positive quantity are required.");
        }
        jdbc.sql("""
                INSERT INTO mat.wo_part(tenant_id, work_order_id, part_no, description, quantity, unit_cost)
                VALUES (mat.current_tenant(), ?, ?, ?, ?, ?)""").params(id, partNo, description.trim(), qty, unitCost).update();
    }

    /** Submit for sign-off: every required checklist item must be recorded; any failed item makes the result FAIL. */
    @Transactional
    public void complete(long id, Integer labourMinutes, String findings, MatUser me) {
        Map<String, Object> wo = find(id).orElseThrow();
        if (!"IN_PROGRESS".equals(wo.get("status"))) {
            throw new BusinessRuleException("Only a work order in progress can be completed.");
        }
        Long tpl = checklistFor(wo).orElse(null);
        String result = "PASS";
        if (tpl != null) {
            List<Map<String, Object>> items = checklist(tpl, id);
            List<String> missing = items.stream()
                    .filter(i -> Boolean.TRUE.equals(i.get("required")) && i.get("pass") == null)
                    .map(i -> (String) i.get("label")).toList();
            if (!missing.isEmpty()) {
                throw new BusinessRuleException("Record all required checklist items first: " + String.join(", ", missing));
            }
            if (items.stream().anyMatch(i -> Boolean.FALSE.equals(i.get("pass")))) {
                result = "FAIL";
            }
        }
        if (findings == null || findings.isBlank()) {
            throw new BusinessRuleException("Findings are required.");
        }
        jdbc.sql("""
                UPDATE mat.work_order SET status = 'AWAITING_SIGNOFF', completed_at = now(), result = ?, labour_minutes = ?, findings = ?,
                       performed_by = coalesce(performed_by, ?)
                 WHERE id = ?""").params(result, labourMinutes == null ? 0 : labourMinutes, findings.trim(), me.getUserId(), id).update();
    }

    /**
     * Sign-off with password re-entry (E13-04). The signature hash binds the work order, its readings and the signer.
     * After this the work order, readings and parts are immutable (database triggers).
     */
    @Transactional
    public void signOff(long id, String password, MatUser me) {
        String hash = jdbc.sql("SELECT password_hash FROM mat.app_user WHERE id = ?").param(me.getUserId()).query(String.class).single();
        if (password == null || !encoder.matches(password, hash)) {
            throw new BusinessRuleException("Password confirmation failed - the work order was not signed.");
        }
        Map<String, Object> wo = jdbc.sql("SELECT * FROM mat.work_order WHERE id = ? FOR UPDATE").param(id).query().singleRow();
        if (!"AWAITING_SIGNOFF".equals(wo.get("status"))) {
            throw new BusinessRuleException("Only work awaiting sign-off can be signed.");
        }
        String readings = jdbc.sql("""
                SELECT coalesce(string_agg(checklist_item_id || ':' || coalesce(value_numeric::text, value_bool::text, '') || ':' || pass, '|'
                                           ORDER BY checklist_item_id), '')
                  FROM mat.wo_reading WHERE work_order_id = ?""").param(id).query(String.class).single();
        String signature = ApiKeyAuthFilter.sha256(wo.get("wo_number") + "|" + wo.get("result") + "|" + readings + "|"
                + me.getUserId() + "|" + System.currentTimeMillis());
        jdbc.sql("""
                UPDATE mat.work_order SET status = 'CLOSED', signed_off_by = ?, signed_off_at = now(), signature_hash = ? WHERE id = ?""")
                .params(me.getUserId(), signature, id).update();
        if (wo.get("schedule_id") != null) {
            LocalDate done = ((java.sql.Timestamp) wo.get("completed_at")).toLocalDateTime().toLocalDate();
            schedules.rollForward(((Number) wo.get("schedule_id")).longValue(), done);
        }
        if (wo.get("fault_report_id") != null) {
            jdbc.sql("UPDATE mat.fault_report SET status = 'RESOLVED' WHERE id = ?").param(wo.get("fault_report_id")).update();
        }
        outbox.publish("workorder.closed", "WORK_ORDER", id, Map.of("wo_number", wo.get("wo_number"), "result", wo.get("result"),
                "asset_id", wo.get("asset_id"), "kind", wo.get("kind")));
    }

    @Transactional
    public void cancel(long id, String reason) {
        if (reason == null || reason.isBlank()) {
            throw new BusinessRuleException("A cancellation reason is required.");
        }
        int n = jdbc.sql("UPDATE mat.work_order SET status = 'CANCELLED', cancel_reason = ? WHERE id = ? AND status NOT IN ('CLOSED', 'CANCELLED', 'AWAITING_SIGNOFF')")
                .params(reason.trim(), id).update();
        requireOne(n, "This work order cannot be cancelled.");
    }

    /** Send work awaiting sign-off back to the performer (rejected sign-off). */
    @Transactional
    public void returnToPerformer(long id, String reason) {
        int n = jdbc.sql("""
                UPDATE mat.work_order SET status = 'IN_PROGRESS', findings = coalesce(findings, '') || E'\\nReturned: ' || ?
                 WHERE id = ? AND status = 'AWAITING_SIGNOFF'""").params(reason == null ? "" : reason, id).update();
        requireOne(n, "Only work awaiting sign-off can be returned.");
    }

    private static void requireOne(int n, String message) {
        if (n != 1) {
            throw new BusinessRuleException(message);
        }
    }

    private static String nz(Object o, String dflt) {
        return o == null || o.toString().isBlank() || "NA".equals(o.toString()) && !dflt.equals("NA") ? dflt : o.toString();
    }
}
