package com.medassettracker.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.medassettracker.security.MatUser;
import com.medassettracker.web.BusinessRuleException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Equipment register (E09, E10): create and edit driven by field rules, status changes, moves and transfers, scan lookup. */
@Service
public class AssetService {

    private static final Pattern GS1_DI = Pattern.compile("\\(01\\)(\\d{14})");
    private static final Pattern GS1_PLAIN = Pattern.compile("^01(\\d{14})");

    private final JdbcClient jdbc;
    private final FieldService fields;
    private final ScheduleService schedules;
    private final ObjectMapper json;

    public AssetService(JdbcClient jdbc, FieldService fields, ScheduleService schedules, ObjectMapper json) {
        this.jdbc = jdbc;
        this.fields = fields;
        this.schedules = schedules;
        this.json = json;
    }

    public Optional<Map<String, Object>> find(long id) {
        return jdbc.sql("""
                SELECT a.*, dt.name AS device_type_name, dt.capability_code, dt.electrical_class AS dt_electrical_class,
                       dt.applied_part AS dt_applied_part, dt.data_bearing, dt.risk_score AS dt_risk_score,
                       dt.expected_life_years AS dt_life, s.code AS site_code, s.name AS site_name, s.currency_code AS site_currency,
                       r.code AS room_code, r.name AS room_name, cu.display_name AS custodian_name, a.attributes::text AS attributes_json
                  FROM mat.asset a JOIN mat.device_type dt ON dt.code = a.device_type_code JOIN mat.site s ON s.id = a.site_id
                  LEFT JOIN mat.room r ON r.id = a.room_id LEFT JOIN mat.app_user cu ON cu.id = a.custodian_user_id
                 WHERE a.id = ?""").param(id).query().listOfRows().stream().findFirst();
    }

    @SuppressWarnings("unchecked")
    public Map<String, Object> attributes(Map<String, Object> asset) {
        try {
            Object raw = asset.get("attributes_json");
            return raw == null ? new HashMap<>() : json.readValue(raw.toString(), Map.class);
        } catch (Exception e) {
            return new HashMap<>();
        }
    }

    /** Field values for display/edit: columns and attributes keyed by field code. */
    public Map<String, Object> values(Map<String, Object> asset) {
        Map<String, Object> out = new HashMap<>(attributes(asset));
        for (FieldService.Field f : fields.editableFields((String) asset.get("device_type_code"))) {
            if ("COLUMN".equals(f.storage())) {
                out.put(f.code(), asset.get(f.column()));
            }
        }
        return out;
    }

    /** Create or update an asset from submitted form values; enforces mandatory fields and value types. */
    @Transactional
    public long save(Long id, Map<String, String> form, MatUser me) {
        String deviceType = id == null ? trim(form.get("device_type")) : (String) find(id).orElseThrow().get("device_type_code");
        if (deviceType == null) {
            throw new BusinessRuleException("Device type is required.");
        }
        List<FieldService.Field> editable = fields.editableFields(deviceType);
        Map<String, Object> columns = new HashMap<>();
        Map<String, Object> attrs = id == null ? new HashMap<>() : attributes(find(id).orElseThrow());
        List<String> errors = new ArrayList<>();
        for (FieldService.Field f : editable) {
            if (id != null && f.locked()) {
                continue;
            }
            String raw = trim(form.get(f.code()));
            if (raw == null && "BOOLEAN".equals(f.type())) {
                raw = "false";
            }
            if (raw == null && f.mandatory() && !(id == null && "asset_tag".equals(f.code()))) {
                errors.add(f.name() + " is required");
                continue;
            }
            Object value;
            try {
                value = convert(f, raw);
            } catch (RuntimeException e) {
                errors.add(f.name() + ": " + e.getMessage());
                continue;
            }
            if ("COLUMN".equals(f.storage())) {
                columns.put(f.column(), value);
            } else if (value == null) {
                attrs.remove(f.code());
            } else {
                attrs.put(f.code(), value);
            }
        }
        if (!errors.isEmpty()) {
            throw new BusinessRuleException(String.join("; ", errors));
        }
        columns.remove("device_type_code");
        String attrsJson;
        try {
            attrsJson = json.writeValueAsString(attrs);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
        if (id == null) {
            if (columns.get("site_id") == null) {
                throw new BusinessRuleException("Site is required.");
            }
            String tag = (String) columns.remove("asset_tag");
            if (tag == null) {
                tag = jdbc.sql("SELECT mat.next_number(?)").param(me.getTenantCode()).query(String.class).single();
            }
            long newId = jdbc.sql("""
                    INSERT INTO mat.asset(tenant_id, asset_tag, device_type_code, site_id, status, attributes, created_by)
                    VALUES (mat.current_tenant(), ?, ?, ?, ?, CAST(? AS jsonb), ?) RETURNING id""")
                    .params(tag, deviceType, columns.remove("site_id"), form.getOrDefault("status", "IN_STOCK"), attrsJson, me.getUserId())
                    .query(Long.class).single();
            updateColumns(newId, columns);
            schedules.createSchedules(newId);
            return newId;
        }
        columns.remove("asset_tag");
        columns.remove("site_id");
        columns.put("attributes", new JsonbValue(attrsJson));
        updateColumns(id, columns);
        return id;
    }

    private void updateColumns(long id, Map<String, Object> columns) {
        if (columns.isEmpty()) {
            return;
        }
        StringBuilder sql = new StringBuilder("UPDATE mat.asset SET ");
        List<Object> params = new ArrayList<>();
        for (Map.Entry<String, Object> e : columns.entrySet()) {
            // column names come from the tab_field catalogue (checked against information_schema by S1-41), never from input
            if (!e.getKey().matches("[a-z_]{2,40}")) {
                throw new IllegalArgumentException("bad column");
            }
            sql.append(params.isEmpty() ? "" : ", ").append(e.getKey());
            if (e.getValue() instanceof JsonbValue j) {
                sql.append(" = CAST(? AS jsonb)");
                params.add(j.json());
            } else {
                sql.append(" = ?");
                params.add(e.getValue());
            }
        }
        params.add(id);
        jdbc.sql(sql + " WHERE id = ?").params(params).update();
    }

    record JsonbValue(String json) {
    }

    static Object convert(FieldService.Field f, String raw) {
        if (raw == null) {
            return null;
        }
        return switch (f.type()) {
            case "NUMBER" -> {
                try {
                    BigDecimal n = new BigDecimal(raw);
                    yield f.column() != null && (f.column().endsWith("_id") || f.column().equals("risk_score")
                            || f.column().equals("expected_life_years")) ? n.intValueExact() : n;
                } catch (NumberFormatException | ArithmeticException e) {
                    throw new IllegalArgumentException("must be a number");
                }
            }
            case "DATE" -> {
                try {
                    yield LocalDate.parse(raw);
                } catch (RuntimeException e) {
                    throw new IllegalArgumentException("must be a date (yyyy-mm-dd)");
                }
            }
            case "BOOLEAN" -> Boolean.parseBoolean(raw) || "on".equals(raw);
            case "LIST" -> {
                if (!f.listValues().isEmpty() && !f.listValues().contains(raw)) {
                    throw new IllegalArgumentException("not an allowed value");
                }
                yield raw;
            }
            case "LOOKUP" -> {
                if ("DEVICE_TYPE".equals(f.lookup())) {
                    yield raw;
                }
                try {
                    yield Long.parseLong(raw);
                } catch (NumberFormatException e) {
                    throw new IllegalArgumentException("invalid selection");
                }
            }
            default -> raw.length() > 500 ? raw.substring(0, 500) : raw;
        };
    }

    /** Status change through the database transition table; the reason is recorded in the status history (E09-06). */
    @Transactional
    public void changeStatus(long id, String toStatus, String reason) {
        if (reason == null || reason.isBlank()) {
            throw new BusinessRuleException("A reason is required for a status change.");
        }
        jdbc.sql("SELECT set_config('mat.status_reason', ?, true)").param(reason.trim()).query().singleRow();
        int n = jdbc.sql("UPDATE mat.asset SET status = ? WHERE id = ?").params(toStatus, id).update();
        if (n == 0) {
            throw new BusinessRuleException("Asset not found.");
        }
    }

    public List<String> allowedTransitions(String from) {
        return jdbc.sql("SELECT to_status FROM mat.asset_status_transition WHERE from_status = ? ORDER BY to_status")
                .param(from).query(String.class).list();
    }

    /**
     * Room moves inside a site complete at once; site transfers wait for approval by someone with TRANSFER_APPROVE
     * who is not the requester (E10-04, DB constraint custody_sod_requester_not_approver).
     */
    @Transactional
    public String move(long assetId, long toSite, Long toRoom, String note, boolean scanned, MatUser me) {
        Map<String, Object> a = find(assetId).orElseThrow();
        long fromSite = ((Number) a.get("site_id")).longValue();
        boolean sameSite = fromSite == toSite;
        jdbc.sql("""
                INSERT INTO mat.custody_move(tenant_id, asset_id, move_type, from_site_id, from_room_id, to_site_id, to_room_id, status,
                                             confirmed_by_scan, note, requested_by)
                VALUES (mat.current_tenant(), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""")
                .params(assetId, sameSite ? "ROOM_MOVE" : "SITE_TRANSFER", fromSite, a.get("room_id"), toSite, toRoom,
                        sameSite ? "COMPLETED" : "PENDING_APPROVAL", scanned, note, me.getUserId()).update();
        if (sameSite) {
            jdbc.sql("UPDATE mat.asset SET room_id = ? WHERE id = ?").params(toRoom, assetId).update();
            return "MOVED";
        }
        return "PENDING";
    }

    @Transactional
    public void decideTransfer(long moveId, boolean approve, MatUser me) {
        Map<String, Object> m = jdbc.sql("SELECT * FROM mat.custody_move WHERE id = ? AND status = 'PENDING_APPROVAL' FOR UPDATE")
                .param(moveId).query().listOfRows().stream().findFirst()
                .orElseThrow(() -> new BusinessRuleException("Transfer is not pending."));
        jdbc.sql("UPDATE mat.custody_move SET status = ?, approved_by = ?, approved_at = now() WHERE id = ?")
                .params(approve ? "COMPLETED" : "REJECTED", me.getUserId(), moveId).update();
        if (approve) {
            long assetId = ((Number) m.get("asset_id")).longValue();
            jdbc.sql("UPDATE mat.asset SET site_id = ?, room_id = ? WHERE id = ?")
                    .params(m.get("to_site_id"), m.get("to_room_id"), assetId).update();
            jdbc.sql("UPDATE mat.maintenance_schedule SET site_id = ? WHERE asset_id = ?").params(m.get("to_site_id"), assetId).update();
            jdbc.sql("UPDATE mat.work_order SET site_id = ? WHERE asset_id = ? AND status NOT IN ('CLOSED', 'CANCELLED')")
                    .params(m.get("to_site_id"), assetId).update();
        }
    }

    /**
     * Resolve a scanned or typed code (E10-01, E09-03): our QR URL/token, asset tag, serial number,
     * or a GS1 UDI string ((01) device identifier, optionally (21) serial).
     */
    public Optional<Long> resolve(String code) {
        if (code == null || code.isBlank()) {
            return Optional.empty();
        }
        String c = code.trim();
        Matcher token = Pattern.compile("/s/([0-9a-fA-F-]{36})").matcher(c);
        if (token.find() || c.matches("[0-9a-fA-F-]{36}")) {
            String t = token.find(0) ? token.group(1) : c;
            Optional<Long> byToken = jdbc.sql("SELECT id FROM mat.asset WHERE qr_token = CAST(? AS uuid)").param(t)
                    .query(Long.class).optional();
            if (byToken.isPresent()) {
                return byToken;
            }
        }
        Optional<Long> byTag = jdbc.sql("SELECT id FROM mat.asset WHERE upper(asset_tag) = upper(?) OR serial_no = ? LIMIT 1")
                .params(c, c).query(Long.class).optional();
        if (byTag.isPresent()) {
            return byTag;
        }
        Matcher di = GS1_DI.matcher(c);
        Matcher plain = GS1_PLAIN.matcher(c.replace("\u001d", ""));
        String udiDi = di.find() ? di.group(1) : plain.find() ? plain.group(1) : null;
        if (udiDi != null) {
            String serial = null;
            Matcher s = Pattern.compile("\\(21\\)([^(]+)").matcher(c);
            if (s.find()) {
                serial = s.group(1).trim();
            }
            return jdbc.sql("""
                    SELECT id FROM mat.asset WHERE udi_di = ? AND (CAST(? AS text) IS NULL OR udi_serial = ? OR serial_no = ?)
                     ORDER BY id LIMIT 1""").params(udiDi, serial, serial, serial).query(Long.class).optional();
        }
        return Optional.empty();
    }

    private static String trim(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }
}
