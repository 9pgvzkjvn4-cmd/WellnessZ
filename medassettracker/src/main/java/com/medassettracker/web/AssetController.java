package com.medassettracker.web;

import com.medassettracker.config.MatProperties;
import com.medassettracker.security.MatUser;
import com.medassettracker.service.AssetService;
import com.medassettracker.service.FieldService;
import com.medassettracker.service.QrService;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.stereotype.Controller;
import org.springframework.ui.Model;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.mvc.support.RedirectAttributes;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import static org.springframework.http.HttpStatus.NOT_FOUND;

/** Asset register screens: search, lifecycle tabs, create/edit, status, moves, labels and scanning. */
@Controller
public class AssetController {

    private static final int PAGE_SIZE = 50;
    private final JdbcClient jdbc;
    private final AssetService assets;
    private final FieldService fields;
    private final QrService qr;
    private final MatProperties props;

    public AssetController(JdbcClient jdbc, AssetService assets, FieldService fields, QrService qr, MatProperties props) {
        this.jdbc = jdbc;
        this.assets = assets;
        this.fields = fields;
        this.qr = qr;
        this.props = props;
    }

    @GetMapping("/assets")
    @PreAuthorize("hasAuthority('PERM_ASSET_VIEW')")
    public String list(@RequestParam(required = false) String q, @RequestParam(required = false) Long site,
                       @RequestParam(required = false) String status, @RequestParam(required = false) String capability,
                       @RequestParam(required = false) Integer page, Model model) {
        int p = Pages.page(page);
        String where = """
                WHERE (CAST(:q AS text) IS NULL
                       OR (a.asset_tag || ' ' || coalesce(a.serial_no, '') || ' ' || coalesce(a.model, '') || ' ' || coalesce(a.manufacturer, ''))
                          ILIKE '%' || :q || '%'
                       OR dt.name ILIKE '%' || :q || '%')
                  AND (CAST(:site AS bigint) IS NULL OR a.site_id = :site)
                  AND (CAST(:status AS text) IS NULL OR a.status = :status)
                  AND (CAST(:cap AS text) IS NULL OR dt.capability_code = :cap)""";
        String qq = blank(q);
        var count = jdbc.sql("SELECT count(*) FROM mat.asset a JOIN mat.device_type dt ON dt.code = a.device_type_code " + where)
                .param("q", qq).param("site", site).param("status", blank(status)).param("cap", blank(capability))
                .query(Long.class).single();
        model.addAttribute("rows", jdbc.sql("""
                SELECT a.id, a.asset_tag, a.status, a.manufacturer, a.model, a.serial_no, dt.name AS device_type_name,
                       s.code AS site_code, r.code AS room_code,
                       (SELECT min(ms.next_due_date) FROM mat.maintenance_schedule ms WHERE ms.asset_id = a.id AND ms.active) AS next_due
                  FROM mat.asset a JOIN mat.device_type dt ON dt.code = a.device_type_code JOIN mat.site s ON s.id = a.site_id
                  LEFT JOIN mat.room r ON r.id = a.room_id
                """ + where + " ORDER BY a.asset_tag LIMIT :lim OFFSET :off")
                .param("q", qq).param("site", site).param("status", blank(status)).param("cap", blank(capability))
                .param("lim", PAGE_SIZE).param("off", p * PAGE_SIZE).query().listOfRows());
        model.addAttribute("total", count);
        model.addAttribute("page", p);
        model.addAttribute("pages", (count + PAGE_SIZE - 1) / PAGE_SIZE);
        model.addAttribute("sites", sites());
        model.addAttribute("statuses", jdbc.sql("SELECT code FROM mat.asset_status ORDER BY sort_order").query(String.class).list());
        model.addAttribute("capabilities", jdbc.sql("""
                SELECT c.code, c.name FROM mat.clinical_capability c
                 WHERE EXISTS (SELECT 1 FROM mat.tenant_capability t WHERE t.capability_code = c.code) ORDER BY c.sort_order""")
                .query().listOfRows());
        model.addAttribute("q", q);
        model.addAttribute("site", site);
        model.addAttribute("status", status);
        model.addAttribute("capability", capability);
        return "assets/list";
    }

    @GetMapping("/assets/{id}")
    @PreAuthorize("hasAuthority('PERM_ASSET_VIEW')")
    public String detail(@PathVariable long id, @RequestParam(required = false) String tab, Model model) {
        Map<String, Object> a = assets.find(id).orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
        model.addAttribute("a", a);
        model.addAttribute("tabs", fields.tabs((String) a.get("device_type_code")));
        model.addAttribute("values", assets.values(a));
        model.addAttribute("activeTab", tab == null ? "IDENTITY" : tab);
        model.addAttribute("transitions", assets.allowedTransitions((String) a.get("status")));
        model.addAttribute("schedules", jdbc.sql("""
                SELECT id, kind, interval_value, interval_unit, source, source_ref, last_done_date, next_due_date,
                       (next_due_date < current_date) AS overdue
                  FROM mat.maintenance_schedule WHERE asset_id = ? AND active ORDER BY next_due_date""").param(id).query().listOfRows());
        model.addAttribute("workOrders", jdbc.sql("""
                SELECT w.id, w.wo_number, w.kind, w.status, w.result, w.due_date, w.completed_at, p.display_name AS performer,
                       sg.display_name AS signer
                  FROM mat.work_order w LEFT JOIN mat.app_user p ON p.id = w.performed_by LEFT JOIN mat.app_user sg ON sg.id = w.signed_off_by
                 WHERE w.asset_id = ? ORDER BY w.created_at DESC LIMIT 100""").param(id).query().listOfRows());
        model.addAttribute("history", jdbc.sql("""
                SELECT h.from_status, h.to_status, h.changed_at, h.reason, u.display_name
                  FROM mat.asset_status_history h LEFT JOIN mat.app_user u ON u.id = h.changed_by
                 WHERE h.asset_id = ? ORDER BY h.changed_at DESC""").param(id).query().listOfRows());
        model.addAttribute("moves", jdbc.sql("""
                SELECT m.id, m.move_type, m.status, m.requested_at, fs.code AS from_site, ts.code AS to_site, tr.code AS to_room,
                       u.display_name AS requested_by_name, m.requested_by, m.note
                  FROM mat.custody_move m LEFT JOIN mat.site fs ON fs.id = m.from_site_id JOIN mat.site ts ON ts.id = m.to_site_id
                  LEFT JOIN mat.room tr ON tr.id = m.to_room_id LEFT JOIN mat.app_user u ON u.id = m.requested_by
                 WHERE m.asset_id = ? ORDER BY m.requested_at DESC""").param(id).query().listOfRows());
        model.addAttribute("documents", jdbc.sql("""
                SELECT d.id, d.title, d.document_type_code, d.expiry_date, d.current_version FROM mat.document d
                 WHERE d.entity = 'ASSET' AND d.entity_id = ? AND d.status = 'ACTIVE' ORDER BY d.created_at DESC""").param(id).query().listOfRows());
        model.addAttribute("recalls", jdbc.sql("""
                SELECT r.id, r.reference, r.title, r.status AS recall_status, m.status, m.match_reason
                  FROM mat.recall_match m JOIN mat.recall r ON r.id = m.recall_id WHERE m.asset_id = ? ORDER BY r.issued_date DESC""")
                .param(id).query().listOfRows());
        model.addAttribute("disposals", jdbc.sql("""
                SELECT id, disposal_no, reason_code, status, requested_at FROM mat.disposal_request WHERE asset_id = ? ORDER BY id DESC""")
                .param(id).query().listOfRows());
        model.addAttribute("training", jdbc.sql("""
                SELECT trainee, trainer, trained_on, notes FROM mat.training_record WHERE asset_id = ? ORDER BY trained_on DESC""")
                .param(id).query().listOfRows());
        model.addAttribute("sites", sites());
        model.addAttribute("rooms", rooms());
        return "assets/detail";
    }

    @GetMapping("/assets/new")
    @PreAuthorize("hasAuthority('PERM_ASSET_EDIT')")
    public String create(@RequestParam(required = false) String deviceType, Model model) {
        model.addAttribute("deviceTypes", jdbc.sql("""
                SELECT d.code, d.name, d.capability_code FROM mat.device_type d
                  JOIN mat.tenant_device_type t ON t.device_type_code = d.code ORDER BY d.name""").query().listOfRows());
        model.addAttribute("deviceType", deviceType);
        if (deviceType != null) {
            formModel(model, deviceType, Map.of(), true);
        }
        return "assets/form";
    }

    @GetMapping("/assets/{id}/edit")
    @PreAuthorize("hasAuthority('PERM_ASSET_EDIT')")
    public String edit(@PathVariable long id, Model model) {
        Map<String, Object> a = assets.find(id).orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
        model.addAttribute("a", a);
        model.addAttribute("deviceType", a.get("device_type_code"));
        formModel(model, (String) a.get("device_type_code"), assets.values(a), false);
        return "assets/form";
    }

    private void formModel(Model model, String deviceType, Map<String, Object> values, boolean creating) {
        model.addAttribute("tabs", fields.tabs(deviceType));
        model.addAttribute("values", values);
        model.addAttribute("creating", creating);
        model.addAttribute("sites", sites());
        model.addAttribute("rooms", rooms());
        model.addAttribute("users", jdbc.sql("SELECT id, display_name FROM mat.app_user WHERE status = 'ACTIVE' ORDER BY display_name")
                .query().listOfRows());
        model.addAttribute("deviceTypeName", jdbc.sql("SELECT name FROM mat.device_type WHERE code = ?").param(deviceType)
                .query(String.class).optional().orElse(deviceType));
    }

    @PostMapping("/assets")
    @PreAuthorize("hasAuthority('PERM_ASSET_EDIT')")
    public String save(@RequestParam Map<String, String> form, @AuthenticationPrincipal MatUser me, RedirectAttributes ra) {
        long id = assets.save(null, form, me);
        ra.addFlashAttribute("message", "Asset registered; maintenance schedules created from the catalogue.");
        return "redirect:/assets/" + id;
    }

    @PostMapping("/assets/{id}")
    @PreAuthorize("hasAuthority('PERM_ASSET_EDIT')")
    public String update(@PathVariable long id, @RequestParam Map<String, String> form, @AuthenticationPrincipal MatUser me,
                         RedirectAttributes ra) {
        assets.save(id, form, me);
        ra.addFlashAttribute("message", "Asset saved.");
        return "redirect:/assets/" + id;
    }

    @PostMapping("/assets/{id}/status")
    @PreAuthorize("hasAuthority('PERM_ASSET_EDIT')")
    public String status(@PathVariable long id, @RequestParam String toStatus, @RequestParam String reason, RedirectAttributes ra) {
        assets.changeStatus(id, toStatus, reason);
        ra.addFlashAttribute("message", "Status changed to " + toStatus + ".");
        return "redirect:/assets/" + id + "?tab=IDENTITY";
    }

    @PostMapping("/assets/{id}/move")
    @PreAuthorize("hasAuthority('PERM_ASSET_MOVE')")
    public String move(@PathVariable long id, @RequestParam long toSite, @RequestParam(required = false) Long toRoom,
                       @RequestParam(required = false) String note, @RequestParam(defaultValue = "false") boolean scanned,
                       @AuthenticationPrincipal MatUser me, RedirectAttributes ra) {
        String r = assets.move(id, toSite, toRoom, note, scanned, me);
        ra.addFlashAttribute("message", "MOVED".equals(r) ? "Asset moved." : "Transfer requested; it needs approval by another user.");
        return "redirect:/assets/" + id + "?tab=LOCATION";
    }

    @PostMapping("/moves/{moveId}/decide")
    @PreAuthorize("hasAuthority('PERM_TRANSFER_APPROVE')")
    public String decide(@PathVariable long moveId, @RequestParam boolean approve, @RequestParam long assetId,
                         @AuthenticationPrincipal MatUser me, RedirectAttributes ra) {
        assets.decideTransfer(moveId, approve, me);
        ra.addFlashAttribute("message", approve ? "Transfer approved." : "Transfer rejected.");
        return "redirect:/assets/" + assetId + "?tab=LOCATION";
    }

    // ---------------- labels and QR ----------------

    @GetMapping("/assets/{id}/qr.png")
    @PreAuthorize("hasAuthority('PERM_ASSET_VIEW')")
    public ResponseEntity<byte[]> qrPng(@PathVariable long id) {
        Map<String, Object> a = assets.find(id).orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
        return ResponseEntity.ok().contentType(MediaType.IMAGE_PNG).cacheControl(CacheControl.maxAge(Duration.ofHours(1)).cachePrivate())
                .body(qr.png(props.mail().baseUrl() + "/s/" + a.get("qr_token"), 300));
    }

    @PostMapping("/assets/labels")
    @PreAuthorize("hasAuthority('PERM_LABEL_PRINT')")
    public String labels(@RequestParam(required = false) List<Long> ids, @RequestParam(defaultValue = "false") boolean reprint,
                         @AuthenticationPrincipal MatUser me, Model model, RedirectAttributes ra) {
        if (ids == null || ids.isEmpty()) {
            ra.addFlashAttribute("error", "Select at least one asset to print.");
            return "redirect:/assets";
        }
        List<Map<String, Object>> rows = new ArrayList<>();
        for (Long id : ids.stream().limit(200).toList()) {
            assets.find(id).ifPresent(a -> {
                rows.add(a);
                jdbc.sql("""
                        INSERT INTO mat.label_print_log(tenant_id, entity, entity_id, label_size, reprint, printed_by)
                        VALUES (mat.current_tenant(), 'ASSET', ?, '62x29', ?, ?)""").params(id, reprint, me.getUserId()).update();
            });
        }
        model.addAttribute("labels", rows);
        return "assets/labels";
    }

    @GetMapping("/scan")
    @PreAuthorize("hasAuthority('PERM_ASSET_VIEW')")
    public String scan() {
        return "assets/scan";
    }

    @GetMapping({"/scan/resolve", "/s/{token}"})
    @PreAuthorize("hasAuthority('PERM_ASSET_VIEW')")
    public String resolve(@RequestParam(required = false) String code, @PathVariable(required = false) String token, RedirectAttributes ra) {
        return assets.resolve(token != null ? token : code)
                .map(id -> "redirect:/assets/" + id)
                .orElseGet(() -> {
                    ra.addFlashAttribute("error", "No asset found for the scanned code.");
                    return "redirect:/scan";
                });
    }

    private List<Map<String, Object>> sites() {
        return jdbc.sql("SELECT id, code, name, currency_code FROM mat.site WHERE active ORDER BY code").query().listOfRows();
    }

    private List<Map<String, Object>> rooms() {
        return jdbc.sql("SELECT r.id, r.site_id, r.code, r.name FROM mat.room r WHERE r.active ORDER BY r.code").query().listOfRows();
    }

    static String blank(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }
}
