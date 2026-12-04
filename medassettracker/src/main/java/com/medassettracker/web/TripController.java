package com.medassettracker.web;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.medassettracker.security.MatUser;
import com.medassettracker.service.WorkOrderService;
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
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.mvc.support.RedirectAttributes;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.springframework.http.HttpStatus.NOT_FOUND;

/**
 * Field trips to remote sites (E14): plan the trip, download the offline work pack (JSON) before leaving, upload the
 * results on return. Results are applied only if the work order did not change meanwhile; otherwise a conflict is
 * recorded for a supervisor - nothing is silently overwritten.
 */
@Controller
public class TripController {

    private final JdbcClient jdbc;
    private final ObjectMapper json;
    private final WorkOrderService workOrders;

    public TripController(JdbcClient jdbc, ObjectMapper json, WorkOrderService workOrders) {
        this.jdbc = jdbc;
        this.json = json;
        this.workOrders = workOrders;
    }

    @GetMapping("/trips")
    @PreAuthorize("hasAuthority('PERM_TRIP_MANAGE') or hasAuthority('PERM_WO_EXECUTE')")
    public String list(Model model) {
        model.addAttribute("rows", jdbc.sql("""
                SELECT t.*, u.display_name AS lead_name,
                       (SELECT string_agg(s.code, ', ' ORDER BY s.code) FROM mat.site s WHERE s.id = ANY (t.site_ids)) AS site_codes,
                       (SELECT count(*) FROM mat.trip_work_order x WHERE x.trip_id = t.id) AS work_orders
                  FROM mat.field_trip t LEFT JOIN mat.app_user u ON u.id = t.lead_user_id ORDER BY t.window_start DESC""").query().listOfRows());
        model.addAttribute("sites", jdbc.sql("SELECT id, code, name, site_type FROM mat.site ORDER BY (site_type IN ('REMOTE','MOBILE','OFFSHORE')) DESC, code")
                .query().listOfRows());
        model.addAttribute("users", jdbc.sql("""
                SELECT DISTINCT u.id, u.display_name FROM mat.app_user u JOIN mat.user_role r ON r.user_id = u.id
                 WHERE r.role_code IN ('BIOMED_TECHNICIAN', 'BIOMED_ENGINEER', 'BIOMED_HEAD') AND u.status = 'ACTIVE' ORDER BY u.display_name""")
                .query().listOfRows());
        return "trips/list";
    }

    @PostMapping("/trips")
    @PreAuthorize("hasAuthority('PERM_TRIP_MANAGE')")
    @Transactional
    public String create(@RequestParam String name, @RequestParam List<Long> sites, @RequestParam LocalDate from, @RequestParam LocalDate to,
                         @RequestParam(required = false) Long lead, @RequestParam(required = false) String kit,
                         @RequestParam(required = false) String notes, @AuthenticationPrincipal MatUser me, RedirectAttributes ra) {
        if (to.isBefore(from)) {
            throw new BusinessRuleException("The trip must end on or after its start date.");
        }
        List<String> kitList = kit == null ? List.of() : kit.lines().map(String::trim).filter(s -> !s.isEmpty()).toList();
        String code = jdbc.sql("SELECT mat.next_number('TRIP')").query(String.class).single();
        long id = jdbc.sql("""
                INSERT INTO mat.field_trip(tenant_id, trip_code, name, site_ids, window_start, window_end, lead_user_id, kit_list, travel_notes, created_by)
                VALUES (mat.current_tenant(), ?, ?, ?, ?, ?, ?, CAST(? AS jsonb), ?, ?) RETURNING id""")
                .params(code, name.trim(), sites.toArray(Long[]::new), from, to, lead, toJson(kitList), AssetController.blank(notes), me.getUserId())
                .query(Long.class).single();
        int n = addWork(id, sites, to);
        ra.addFlashAttribute("message", "Trip " + code + " planned with " + n + " work orders due by " + to + ".");
        return "redirect:/trips/" + id;
    }

    private int addWork(long tripId, List<Long> sites, LocalDate until) {
        return jdbc.sql("""
                INSERT INTO mat.trip_work_order(trip_id, work_order_id, tenant_id)
                SELECT ?, w.id, w.tenant_id FROM mat.work_order w
                 WHERE w.site_id = ANY (?) AND w.status IN ('OPEN', 'ASSIGNED', 'IN_PROGRESS') AND (w.due_date IS NULL OR w.due_date <= ?)
                ON CONFLICT DO NOTHING""").params(tripId, sites.toArray(Long[]::new), until.plusDays(30)).update();
    }

    private Map<String, Object> trip(long id) {
        return jdbc.sql("""
                SELECT t.*, u.display_name AS lead_name, t.kit_list::text AS kit_text,
                       (SELECT string_agg(s.code || ' ' || s.name, ', ' ORDER BY s.code) FROM mat.site s WHERE s.id = ANY (t.site_ids)) AS site_names
                  FROM mat.field_trip t LEFT JOIN mat.app_user u ON u.id = t.lead_user_id WHERE t.id = ?""").param(id).query().listOfRows()
                .stream().findFirst().orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
    }

    @GetMapping("/trips/{id}")
    @PreAuthorize("hasAuthority('PERM_TRIP_MANAGE') or hasAuthority('PERM_WO_EXECUTE')")
    public String detail(@PathVariable long id, Model model) {
        Map<String, Object> t = trip(id);
        model.addAttribute("t", t);
        try {
            model.addAttribute("kit", json.readValue((String) t.get("kit_text"), List.class));
        } catch (IOException e) {
            model.addAttribute("kit", List.of());
        }
        model.addAttribute("wos", jdbc.sql("""
                SELECT w.id, w.wo_number, w.kind, w.status, w.due_date, w.title, a.asset_tag, s.code AS site_code, u.display_name AS assignee
                  FROM mat.trip_work_order x JOIN mat.work_order w ON w.id = x.work_order_id JOIN mat.asset a ON a.id = w.asset_id
                  JOIN mat.site s ON s.id = w.site_id LEFT JOIN mat.app_user u ON u.id = w.assigned_to
                 WHERE x.trip_id = ? ORDER BY s.code, w.due_date""").param(id).query().listOfRows());
        model.addAttribute("batches", jdbc.sql("""
                SELECT b.*, u.display_name AS user_name FROM mat.sync_batch b JOIN mat.app_user u ON u.id = b.user_id
                 WHERE b.trip_id = ? ORDER BY b.received_at DESC""").param(id).query().listOfRows());
        model.addAttribute("conflicts", jdbc.sql("""
                SELECT c.id, c.entity, c.entity_id, c.client_version, c.server_version, c.status, w.wo_number
                  FROM mat.sync_conflict c JOIN mat.sync_batch b ON b.id = c.batch_id LEFT JOIN mat.work_order w ON w.id = c.entity_id
                 WHERE b.trip_id = ? ORDER BY c.id""").param(id).query().listOfRows());
        return "trips/detail";
    }

    @PostMapping("/trips/{id}/status")
    @PreAuthorize("hasAuthority('PERM_TRIP_MANAGE')")
    public String status(@PathVariable long id, @RequestParam String status, @RequestParam(required = false) String report, RedirectAttributes ra) {
        Map<String, String> allowed = Map.of("IN_PROGRESS", "PLANNED", "RETURNED", "IN_PROGRESS", "CLOSED", "RETURNED");
        if (!allowed.containsKey(status)) {
            throw new BusinessRuleException("Unsupported status.");
        }
        if ("CLOSED".equals(status) && (report == null || report.isBlank())) {
            throw new BusinessRuleException("A trip report is required to close the trip.");
        }
        int n = jdbc.sql("UPDATE mat.field_trip SET status = ?, report = coalesce(?, report) WHERE id = ? AND status = ?")
                .params(status, AssetController.blank(report), id, allowed.get(status)).update();
        if (n == 0) {
            throw new BusinessRuleException("The trip is not in the expected status.");
        }
        ra.addFlashAttribute("message", "Trip status: " + status);
        return "redirect:/trips/" + id;
    }

    @PostMapping("/trips/{id}/refresh")
    @PreAuthorize("hasAuthority('PERM_TRIP_MANAGE')")
    @SuppressWarnings("unchecked")
    public String refresh(@PathVariable long id, RedirectAttributes ra) {
        Map<String, Object> t = trip(id);
        List<Long> sites = new ArrayList<>();
        Object arr = t.get("site_ids");
        try {
            for (Object o : (Object[]) ((java.sql.Array) arr).getArray()) {
                sites.add(((Number) o).longValue());
            }
        } catch (java.sql.SQLException e) {
            throw new IllegalStateException(e);
        }
        int n = addWork(id, sites, ((java.sql.Date) t.get("window_end")).toLocalDate());
        ra.addFlashAttribute("message", n + " work orders added.");
        return "redirect:/trips/" + id;
    }

    /** Offline work pack: work orders with asset, checklist items and the server version of each work order. */
    @GetMapping("/trips/{id}/pack.json")
    @PreAuthorize("hasAuthority('PERM_TRIP_MANAGE') or hasAuthority('PERM_WO_EXECUTE')")
    public ResponseEntity<byte[]> pack(@PathVariable long id) throws IOException {
        Map<String, Object> t = trip(id);
        List<Map<String, Object>> items = new ArrayList<>();
        for (Map<String, Object> w : jdbc.sql("""
                SELECT w.id, w.wo_number, w.version, w.kind, w.status, w.priority, w.title, w.due_date, w.checklist_template_id, w.asset_id,
                       a.asset_tag, a.serial_no, a.manufacturer, a.model, dt.name AS device_type, s.code AS site_code, r.code AS room_code
                  FROM mat.trip_work_order x JOIN mat.work_order w ON w.id = x.work_order_id JOIN mat.asset a ON a.id = w.asset_id
                  JOIN mat.device_type dt ON dt.code = a.device_type_code JOIN mat.site s ON s.id = w.site_id LEFT JOIN mat.room r ON r.id = a.room_id
                 WHERE x.trip_id = ? AND w.status IN ('OPEN', 'ASSIGNED', 'IN_PROGRESS') ORDER BY s.code, w.due_date""").param(id).query().listOfRows()) {
            Map<String, Object> item = new LinkedHashMap<>(w);
            Long tpl = workOrders.find(((Number) w.get("id")).longValue()).flatMap(workOrders::checklistFor).orElse(null);
            item.put("checklist", tpl == null ? List.of() : jdbc.sql("""
                    SELECT id, seq, item_type, label, unit, min_value, max_value, required, guidance FROM mat.checklist_item WHERE template_id = ? ORDER BY seq""")
                    .param(tpl).query().listOfRows());
            items.add(item);
        }
        Map<String, Object> pack = new LinkedHashMap<>();
        pack.put("format", "medassettracker-trip-pack/1");
        pack.put("trip", t.get("trip_code"));
        pack.put("name", t.get("name"));
        pack.put("generatedAt", java.time.OffsetDateTime.now().toString());
        pack.put("workOrders", items);
        pack.put("resultTemplate", Map.of("trip", t.get("trip_code"), "device", "tablet-01", "results", List.of(Map.of(
                "workOrderId", 0, "version", 0, "readings", Map.of("item_<checklistItemId>", "PASS | FAIL | NA | number"),
                "labourMinutes", 30, "findings", "text", "complete", true))));
        return ReportController.download(t.get("trip_code") + "-pack.json", "application/json",
                json.writerWithDefaultPrettyPrinter().writeValueAsBytes(pack));
    }

    /** Upload of results recorded offline. */
    @PostMapping("/trips/{id}/sync")
    @PreAuthorize("hasAuthority('PERM_WO_EXECUTE')")
    @Transactional
    public String sync(@PathVariable long id, @RequestParam("file") MultipartFile file, @AuthenticationPrincipal MatUser me, RedirectAttributes ra)
            throws IOException {
        trip(id);
        JsonNode root = json.readTree(new String(file.getBytes(), StandardCharsets.UTF_8));
        JsonNode results = root.path("results");
        if (!results.isArray()) {
            throw new BusinessRuleException("The file must contain a 'results' array (see resultTemplate in the work pack).");
        }
        long batch = jdbc.sql("""
                INSERT INTO mat.sync_batch(tenant_id, user_id, trip_id, device_label, items) VALUES (mat.current_tenant(), ?, ?, ?, ?) RETURNING id""")
                .params(me.getUserId(), id, root.path("device").asText(null), results.size()).query(Long.class).single();
        int applied = 0;
        int conflicts = 0;
        for (JsonNode r : results) {
            long woId = r.path("workOrderId").asLong();
            int clientVersion = r.path("version").asInt(-1);
            Map<String, Object> wo = jdbc.sql("""
                    SELECT w.id, w.version, w.status, row_to_json(w)::text AS data FROM mat.work_order w
                      JOIN mat.trip_work_order x ON x.work_order_id = w.id AND x.trip_id = ? WHERE w.id = ?""")
                    .params(id, woId).query().listOfRows().stream().findFirst().orElse(null);
            if (wo == null) {
                continue;
            }
            int serverVersion = ((Number) wo.get("version")).intValue();
            boolean open = List.of("OPEN", "ASSIGNED", "IN_PROGRESS").contains(wo.get("status"));
            if (serverVersion != clientVersion || !open) {
                jdbc.sql("""
                        INSERT INTO mat.sync_conflict(tenant_id, batch_id, entity, entity_id, client_version, server_version, client_data, server_data)
                        VALUES (mat.current_tenant(), ?, 'work_order', ?, ?, ?, CAST(? AS jsonb), CAST(? AS jsonb))""")
                        .params(batch, woId, clientVersion, serverVersion, r.toString(), wo.get("data")).update();
                conflicts++;
                continue;
            }
            apply(woId, r, me);
            applied++;
        }
        jdbc.sql("UPDATE mat.sync_batch SET applied = ?, conflicts = ? WHERE id = ?").params(applied, conflicts, batch).update();
        ra.addFlashAttribute("message", applied + " results applied, " + conflicts + " conflicts recorded for review.");
        return "redirect:/trips/" + id;
    }

    private void apply(long woId, JsonNode r, MatUser me) {
        workOrders.start(woId, null, me);
        Map<String, String> form = new HashMap<>();
        r.path("readings").fields().forEachRemaining(e -> form.put(e.getKey(), e.getValue().asText()));
        workOrders.saveReadings(woId, form, me);
        if (r.path("complete").asBoolean(false)) {
            workOrders.complete(woId, r.path("labourMinutes").asInt(0), r.path("findings").asText(null), me);
        }
    }

    @PostMapping("/trips/conflicts/{cid}")
    @PreAuthorize("hasAuthority('PERM_TRIP_MANAGE') or hasAuthority('PERM_WO_ASSIGN')")
    @Transactional
    public String resolve(@PathVariable long cid, @RequestParam String decision, @AuthenticationPrincipal MatUser me, RedirectAttributes ra)
            throws IOException {
        Map<String, Object> c = jdbc.sql("""
                SELECT c.*, c.client_data::text AS client_text, b.trip_id FROM mat.sync_conflict c JOIN mat.sync_batch b ON b.id = c.batch_id
                 WHERE c.id = ? AND c.status = 'OPEN'""").param(cid).query().listOfRows().stream().findFirst()
                .orElseThrow(() -> new BusinessRuleException("Conflict already resolved."));
        if ("client".equals(decision)) {
            apply(((Number) c.get("entity_id")).longValue(), json.readTree((String) c.get("client_text")), me);
        }
        jdbc.sql("UPDATE mat.sync_conflict SET status = ?, resolved_by = ?, resolved_at = now() WHERE id = ?")
                .params("client".equals(decision) ? "APPLIED_CLIENT" : "KEPT_SERVER", me.getUserId(), cid).update();
        ra.addFlashAttribute("message", "Conflict resolved.");
        return "redirect:/trips/" + c.get("trip_id");
    }

    private String toJson(Object o) {
        try {
            return json.writeValueAsString(o);
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }
}
