package com.medassettracker.service;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

import java.sql.Array;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Lifecycle tabs and fields as configured by the tenant (E09): enabled tabs, the effective rule of each field
 * (device-type rule over tenant rule over catalogue default) and tenant custom fields.
 */
@Service
public class FieldService {

    public record Field(String code, String tabCode, String name, String type, String storage, String column,
                        List<String> listValues, String lookup, String rule, boolean locked, boolean custom) {
        public boolean hidden() { return "HIDDEN".equals(rule); }
        public boolean mandatory() { return "MANDATORY".equals(rule); }
        public boolean derived() { return "DERIVED".equals(storage); }
        public String labelKey() { return "field." + code; }
    }

    public record Tab(String code, String name, String labelKey, List<Field> fields) {
    }

    private final JdbcClient jdbc;

    public FieldService(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    /** Tabs enabled for the current tenant with their visible fields, for an asset of the given device type. */
    public List<Tab> tabs(String deviceTypeCode) {
        List<Map<String, Object>> tabRows = jdbc.sql("""
                SELECT t.code, t.name, t.label_key FROM mat.lifecycle_tab t
                  LEFT JOIN mat.tenant_tab tt ON tt.tab_code = t.code
                 WHERE t.always_on OR coalesce(tt.enabled, true)
                 ORDER BY t.sort_order""").query().listOfRows();
        List<Map<String, Object>> fieldRows = jdbc.sql("""
                SELECT f.code, f.tab_code, f.name, f.field_type, f.storage, f.column_name, f.list_values, f.lookup, f.system_locked,
                       coalesce((SELECT r.rule FROM mat.field_rule r WHERE r.field_code = f.code AND r.device_type_code = :dt),
                                (SELECT r.rule FROM mat.field_rule r WHERE r.field_code = f.code AND r.device_type_code IS NULL),
                                f.default_rule) AS rule, false AS custom, f.sort_order
                  FROM mat.tab_field f
                UNION ALL
                SELECT c.code, c.tab_code, c.label, c.field_type, 'ATTRIBUTE', NULL, c.list_values, NULL, false, c.rule, true, 1000 + c.sort_order
                  FROM mat.custom_field_def c WHERE c.active
                 ORDER BY sort_order""").param("dt", deviceTypeCode).query().listOfRows();
        Map<String, List<Field>> byTab = new LinkedHashMap<>();
        for (Map<String, Object> f : fieldRows) {
            Field field = new Field((String) f.get("code"), (String) f.get("tab_code"), (String) f.get("name"),
                    (String) f.get("field_type"), (String) f.get("storage"), (String) f.get("column_name"),
                    strings(f.get("list_values")), (String) f.get("lookup"), (String) f.get("rule"),
                    Boolean.TRUE.equals(f.get("system_locked")), Boolean.TRUE.equals(f.get("custom")));
            if (!field.hidden()) {
                byTab.computeIfAbsent(field.tabCode(), k -> new ArrayList<>()).add(field);
            }
        }
        List<Tab> tabs = new ArrayList<>();
        for (Map<String, Object> t : tabRows) {
            String code = (String) t.get("code");
            tabs.add(new Tab(code, (String) t.get("name"), (String) t.get("label_key"), byTab.getOrDefault(code, List.of())));
        }
        return tabs;
    }

    /** All editable (non-derived) fields across enabled tabs. */
    public List<Field> editableFields(String deviceTypeCode) {
        List<Field> out = new ArrayList<>();
        for (Tab t : tabs(deviceTypeCode)) {
            for (Field f : t.fields()) {
                if (!f.derived()) {
                    out.add(f);
                }
            }
        }
        return out;
    }

    static List<String> strings(Object o) {
        if (o instanceof Array a) {
            try {
                return List.of((String[]) a.getArray());
            } catch (SQLException e) {
                return List.of();
            }
        }
        return List.of();
    }
}
