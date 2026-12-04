package com.medassettracker.web;

import com.medassettracker.security.MatUser;
import com.medassettracker.service.AssetService;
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

import java.time.LocalDate;
import java.util.Arrays;
import java.util.Map;

import static org.springframework.http.HttpStatus.NOT_FOUND;

/** Recalls and field safety notices (E15): register, match the register, action, verify (second person), close with evidence. */
@Controller
public class RecallController {

    private final JdbcClient jdbc;
    private final AssetService assets;
    private final OutboxService outbox;

    public RecallController(JdbcClient jdbc, AssetService assets, OutboxService outbox) {
        this.jdbc = jdbc;
        this.assets = assets;
        this.outbox = outbox;
    }

    @GetMapping("/recalls")
    @PreAuthorize("hasAuthority('PERM_RECALL_VIEW')")
    public String list(Model model) {
        model.addAttribute("rows", jdbc.sql("SELECT * FROM mat.rpt_recall_status ORDER BY issued_date DESC NULLS LAST").query().listOfRows());
        return "recalls/list";
    }

    @GetMapping("/recalls/new")
    @PreAuthorize("hasAuthority('PERM_RECALL_MANAGE')")
    public String form() {
        return "recalls/form";
    }

    @PostMapping("/recalls")
    @PreAuthorize("hasAuthority('PERM_RECALL_MANAGE')")
    @Transactional
    public String create(@RequestParam String reference, @RequestParam String source, @RequestParam(required = false) String sourceRef,
                         @RequestParam String title, @RequestParam(required = false) String description,
                         @RequestParam(required = false) String manufacturer, @RequestParam(required = false) String models,
                         @RequestParam(required = false) String serialFrom, @RequestParam(required = false) String serialTo,
                         @RequestParam(required = false) String lots, @RequestParam(required = false) String udiDis,
                         @RequestParam String severity, @RequestParam(required = false) LocalDate issuedDate,
                         @AuthenticationPrincipal MatUser me, RedirectAttributes ra) {
        long id = jdbc.sql("""
                INSERT INTO mat.recall(tenant_id, reference, source, source_ref, title, description, manufacturer, affected_models,
                                       serial_from, serial_to, lots, udi_dis, severity, issued_date, status, created_by)
                VALUES (mat.current_tenant(), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'OPEN', ?) RETURNING id""")
                .params(reference.trim(), source, sourceRef, title.trim(), description, blank(manufacturer), list(models),
                        blank(serialFrom), blank(serialTo), list(lots), list(udiDis), severity,
                        issuedDate == null ? LocalDate.now() : issuedDate, me.getUserId())
                .query(Long.class).single();
        int matched = match(id);
        outbox.publish("recall.created", "RECALL", id, Map.of("reference", reference, "matches", matched));
        ra.addFlashAttribute("message", "Recall registered; " + matched + " assets matched in your register.");
        return "redirect:/recalls/" + id;
    }

    private int match(long recallId) {
        return jdbc.sql("""
                INSERT INTO mat.recall_match(tenant_id, recall_id, asset_id, match_reason)
                SELECT mat.current_tenant(), ?, f.asset_id, f.match_reason FROM mat.recall_find_matches(?) f
                 WHERE NOT EXISTS (SELECT 1 FROM mat.recall_match m WHERE m.recall_id = ? AND m.asset_id = f.asset_id)""")
                .params(recallId, recallId, recallId).update();
    }

    @GetMapping("/recalls/{id}")
    @PreAuthorize("hasAuthority('PERM_RECALL_VIEW')")
    public String detail(@PathVariable long id, Model model) {
        model.addAttribute("r", jdbc.sql("""
                SELECT r.*, array_to_string(r.affected_models, ', ') AS models_text, array_to_string(r.lots, ', ') AS lots_text,
                       array_to_string(r.udi_dis, ', ') AS udi_text, u.display_name AS closed_by_name
                  FROM mat.recall r LEFT JOIN mat.app_user u ON u.id = r.closed_by WHERE r.id = ?""")
                .param(id).query().listOfRows().stream().findFirst().orElseThrow(() -> new ResponseStatusException(NOT_FOUND)));
        model.addAttribute("matches", jdbc.sql("""
                SELECT m.id, m.status, m.match_reason, m.dismiss_reason, a.id AS asset_id, a.asset_tag, a.model, a.serial_no, a.status AS asset_status,
                       s.code AS site_code
                  FROM mat.recall_match m JOIN mat.asset a ON a.id = m.asset_id JOIN mat.site s ON s.id = a.site_id
                 WHERE m.recall_id = ? ORDER BY m.status, a.asset_tag""").param(id).query().listOfRows());
        model.addAttribute("actions", jdbc.sql("""
                SELECT x.*, a.asset_tag, au.display_name AS assignee, pu.display_name AS performer, vu.display_name AS verifier
                  FROM mat.recall_action x LEFT JOIN mat.asset a ON a.id = x.asset_id LEFT JOIN mat.app_user au ON au.id = x.assigned_to
                  LEFT JOIN mat.app_user pu ON pu.id = x.performed_by LEFT JOIN mat.app_user vu ON vu.id = x.verified_by
                 WHERE x.recall_id = ? ORDER BY x.id""").param(id).query().listOfRows());
        model.addAttribute("users", jdbc.sql("SELECT id, display_name FROM mat.app_user WHERE status = 'ACTIVE' ORDER BY display_name")
                .query().listOfRows());
        return "recalls/detail";
    }

    @PostMapping("/recalls/{id}/rematch")
    @PreAuthorize("hasAuthority('PERM_RECALL_MANAGE')")
    @Transactional
    public String rematch(@PathVariable long id, RedirectAttributes ra) {
        ra.addFlashAttribute("message", match(id) + " additional assets matched.");
        return "redirect:/recalls/" + id;
    }

    @PostMapping("/recalls/{id}/matches/{matchId}/dismiss")
    @PreAuthorize("hasAuthority('PERM_RECALL_MANAGE')")
    public String dismiss(@PathVariable long id, @PathVariable long matchId, @RequestParam String reason, RedirectAttributes ra) {
        jdbc.sql("UPDATE mat.recall_match SET status = 'DISMISSED', dismiss_reason = ? WHERE id = ? AND recall_id = ?")
                .params(reason.trim(), matchId, id).update();
        ra.addFlashAttribute("message", "Match dismissed.");
        return "redirect:/recalls/" + id;
    }

    @PostMapping("/recalls/{id}/actions")
    @PreAuthorize("hasAuthority('PERM_RECALL_MANAGE')")
    @Transactional
    public String addAction(@PathVariable long id, @RequestParam String actionType, @RequestParam(required = false) Long assetId,
                            @RequestParam(required = false) Long assignedTo, @RequestParam LocalDate dueDate, RedirectAttributes ra) {
        if (assetId == null) {
            // one action per open match
            int n = jdbc.sql("""
                    INSERT INTO mat.recall_action(tenant_id, recall_id, asset_id, action_type, assigned_to, due_date)
                    SELECT mat.current_tenant(), ?, m.asset_id, ?, ?, ? FROM mat.recall_match m WHERE m.recall_id = ? AND m.status = 'MATCHED'""")
                    .params(id, actionType, assignedTo, dueDate, id).update();
            ra.addFlashAttribute("message", n + " actions created (one per matched asset).");
        } else {
            jdbc.sql("""
                    INSERT INTO mat.recall_action(tenant_id, recall_id, asset_id, action_type, assigned_to, due_date)
                    VALUES (mat.current_tenant(), ?, ?, ?, ?, ?)""").params(id, assetId, actionType, assignedTo, dueDate).update();
            ra.addFlashAttribute("message", "Action created.");
        }
        jdbc.sql("UPDATE mat.recall SET status = 'ACTIONING' WHERE id = ? AND status = 'OPEN'").param(id).update();
        return "redirect:/recalls/" + id;
    }

    /** Record that an action was done. Quarantine actions take the asset out of use (status RECALLED). */
    @PostMapping("/recalls/{id}/actions/{actionId}/done")
    @PreAuthorize("hasAuthority('PERM_RECALL_MANAGE') or hasAuthority('PERM_WO_EXECUTE')")
    @Transactional
    public String done(@PathVariable long id, @PathVariable long actionId, @RequestParam String evidence, @AuthenticationPrincipal MatUser me,
                       RedirectAttributes ra) {
        Map<String, Object> act = jdbc.sql("SELECT * FROM mat.recall_action WHERE id = ? AND recall_id = ? AND status = 'OPEN'")
                .params(actionId, id).query().listOfRows().stream().findFirst()
                .orElseThrow(() -> new BusinessRuleException("This action is not open."));
        jdbc.sql("UPDATE mat.recall_action SET status = 'DONE', performed_by = ?, performed_at = now(), evidence = ? WHERE id = ?")
                .params(me.getUserId(), evidence.trim(), actionId).update();
        if (act.get("asset_id") != null) {
            long assetId = ((Number) act.get("asset_id")).longValue();
            if ("QUARANTINE".equals(act.get("action_type"))) {
                String status = (String) assets.find(assetId).orElseThrow().get("status");
                if (assets.allowedTransitions(status).contains("RECALLED")) {
                    assets.changeStatus(assetId, "RECALLED", "Recall action " + actionId);
                }
            }
        }
        ra.addFlashAttribute("message", "Action recorded; it now needs verification by another person.");
        return "redirect:/recalls/" + id;
    }

    @PostMapping("/recalls/{id}/actions/{actionId}/verify")
    @PreAuthorize("hasAuthority('PERM_RECALL_MANAGE')")
    @Transactional
    public String verify(@PathVariable long id, @PathVariable long actionId, @AuthenticationPrincipal MatUser me, RedirectAttributes ra) {
        Long assetId = jdbc.sql("SELECT asset_id FROM mat.recall_action WHERE id = ? AND recall_id = ? AND status = 'DONE'")
                .params(actionId, id).query(Long.class).optional().orElseThrow(() -> new BusinessRuleException("Only completed actions can be verified."));
        jdbc.sql("UPDATE mat.recall_action SET status = 'VERIFIED', verified_by = ?, verified_at = now() WHERE id = ?")
                .params(me.getUserId(), actionId).update();
        if (assetId != null) {
            boolean allVerified = jdbc.sql("""
                    SELECT NOT EXISTS (SELECT 1 FROM mat.recall_action WHERE recall_id = ? AND asset_id = ? AND status <> 'VERIFIED')""")
                    .params(id, assetId).query(Boolean.class).single();
            if (allVerified) {
                jdbc.sql("UPDATE mat.recall_match SET status = 'ACTIONED' WHERE recall_id = ? AND asset_id = ? AND status = 'MATCHED'")
                        .params(id, assetId).update();
            }
        }
        ra.addFlashAttribute("message", "Action verified.");
        return "redirect:/recalls/" + id;
    }

    @PostMapping("/recalls/{id}/close")
    @PreAuthorize("hasAuthority('PERM_RECALL_MANAGE')")
    @Transactional
    public String close(@PathVariable long id, @RequestParam String evidence, @AuthenticationPrincipal MatUser me, RedirectAttributes ra) {
        long open = jdbc.sql("SELECT count(*) FROM mat.recall_match WHERE recall_id = ? AND status = 'MATCHED'").param(id).query(Long.class).single();
        if (open > 0) {
            throw new BusinessRuleException(open + " matched assets are not yet actioned or dismissed.");
        }
        jdbc.sql("UPDATE mat.recall SET status = 'CLOSED', closure_evidence = ?, closed_by = ?, closed_at = now() WHERE id = ?")
                .params(blank(evidence), me.getUserId(), id).update();
        ra.addFlashAttribute("message", "Recall closed.");
        return "redirect:/recalls/" + id;
    }

    private static String blank(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }

    private static String[] list(String s) {
        if (s == null || s.isBlank()) {
            return null;
        }
        return Arrays.stream(s.split("[,;\\n]")).map(String::trim).filter(x -> !x.isEmpty()).toArray(String[]::new);
    }
}
