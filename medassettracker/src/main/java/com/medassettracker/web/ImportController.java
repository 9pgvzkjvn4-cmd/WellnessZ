package com.medassettracker.web;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.medassettracker.security.MatUser;
import com.medassettracker.service.ScheduleService;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.stereotype.Controller;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.ui.Model;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.servlet.mvc.support.RedirectAttributes;

import java.io.IOException;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

/**
 * Equipment import (E11-01): CSV upload, validation, fuzzy matching of free-text device names to the catalogue with
 * pg_trgm similarity, human confirmation of weak matches, then commit as assets with their maintenance schedules.
 */
@Controller
public class ImportController {

    public static final List<String> COLUMNS = List.of("asset_tag", "device_type", "site_code", "room_code", "manufacturer", "model",
            "serial_no", "purchase_date", "purchase_cost", "currency_code", "status");
    private static final double AUTO_ACCEPT = 0.6;
    private static final int MAX_ROWS = 5000;

    private final JdbcClient jdbc;
    private final ObjectMapper json;
    private final ScheduleService schedules;

    public ImportController(JdbcClient jdbc, ObjectMapper json, ScheduleService schedules) {
        this.jdbc = jdbc;
        this.json = json;
        this.schedules = schedules;
    }

    @GetMapping("/admin/import")
    @PreAuthorize("hasAuthority('PERM_ASSET_IMPORT')")
    public String index(Model model) {
        model.addAttribute("batches", jdbc.sql("""
                SELECT b.*, u.display_name AS created_by_name FROM mat.import_batch b LEFT JOIN mat.app_user u ON u.id = b.created_by
                 ORDER BY b.created_at DESC LIMIT 50""").query().listOfRows());
        model.addAttribute("columns", COLUMNS);
        return "admin/import";
    }

    @GetMapping("/admin/import/template.csv")
    @PreAuthorize("hasAuthority('PERM_ASSET_IMPORT')")
    public ResponseEntity<byte[]> template() {
        String csv = String.join(",", COLUMNS) + "\r\n"
                + ",Infusion pump,SITE-CODE,ROOM-CODE,Acme Medical,IP-200,SN123456,2023-05-01,4500,USD,IN_SERVICE\r\n";
        return ReportController.download("equipment-import-template.csv", "text/csv", csv.getBytes(StandardCharsets.UTF_8));
    }

    @PostMapping("/admin/import")
    @PreAuthorize("hasAuthority('PERM_ASSET_IMPORT')")
    @Transactional
    public String upload(@RequestParam("file") MultipartFile file, @AuthenticationPrincipal MatUser me, RedirectAttributes ra) throws IOException {
        if (file.isEmpty() || file.getOriginalFilename() == null || !file.getOriginalFilename().toLowerCase(Locale.ROOT).endsWith(".csv")) {
            throw new BusinessRuleException("Upload a .csv file (UTF-8). Download the template for the expected columns.");
        }
        List<List<String>> table = Csv.read(new String(file.getBytes(), StandardCharsets.UTF_8));
        if (table.size() < 2) {
            throw new BusinessRuleException("The file has no data rows.");
        }
        if (table.size() - 1 > MAX_ROWS) {
            throw new BusinessRuleException("At most " + MAX_ROWS + " rows per file.");
        }
        List<String> header = table.get(0).stream().map(h -> h.trim().toLowerCase(Locale.ROOT)).toList();
        for (String required : List.of("device_type", "site_code")) {
            if (!header.contains(required)) {
                throw new BusinessRuleException("Missing column: " + required);
            }
        }
        long batchId = jdbc.sql("""
                INSERT INTO mat.import_batch(tenant_id, kind, filename, created_by) VALUES (mat.current_tenant(), 'EQUIPMENT', ?, ?) RETURNING id""")
                .params(file.getOriginalFilename(), me.getUserId()).query(Long.class).single();

        Map<String, Long> sites = new HashMap<>();
        jdbc.sql("SELECT id, code FROM mat.site").query().listOfRows().forEach(r -> sites.put((String) r.get("code"), ((Number) r.get("id")).longValue()));
        Set<String> tags = new HashSet<>(jdbc.sql("SELECT asset_tag FROM mat.asset").query(String.class).list());
        Set<String> statuses = new HashSet<>(jdbc.sql("SELECT code FROM mat.asset_status WHERE NOT terminal").query(String.class).list());
        Set<String> seenTags = new HashSet<>();
        Set<String> seenSerials = new HashSet<>();
        int ok = 0;
        int bad = 0;
        for (int i = 1; i < table.size(); i++) {
            List<String> cells = table.get(i);
            Map<String, String> raw = new LinkedHashMap<>();
            for (int c = 0; c < header.size(); c++) {
                raw.put(header.get(c), c < cells.size() ? cells.get(c) : "");
            }
            List<String> errors = new ArrayList<>();
            String tag = raw.getOrDefault("asset_tag", "");
            if (!tag.isEmpty() && (tags.contains(tag) || !seenTags.add(tag))) {
                errors.add("Duplicate asset tag " + tag);
            }
            String serialKey = raw.getOrDefault("manufacturer", "") + "|" + raw.getOrDefault("serial_no", "");
            if (!raw.getOrDefault("serial_no", "").isEmpty() && !seenSerials.add(serialKey)) {
                errors.add("Serial number repeated in file");
            }
            if (!sites.containsKey(raw.getOrDefault("site_code", ""))) {
                errors.add("Unknown site code " + raw.get("site_code"));
            }
            String status = raw.getOrDefault("status", "");
            if (!status.isEmpty() && !statuses.contains(status)) {
                errors.add("Unknown status " + status);
            }
            if (!raw.getOrDefault("purchase_date", "").isEmpty()) {
                try {
                    LocalDate.parse(raw.get("purchase_date"));
                } catch (RuntimeException e) {
                    errors.add("purchase_date must be YYYY-MM-DD");
                }
            }
            if (!raw.getOrDefault("purchase_cost", "").isEmpty()) {
                try {
                    new BigDecimal(raw.get("purchase_cost"));
                } catch (NumberFormatException e) {
                    errors.add("purchase_cost must be a number");
                }
            }
            Optional<Map<String, Object>> match = match(raw.getOrDefault("device_type", ""));
            String code = match.map(m -> (String) m.get("code")).orElse(null);
            BigDecimal conf = match.map(m -> new BigDecimal(m.get("score").toString())).orElse(null);
            if (code == null) {
                errors.add("No catalogue match for '" + raw.get("device_type") + "'");
            }
            if (errors.isEmpty()) {
                ok++;
            } else {
                bad++;
            }
            jdbc.sql("""
                    INSERT INTO mat.import_row(tenant_id, batch_id, row_no, raw, matched_device_type_code, match_confidence, confirmed, errors)
                    VALUES (mat.current_tenant(), ?, ?, CAST(? AS jsonb), ?, ?, ?, ?)""")
                    .params(batchId, i, toJson(raw), code, conf, conf != null && conf.doubleValue() >= AUTO_ACCEPT, errors.toArray(String[]::new))
                    .update();
        }
        jdbc.sql("UPDATE mat.import_batch SET total_rows = ?, ok_rows = ?, error_rows = ? WHERE id = ?").params(ok + bad, ok, bad, batchId).update();
        ra.addFlashAttribute("message", "File validated: " + ok + " rows ready, " + bad + " with errors. Review the matches, then commit.");
        return "redirect:/admin/import/" + batchId;
    }

    /** Exact code, then exact name, then best trigram similarity over name and synonyms. */
    Optional<Map<String, Object>> match(String text) {
        String t = text == null ? "" : text.trim();
        if (t.isEmpty()) {
            return Optional.empty();
        }
        return jdbc.sql("""
                SELECT code, name, score FROM (
                  SELECT dt.code, dt.name,
                         CASE WHEN upper(dt.code) = upper(:t) OR lower(dt.name) = lower(:t) THEN 1.0
                              ELSE greatest(public.similarity(lower(dt.name), lower(:t)),
                                            coalesce((SELECT max(public.similarity(lower(s), lower(:t))) FROM unnest(string_to_array(dt.synonyms, ',')) s), 0)) END AS score
                    FROM mat.device_type dt) x
                 WHERE score >= 0.3 ORDER BY score DESC, name LIMIT 1""").param("t", t).query().listOfRows().stream().findFirst();
    }

    @GetMapping("/admin/import/{id}")
    @PreAuthorize("hasAuthority('PERM_ASSET_IMPORT')")
    public String batch(@PathVariable long id, Model model) {
        model.addAttribute("b", jdbc.sql("SELECT * FROM mat.import_batch WHERE id = ?").param(id).query().singleRow());
        model.addAttribute("rows", jdbc.sql("""
                SELECT r.id, r.row_no, r.raw->>'asset_tag' AS asset_tag, r.raw->>'device_type' AS device_text, r.raw->>'site_code' AS site_code,
                       r.raw->>'serial_no' AS serial_no, r.matched_device_type_code, dt.name AS matched_name, r.match_confidence, r.confirmed,
                       array_to_string(r.errors, '; ') AS errors, r.created_entity_id
                  FROM mat.import_row r LEFT JOIN mat.device_type dt ON dt.code = r.matched_device_type_code
                 WHERE r.batch_id = ? ORDER BY r.row_no""").param(id).query().listOfRows());
        model.addAttribute("types", jdbc.sql("SELECT code, name FROM mat.device_type ORDER BY name").query().listOfRows());
        return "admin/import-batch";
    }

    @PostMapping("/admin/import/{id}/confirm")
    @PreAuthorize("hasAuthority('PERM_ASSET_IMPORT')")
    @Transactional
    public String confirm(@PathVariable long id, @RequestParam Map<String, String> form, RedirectAttributes ra) {
        int n = 0;
        for (Map.Entry<String, String> e : form.entrySet()) {
            if (e.getKey().startsWith("type_") && !e.getValue().isBlank()) {
                long rowId = Long.parseLong(e.getKey().substring(5));
                n += jdbc.sql("""
                        UPDATE mat.import_row SET matched_device_type_code = ?, confirmed = true,
                               errors = array(SELECT x FROM unnest(errors) x WHERE x NOT LIKE 'No catalogue match%')
                         WHERE id = ? AND batch_id = ? AND created_entity_id IS NULL""").params(e.getValue(), rowId, id).update();
            }
        }
        recount(id);
        ra.addFlashAttribute("message", n + " rows confirmed.");
        return "redirect:/admin/import/" + id;
    }

    @PostMapping("/admin/import/{id}/commit")
    @PreAuthorize("hasAuthority('PERM_ASSET_IMPORT')")
    @Transactional
    public String commit(@PathVariable long id, @AuthenticationPrincipal MatUser me, RedirectAttributes ra) {
        Map<String, Object> b = jdbc.sql("SELECT * FROM mat.import_batch WHERE id = ? FOR UPDATE").param(id).query().singleRow();
        if (!"VALIDATED".equals(b.get("status"))) {
            throw new BusinessRuleException("This batch was already committed or discarded.");
        }
        boolean live = "LIVE".equals(me.getTenantStatus());
        List<Map<String, Object>> rows = jdbc.sql("""
                SELECT r.id, r.raw::text AS raw, r.matched_device_type_code FROM mat.import_row r
                 WHERE r.batch_id = ? AND r.confirmed AND cardinality(r.errors) = 0 AND r.created_entity_id IS NULL ORDER BY r.row_no""")
                .param(id).query().listOfRows();
        int created = 0;
        for (Map<String, Object> r : rows) {
            Map<String, String> raw = fromJson((String) r.get("raw"));
            String code = (String) r.get("matched_device_type_code");
            jdbc.sql("""
                    INSERT INTO mat.tenant_device_type(tenant_id, device_type_code, selected_by) VALUES (mat.current_tenant(), ?, ?)
                    ON CONFLICT DO NOTHING""").params(code, me.getUserId()).update();
            String tag = raw.getOrDefault("asset_tag", "");
            if (tag.isEmpty()) {
                tag = jdbc.sql("SELECT mat.next_number(?)").param(me.getTenantCode()).query(String.class).single();
            }
            Long siteId = jdbc.sql("SELECT id FROM mat.site WHERE code = ?").param(raw.get("site_code")).query(Long.class).single();
            Long roomId = raw.getOrDefault("room_code", "").isEmpty() ? null
                    : jdbc.sql("SELECT id FROM mat.room WHERE site_id = ? AND code = ?").params(siteId, raw.get("room_code")).query(Long.class)
                    .optional().orElse(null);
            long assetId = jdbc.sql("""
                    INSERT INTO mat.asset(tenant_id, asset_tag, device_type_code, site_id, room_id, status, manufacturer, model, serial_no,
                                          purchase_date, purchase_cost, currency_code, created_by)
                    VALUES (mat.current_tenant(), ?, ?, ?, ?, ?, ?, ?, ?, CAST(? AS date), CAST(? AS numeric), ?, ?) RETURNING id""")
                    .params(tag, code, siteId, roomId, blankTo(raw.get("status"), "IN_SERVICE"), blank(raw.get("manufacturer")),
                            blank(raw.get("model")), blank(raw.get("serial_no")), blank(raw.get("purchase_date")), blank(raw.get("purchase_cost")),
                            blank(raw.get("currency_code")), me.getUserId())
                    .query(Long.class).single();
            jdbc.sql("UPDATE mat.import_row SET created_entity_id = ? WHERE id = ?").params(assetId, r.get("id")).update();
            if (live) {
                schedules.createSchedules(assetId);
            }
            created++;
        }
        jdbc.sql("UPDATE mat.import_batch SET status = 'COMMITTED', committed_at = now() WHERE id = ?").param(id).update();
        ra.addFlashAttribute("message", created + " assets created." + (live ? " Maintenance schedules were generated."
                : " Maintenance schedules are generated at go-live."));
        return "redirect:/admin/import/" + id;
    }

    @PostMapping("/admin/import/{id}/discard")
    @PreAuthorize("hasAuthority('PERM_ASSET_IMPORT')")
    public String discard(@PathVariable long id, RedirectAttributes ra) {
        jdbc.sql("UPDATE mat.import_batch SET status = 'DISCARDED' WHERE id = ? AND status = 'VALIDATED'").param(id).update();
        ra.addFlashAttribute("message", "Batch discarded.");
        return "redirect:/admin/import";
    }

    private void recount(long id) {
        jdbc.sql("""
                UPDATE mat.import_batch b SET
                  ok_rows = (SELECT count(*) FROM mat.import_row r WHERE r.batch_id = b.id AND cardinality(r.errors) = 0),
                  error_rows = (SELECT count(*) FROM mat.import_row r WHERE r.batch_id = b.id AND cardinality(r.errors) > 0)
                 WHERE b.id = ?""").param(id).update();
    }

    private String toJson(Map<String, String> m) {
        try {
            return json.writeValueAsString(m);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException(e);
        }
    }

    @SuppressWarnings("unchecked")
    private Map<String, String> fromJson(String s) {
        try {
            return json.readValue(s, Map.class);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException(e);
        }
    }

    private static String blank(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }

    private static String blankTo(String s, String dflt) {
        return s == null || s.isBlank() ? dflt : s.trim();
    }
}
