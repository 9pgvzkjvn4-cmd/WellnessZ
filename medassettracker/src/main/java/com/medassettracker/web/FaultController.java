package com.medassettracker.web;

import com.medassettracker.security.MatUser;
import com.medassettracker.service.AssetService;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.stereotype.Controller;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.ui.Model;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.mvc.support.RedirectAttributes;

import java.util.Map;

import static org.springframework.http.HttpStatus.NOT_FOUND;

/** Fault reporting by clinical staff (E13-01): creates a corrective work order; optionally takes the device out of service. */
@Controller
public class FaultController {

    private final JdbcClient jdbc;
    private final AssetService assets;

    public FaultController(JdbcClient jdbc, AssetService assets) {
        this.jdbc = jdbc;
        this.assets = assets;
    }

    @GetMapping("/faults")
    @PreAuthorize("hasAuthority('PERM_FAULT_REPORT') or hasAuthority('PERM_WO_VIEW')")
    public String list(Model model) {
        model.addAttribute("rows", jdbc.sql("""
                SELECT f.id, f.description, f.severity, f.status, f.out_of_service, f.reported_at, a.id AS asset_id, a.asset_tag,
                       s.code AS site_code, u.display_name AS reporter, w.id AS wo_id, w.wo_number, w.status AS wo_status
                  FROM mat.fault_report f JOIN mat.asset a ON a.id = f.asset_id JOIN mat.site s ON s.id = f.site_id
                  LEFT JOIN mat.app_user u ON u.id = f.reported_by LEFT JOIN mat.work_order w ON w.id = f.work_order_id
                 ORDER BY f.reported_at DESC LIMIT 200""").query().listOfRows());
        return "faults/list";
    }

    @GetMapping("/faults/new")
    @PreAuthorize("hasAuthority('PERM_FAULT_REPORT')")
    public String form(@RequestParam long asset, Model model) {
        model.addAttribute("a", assets.find(asset).orElseThrow(() -> new ResponseStatusException(NOT_FOUND)));
        return "faults/form";
    }

    @PostMapping("/faults")
    @PreAuthorize("hasAuthority('PERM_FAULT_REPORT')")
    @Transactional
    public String create(@RequestParam long assetId, @RequestParam String description, @RequestParam String severity,
                         @RequestParam(defaultValue = "false") boolean outOfService, @AuthenticationPrincipal MatUser me,
                         RedirectAttributes ra) {
        if (description.isBlank()) {
            throw new BusinessRuleException("Describe the fault.");
        }
        Map<String, Object> a = assets.find(assetId).orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
        long faultId = jdbc.sql("""
                INSERT INTO mat.fault_report(tenant_id, asset_id, site_id, description, severity, out_of_service, status, reported_by)
                VALUES (mat.current_tenant(), ?, ?, ?, ?, ?, 'WO_CREATED', ?) RETURNING id""")
                .params(assetId, a.get("site_id"), description.trim(), severity, outOfService, me.getUserId()).query(Long.class).single();
        long woId = jdbc.sql("""
                INSERT INTO mat.work_order(tenant_id, wo_number, asset_id, site_id, kind, status, priority, title, fault_report_id, due_date, created_by)
                VALUES (mat.current_tenant(), mat.next_number('WO'), ?, ?, 'CORRECTIVE', 'OPEN', ?, ?, ?,
                        current_date + CASE ? WHEN 'URGENT' THEN 0 WHEN 'HIGH' THEN 1 WHEN 'MEDIUM' THEN 3 ELSE 7 END, ?) RETURNING id""")
                .params(assetId, a.get("site_id"), "LOW".equals(severity) ? "LOW" : severity, "Repair: " + abbreviate(description),
                        faultId, severity, me.getUserId()).query(Long.class).single();
        jdbc.sql("UPDATE mat.fault_report SET work_order_id = ? WHERE id = ?").params(woId, faultId).update();
        if (outOfService && "IN_SERVICE".equals(a.get("status"))) {
            assets.changeStatus(assetId, "UNDER_REPAIR", "Fault reported: " + abbreviate(description));
        }
        ra.addFlashAttribute("message", "Fault reported. A corrective work order was created for biomedical engineering.");
        return "redirect:/assets/" + assetId;
    }

    private static String abbreviate(String s) {
        String t = s.trim().replaceAll("\\s+", " ");
        return t.length() > 80 ? t.substring(0, 77) + "..." : t;
    }
}
