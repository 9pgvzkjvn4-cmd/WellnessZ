package com.medassettracker.web;

import com.medassettracker.security.MatUser;
import com.medassettracker.service.OutboxService;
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
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.mvc.support.RedirectAttributes;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;

import static org.springframework.http.HttpStatus.NOT_FOUND;

/**
 * Equipment requests (E16): request, stock check against idle equipment, approval chain by amount and currency
 * (requester can never approve - DB constraint), purchase order reference, goods receipt.
 */
@Controller
public class RequestController {

    private final JdbcClient jdbc;
    private final OutboxService outbox;

    public RequestController(JdbcClient jdbc, OutboxService outbox) {
        this.jdbc = jdbc;
        this.outbox = outbox;
    }

    @GetMapping("/requests")
    @PreAuthorize("hasAuthority('PERM_REQUEST_CREATE') or hasAuthority('PERM_REQUEST_APPROVE') or hasAuthority('PERM_PROCUREMENT_MANAGE')")
    public String list(Model model) {
        model.addAttribute("rows", jdbc.sql("""
                SELECT r.id, r.request_no, r.request_type, r.quantity, r.estimated_cost, r.currency_code, r.status, r.created_at,
                       dt.name AS device_type_name, s.code AS site_code, u.display_name AS requester
                  FROM mat.equipment_request r JOIN mat.device_type dt ON dt.code = r.device_type_code JOIN mat.site s ON s.id = r.site_id
                  LEFT JOIN mat.app_user u ON u.id = r.requested_by ORDER BY r.created_at DESC LIMIT 200""").query().listOfRows());
        return "requests/list";
    }

    @GetMapping("/requests/new")
    @PreAuthorize("hasAuthority('PERM_REQUEST_CREATE')")
    public String form(@RequestParam(required = false) Long replaces, Model model) {
        model.addAttribute("sites", jdbc.sql("SELECT id, code, name, currency_code FROM mat.site WHERE active ORDER BY code").query().listOfRows());
        model.addAttribute("deviceTypes", jdbc.sql("""
                SELECT d.code, d.name FROM mat.device_type d JOIN mat.tenant_device_type t ON t.device_type_code = d.code ORDER BY d.name""")
                .query().listOfRows());
        if (replaces != null) {
            model.addAttribute("replaces", jdbc.sql("SELECT id, asset_tag, device_type_code, site_id FROM mat.asset WHERE id = ?")
                    .param(replaces).query().listOfRows().stream().findFirst().orElse(null));
        }
        return "requests/form";
    }

    @PostMapping("/requests")
    @PreAuthorize("hasAuthority('PERM_REQUEST_CREATE')")
    @Transactional
    public String create(@RequestParam long siteId, @RequestParam String requestType, @RequestParam String deviceType,
                         @RequestParam(required = false) String replacesTag, @RequestParam(defaultValue = "1") int quantity,
                         @RequestParam String justification, @RequestParam BigDecimal estimatedCost,
                         @AuthenticationPrincipal MatUser me, RedirectAttributes ra) {
        Long replaces = null;
        if ("REPLACEMENT".equals(requestType)) {
            replaces = jdbc.sql("SELECT id FROM mat.asset WHERE upper(asset_tag) = upper(?)").param(replacesTag == null ? "" : replacesTag.trim())
                    .query(Long.class).optional().orElseThrow(() -> new BusinessRuleException("Enter the tag of the asset being replaced."));
        }
        String currency = jdbc.sql("SELECT currency_code FROM mat.site WHERE id = ?").param(siteId).query(String.class).single();
        long id = jdbc.sql("""
                INSERT INTO mat.equipment_request(tenant_id, request_no, site_id, request_type, device_type_code, replaces_asset_id, quantity,
                                                  clinical_justification, estimated_cost, currency_code, status, requested_by)
                VALUES (mat.current_tenant(), mat.next_number('REQ'), ?, ?, ?, ?, ?, ?, ?, ?, 'SUBMITTED', ?) RETURNING id""")
                .params(siteId, requestType, deviceType, replaces, quantity, justification.trim(), estimatedCost, currency, me.getUserId())
                .query(Long.class).single();
        ra.addFlashAttribute("message", "Request submitted. Procurement will check idle stock before approval.");
        return "redirect:/requests/" + id;
    }

    @GetMapping("/requests/{id}")
    @PreAuthorize("hasAuthority('PERM_REQUEST_CREATE') or hasAuthority('PERM_REQUEST_APPROVE') or hasAuthority('PERM_PROCUREMENT_MANAGE')")
    public String detail(@PathVariable long id, @AuthenticationPrincipal MatUser me, Model model) {
        Map<String, Object> r = jdbc.sql("""
                SELECT r.*, dt.name AS device_type_name, s.code AS site_code, s.name AS site_name, u.display_name AS requester,
                       ra.asset_tag AS replaces_tag
                  FROM mat.equipment_request r JOIN mat.device_type dt ON dt.code = r.device_type_code JOIN mat.site s ON s.id = r.site_id
                  LEFT JOIN mat.app_user u ON u.id = r.requested_by LEFT JOIN mat.asset ra ON ra.id = r.replaces_asset_id
                 WHERE r.id = ?""").param(id).query().listOfRows().stream().findFirst().orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
        model.addAttribute("r", r);
        List<Map<String, Object>> levels = levels(r);
        model.addAttribute("levels", levels);
        model.addAttribute("approvals", jdbc.sql("""
                SELECT a.level_no, a.approver_role, a.decision, a.comment, a.decided_at, u.display_name
                  FROM mat.request_approval a LEFT JOIN mat.app_user u ON u.id = a.decided_by WHERE a.request_id = ? ORDER BY a.level_no""")
                .param(id).query().listOfRows());
        model.addAttribute("nextLevel", nextLevel(id, levels));
        model.addAttribute("stock", jdbc.sql("SELECT outcome, candidates::text AS candidates, checked_at FROM mat.stock_check WHERE request_id = ? ORDER BY id DESC LIMIT 1")
                .param(id).query().listOfRows().stream().findFirst().orElse(null));
        model.addAttribute("idle", idleCandidates(r));
        model.addAttribute("po", jdbc.sql("SELECT * FROM mat.purchase_order_ref WHERE request_id = ? ORDER BY id DESC LIMIT 1")
                .param(id).query().listOfRows().stream().findFirst().orElse(null));
        return "requests/detail";
    }

    private List<Map<String, Object>> levels(Map<String, Object> r) {
        return jdbc.sql("""
                SELECT level_no, approver_role, min_amount FROM mat.approval_threshold
                 WHERE currency_code = ? AND min_amount <= ? ORDER BY level_no""")
                .params(r.get("currency_code"), ((BigDecimal) r.get("estimated_cost")).multiply(BigDecimal.valueOf(((Number) r.get("quantity")).longValue())))
                .query().listOfRows();
    }

    private Map<String, Object> nextLevel(long id, List<Map<String, Object>> levels) {
        List<Integer> done = jdbc.sql("SELECT level_no FROM mat.request_approval WHERE request_id = ? AND decision = 'APPROVED'")
                .param(id).query(Integer.class).list();
        return levels.stream().filter(l -> !done.contains(((Number) l.get("level_no")).intValue())).findFirst().orElse(null);
    }

    private List<Map<String, Object>> idleCandidates(Map<String, Object> r) {
        return jdbc.sql("""
                SELECT a.id, a.asset_tag, s.code AS site_code, a.status, a.updated_at
                  FROM mat.asset a JOIN mat.site s ON s.id = a.site_id
                 WHERE a.device_type_code = ? AND a.status = 'IN_STOCK'
                   AND a.updated_at < now() - make_interval(days => coalesce(
                         (SELECT value::int FROM mat.tenant_setting WHERE key = 'idle_threshold_days'), 90))
                 ORDER BY a.updated_at LIMIT 10""").param(r.get("device_type_code")).query().listOfRows();
    }

    @PostMapping("/requests/{id}/stockcheck")
    @PreAuthorize("hasAuthority('PERM_PROCUREMENT_MANAGE')")
    @Transactional
    public String stockCheck(@PathVariable long id, @RequestParam(defaultValue = "false") boolean transferOffered,
                             @AuthenticationPrincipal MatUser me, RedirectAttributes ra) {
        Map<String, Object> r = jdbc.sql("SELECT * FROM mat.equipment_request WHERE id = ? AND status = 'SUBMITTED'").param(id)
                .query().listOfRows().stream().findFirst().orElseThrow(() -> new BusinessRuleException("Stock check is done on submitted requests."));
        String candidates = jdbc.sql("""
                SELECT coalesce(jsonb_agg(jsonb_build_object('asset_id', a.id, 'asset_tag', a.asset_tag)), '[]'::jsonb)::text
                  FROM mat.asset a WHERE a.device_type_code = ? AND a.status = 'IN_STOCK'""").param(r.get("device_type_code")).query(String.class).single();
        int threshold = jdbc.sql("SELECT coalesce((SELECT value::int FROM mat.tenant_setting WHERE key = 'idle_threshold_days'), 90)")
                .query(Integer.class).single();
        jdbc.sql("""
                INSERT INTO mat.stock_check(tenant_id, request_id, idle_threshold_days, candidates, outcome, checked_by)
                VALUES (mat.current_tenant(), ?, ?, CAST(? AS jsonb), ?, ?)""")
                .params(id, threshold, candidates, transferOffered ? "TRANSFER_OFFERED" : "NONE_AVAILABLE", me.getUserId()).update();
        jdbc.sql("UPDATE mat.equipment_request SET status = ?, updated_at = now() WHERE id = ?")
                .params(transferOffered ? "TRANSFER_OFFERED" : "PENDING_APPROVAL", id).update();
        ra.addFlashAttribute("message", transferOffered ? "Idle equipment offered to the requester instead of buying." : "No idle stock: sent for approval.");
        return "redirect:/requests/" + id;
    }

    @PostMapping("/requests/{id}/decide")
    @PreAuthorize("hasAuthority('PERM_REQUEST_APPROVE')")
    @Transactional
    public String decide(@PathVariable long id, @RequestParam boolean approve, @RequestParam(required = false) String comment,
                         @AuthenticationPrincipal MatUser me, RedirectAttributes ra) {
        Map<String, Object> r = jdbc.sql("SELECT * FROM mat.equipment_request WHERE id = ? AND status = 'PENDING_APPROVAL' FOR UPDATE").param(id)
                .query().listOfRows().stream().findFirst().orElseThrow(() -> new BusinessRuleException("This request is not awaiting approval."));
        List<Map<String, Object>> levels = levels(r);
        Map<String, Object> next = nextLevel(id, levels);
        if (next == null) {
            throw new BusinessRuleException("No approval level is configured for this amount and currency.");
        }
        String role = (String) next.get("approver_role");
        if (!me.getRoles().contains(role)) {
            throw new BusinessRuleException("Level " + next.get("level_no") + " must be decided by " + role + ".");
        }
        jdbc.sql("""
                INSERT INTO mat.request_approval(tenant_id, request_id, level_no, approver_role, requested_by, decided_by, decision, comment)
                VALUES (mat.current_tenant(), ?, ?, ?, ?, ?, ?, ?)""")
                .params(id, next.get("level_no"), role, r.get("requested_by"), me.getUserId(), approve ? "APPROVED" : "REJECTED", comment).update();
        String status = !approve ? "REJECTED" : nextLevel(id, levels) == null ? "APPROVED" : "PENDING_APPROVAL";
        jdbc.sql("UPDATE mat.equipment_request SET status = ?, updated_at = now() WHERE id = ?").params(status, id).update();
        ra.addFlashAttribute("message", "Decision recorded. Request is now " + status + ".");
        return "redirect:/requests/" + id;
    }

    @PostMapping("/requests/{id}/po")
    @PreAuthorize("hasAuthority('PERM_PROCUREMENT_MANAGE')")
    @Transactional
    public String po(@PathVariable long id, @RequestParam String poNumber, @RequestParam String supplier, @RequestParam BigDecimal amount,
                     @RequestParam(required = false) String erpReference, @AuthenticationPrincipal MatUser me, RedirectAttributes ra) {
        String currency = jdbc.sql("SELECT currency_code FROM mat.equipment_request WHERE id = ? AND status = 'APPROVED'").param(id)
                .query(String.class).optional().orElseThrow(() -> new BusinessRuleException("A purchase order needs an approved request."));
        jdbc.sql("""
                INSERT INTO mat.purchase_order_ref(tenant_id, request_id, po_number, supplier, amount, currency_code, erp_reference, created_by)
                VALUES (mat.current_tenant(), ?, ?, ?, ?, ?, ?, ?)""").params(id, poNumber.trim(), supplier.trim(), amount, currency, erpReference, me.getUserId()).update();
        jdbc.sql("UPDATE mat.equipment_request SET status = 'ORDERED', updated_at = now() WHERE id = ?").param(id).update();
        outbox.publish("po.created", "REQUEST", id, Map.of("po_number", poNumber, "amount", amount, "currency", currency));
        ra.addFlashAttribute("message", "Purchase order recorded.");
        return "redirect:/requests/" + id;
    }

    @PostMapping("/requests/{id}/receive")
    @PreAuthorize("hasAuthority('PERM_PROCUREMENT_MANAGE') or hasAuthority('PERM_ACCEPTANCE_PERFORM')")
    @Transactional
    public String receive(@PathVariable long id, @RequestParam(required = false) String note, @AuthenticationPrincipal MatUser me, RedirectAttributes ra) {
        int n = jdbc.sql("UPDATE mat.equipment_request SET status = 'RECEIVED', updated_at = now() WHERE id = ? AND status = 'ORDERED'").param(id).update();
        if (n == 0) {
            throw new BusinessRuleException("Only ordered requests can be received.");
        }
        jdbc.sql("INSERT INTO mat.goods_receipt(tenant_id, request_id, received_by, note) VALUES (mat.current_tenant(), ?, ?, ?)")
                .params(id, me.getUserId(), note).update();
        ra.addFlashAttribute("message", "Goods received. Register the new equipment and run its acceptance test.");
        return "redirect:/requests/" + id;
    }

    @PostMapping("/requests/{id}/withdraw")
    @PreAuthorize("hasAuthority('PERM_REQUEST_CREATE')")
    public String withdraw(@PathVariable long id, @AuthenticationPrincipal MatUser me, RedirectAttributes ra) {
        jdbc.sql("""
                UPDATE mat.equipment_request SET status = 'WITHDRAWN', updated_at = now()
                 WHERE id = ? AND requested_by = ? AND status IN ('SUBMITTED', 'TRANSFER_OFFERED', 'PENDING_APPROVAL')""")
                .params(id, me.getUserId()).update();
        ra.addFlashAttribute("message", "Request withdrawn.");
        return "redirect:/requests/" + id;
    }
}
