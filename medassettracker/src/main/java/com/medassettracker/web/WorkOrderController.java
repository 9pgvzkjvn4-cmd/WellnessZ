package com.medassettracker.web;

import com.medassettracker.config.MatProperties;
import com.medassettracker.security.MatUser;
import com.medassettracker.service.ScheduleService;
import com.medassettracker.service.WorkOrderService;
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

import java.math.BigDecimal;
import java.util.Map;

import static org.springframework.http.HttpStatus.NOT_FOUND;

@Controller
public class WorkOrderController {

    private static final int PAGE_SIZE = 50;
    private final JdbcClient jdbc;
    private final WorkOrderService wos;
    private final ScheduleService schedules;
    private final MatProperties props;

    public WorkOrderController(JdbcClient jdbc, WorkOrderService wos, ScheduleService schedules, MatProperties props) {
        this.jdbc = jdbc;
        this.wos = wos;
        this.schedules = schedules;
        this.props = props;
    }

    @GetMapping("/workorders")
    @PreAuthorize("hasAuthority('PERM_WO_VIEW')")
    public String list(@RequestParam(defaultValue = "open") String view, @RequestParam(required = false) String kind,
                       @RequestParam(required = false) Long site, @RequestParam(defaultValue = "false") boolean overdue,
                       @RequestParam(required = false) Integer page, @AuthenticationPrincipal MatUser me, Model model) {
        int p = Pages.page(page);
        String where = """
                WHERE (:view = 'all'
                       OR (:view = 'open' AND w.status NOT IN ('CLOSED', 'CANCELLED'))
                       OR (:view = 'mine' AND w.assigned_to = :me AND w.status NOT IN ('CLOSED', 'CANCELLED'))
                       OR (:view = 'signoff' AND w.status = 'AWAITING_SIGNOFF')
                       OR (:view = 'closed' AND w.status = 'CLOSED'))
                  AND (CAST(:kind AS text) IS NULL OR w.kind = :kind)
                  AND (CAST(:site AS bigint) IS NULL OR w.site_id = :site)
                  AND (NOT :overdue OR (w.due_date < current_date AND w.status NOT IN ('CLOSED', 'CANCELLED')))""";
        String k = AssetController.blank(kind);
        long total = jdbc.sql("SELECT count(*) FROM mat.work_order w " + where).param("view", view).param("me", me.getUserId())
                .param("kind", k).param("site", site).param("overdue", overdue).query(Long.class).single();
        model.addAttribute("rows", jdbc.sql("""
                SELECT w.id, w.wo_number, w.kind, w.status, w.priority, w.due_date, w.completed_at, w.result, a.asset_tag,
                       dt.name AS device_type_name, s.code AS site_code, u.display_name AS assigned_name,
                       (w.due_date < current_date AND w.status NOT IN ('CLOSED', 'CANCELLED')) AS is_overdue
                  FROM mat.work_order w JOIN mat.asset a ON a.id = w.asset_id JOIN mat.device_type dt ON dt.code = a.device_type_code
                  JOIN mat.site s ON s.id = w.site_id LEFT JOIN mat.app_user u ON u.id = w.assigned_to
                """ + where + " ORDER BY CASE WHEN :view = 'closed' THEN NULL ELSE w.due_date END NULLS LAST, w.completed_at DESC NULLS LAST, w.id DESC LIMIT :lim OFFSET :off")
                .param("view", view).param("me", me.getUserId()).param("kind", k).param("site", site).param("overdue", overdue)
                .param("lim", PAGE_SIZE).param("off", p * PAGE_SIZE).query().listOfRows());
        model.addAttribute("total", total);
        model.addAttribute("page", p);
        model.addAttribute("pages", (total + PAGE_SIZE - 1) / PAGE_SIZE);
        model.addAttribute("view", view);
        model.addAttribute("kind", kind);
        model.addAttribute("site", site);
        model.addAttribute("overdue", overdue);
        model.addAttribute("sites", jdbc.sql("SELECT id, code, name FROM mat.site ORDER BY code").query().listOfRows());
        return "workorders/list";
    }

    @GetMapping("/workorders/{id}")
    @PreAuthorize("hasAuthority('PERM_WO_VIEW')")
    public String detail(@PathVariable long id, Model model) {
        Map<String, Object> wo = wos.find(id).orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
        model.addAttribute("wo", wo);
        wos.checklistFor(wo).ifPresent(tpl -> {
            model.addAttribute("template", jdbc.sql("SELECT code, name, standard_ref FROM mat.checklist_template WHERE id = ?")
                    .param(tpl).query().singleRow());
            model.addAttribute("items", wos.checklist(tpl, id));
        });
        model.addAttribute("parts", jdbc.sql("SELECT part_no, description, quantity, unit_cost FROM mat.wo_part WHERE work_order_id = ? ORDER BY id")
                .param(id).query().listOfRows());
        model.addAttribute("technicians", jdbc.sql("""
                SELECT DISTINCT u.id, u.display_name FROM mat.app_user u JOIN mat.user_role r ON r.user_id = u.id
                 WHERE u.status = 'ACTIVE' AND r.role_code IN ('BIOMED_TECHNICIAN', 'BIOMED_ENGINEER', 'BIOMED_HEAD', 'SERVICE_VENDOR')
                 ORDER BY u.display_name""").query().listOfRows());
        model.addAttribute("vendors", jdbc.sql("SELECT id, name FROM mat.service_vendor WHERE active ORDER BY name").query().listOfRows());
        model.addAttribute("testEquipment", jdbc.sql("""
                SELECT id, name, serial_no, calibration_due, (calibration_due < current_date) AS expired FROM mat.test_equipment
                 WHERE active ORDER BY name""").query().listOfRows());
        return "workorders/detail";
    }

    @PostMapping("/workorders/{id}/assign")
    @PreAuthorize("hasAuthority('PERM_WO_ASSIGN')")
    public String assign(@PathVariable long id, @RequestParam(required = false) Long userId, @RequestParam(required = false) Long vendorId,
                         RedirectAttributes ra) {
        wos.assign(id, userId, vendorId);
        ra.addFlashAttribute("message", "Assignment saved.");
        return "redirect:/workorders/" + id;
    }

    @PostMapping("/workorders/{id}/start")
    @PreAuthorize("hasAuthority('PERM_WO_EXECUTE')")
    public String start(@PathVariable long id, @RequestParam(required = false) Long testEquipmentId, @AuthenticationPrincipal MatUser me,
                        RedirectAttributes ra) {
        wos.start(id, testEquipmentId, me);
        ra.addFlashAttribute("message", "Work started.");
        return "redirect:/workorders/" + id;
    }

    @PostMapping("/workorders/{id}/readings")
    @PreAuthorize("hasAuthority('PERM_WO_EXECUTE')")
    public String readings(@PathVariable long id, @RequestParam Map<String, String> form, @AuthenticationPrincipal MatUser me,
                           RedirectAttributes ra) {
        int n = wos.saveReadings(id, form, me);
        ra.addFlashAttribute("message", n + " checklist readings saved.");
        return "redirect:/workorders/" + id;
    }

    @PostMapping("/workorders/{id}/parts")
    @PreAuthorize("hasAuthority('PERM_WO_EXECUTE')")
    public String part(@PathVariable long id, @RequestParam(required = false) String partNo, @RequestParam String description,
                       @RequestParam BigDecimal quantity, @RequestParam(required = false) BigDecimal unitCost, RedirectAttributes ra) {
        wos.addPart(id, partNo, description, quantity, unitCost);
        ra.addFlashAttribute("message", "Part added.");
        return "redirect:/workorders/" + id;
    }

    @PostMapping("/workorders/{id}/complete")
    @PreAuthorize("hasAuthority('PERM_WO_EXECUTE')")
    public String complete(@PathVariable long id, @RequestParam(required = false) Integer labourMinutes, @RequestParam String findings,
                           @AuthenticationPrincipal MatUser me, RedirectAttributes ra) {
        wos.complete(id, labourMinutes, findings, me);
        ra.addFlashAttribute("message", "Submitted for sign-off.");
        return "redirect:/workorders/" + id;
    }

    @PostMapping("/workorders/{id}/signoff")
    @PreAuthorize("hasAuthority('PERM_WO_SIGNOFF')")
    public String signOff(@PathVariable long id, @RequestParam String password, @AuthenticationPrincipal MatUser me, RedirectAttributes ra) {
        wos.signOff(id, password, me);
        ra.addFlashAttribute("message", "Signed off. The record is now locked.");
        return "redirect:/workorders/" + id;
    }

    @PostMapping("/workorders/{id}/return")
    @PreAuthorize("hasAuthority('PERM_WO_SIGNOFF')")
    public String returnToPerformer(@PathVariable long id, @RequestParam String reason, RedirectAttributes ra) {
        wos.returnToPerformer(id, reason);
        ra.addFlashAttribute("message", "Returned to the performer.");
        return "redirect:/workorders/" + id;
    }

    @PostMapping("/workorders/{id}/cancel")
    @PreAuthorize("hasAuthority('PERM_WO_ASSIGN')")
    public String cancel(@PathVariable long id, @RequestParam String reason, RedirectAttributes ra) {
        wos.cancel(id, reason);
        ra.addFlashAttribute("message", "Work order cancelled.");
        return "redirect:/workorders/" + id;
    }

    @PostMapping("/workorders/generate")
    @PreAuthorize("hasAuthority('PERM_SCHEDULE_MANAGE')")
    public String generate(@RequestParam(defaultValue = "30") int days, @AuthenticationPrincipal MatUser me, RedirectAttributes ra) {
        int n = schedules.generateDueWorkOrders(Math.max(1, Math.min(days, 365)), me.getUserId());
        ra.addFlashAttribute("message", n + " work orders generated for schedules due within " + days + " days.");
        return "redirect:/workorders";
    }
}
