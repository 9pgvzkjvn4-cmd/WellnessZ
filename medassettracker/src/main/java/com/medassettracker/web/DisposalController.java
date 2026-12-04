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
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.mvc.support.RedirectAttributes;

import java.math.BigDecimal;
import java.util.Map;

import static org.springframework.http.HttpStatus.NOT_FOUND;

/**
 * Disposal and write-off (E17): request, approval by someone else, evidence (environmental certificate and,
 * for data-bearing devices, a data-wipe certificate), then finance write-off. Write-offs and disposed assets are immutable.
 */
@Controller
public class DisposalController {

    private final JdbcClient jdbc;
    private final AssetService assets;

    public DisposalController(JdbcClient jdbc, AssetService assets) {
        this.jdbc = jdbc;
        this.assets = assets;
    }

    @GetMapping("/disposals")
    @PreAuthorize("hasAuthority('PERM_DISPOSAL_REQUEST') or hasAuthority('PERM_DISPOSAL_APPROVE') or hasAuthority('PERM_FINANCE_WRITEOFF')")
    public String list(Model model) {
        model.addAttribute("rows", jdbc.sql("""
                SELECT d.id, d.disposal_no, d.reason_code, d.status, d.requested_at, d.data_bearing, a.id AS asset_id, a.asset_tag,
                       s.code AS site_code, u.display_name AS requester
                  FROM mat.disposal_request d JOIN mat.asset a ON a.id = d.asset_id JOIN mat.site s ON s.id = d.site_id
                  LEFT JOIN mat.app_user u ON u.id = d.requested_by ORDER BY d.requested_at DESC LIMIT 200""").query().listOfRows());
        return "disposals/list";
    }

    @GetMapping("/disposals/new")
    @PreAuthorize("hasAuthority('PERM_DISPOSAL_REQUEST')")
    public String form(@RequestParam long asset, Model model) {
        model.addAttribute("a", assets.find(asset).orElseThrow(() -> new ResponseStatusException(NOT_FOUND)));
        return "disposals/form";
    }

    @PostMapping("/disposals")
    @PreAuthorize("hasAuthority('PERM_DISPOSAL_REQUEST')")
    @Transactional
    public String create(@RequestParam long assetId, @RequestParam String reasonCode, @RequestParam String justification,
                         @AuthenticationPrincipal MatUser me, RedirectAttributes ra) {
        Map<String, Object> a = assets.find(assetId).orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
        long id = jdbc.sql("""
                INSERT INTO mat.disposal_request(tenant_id, disposal_no, asset_id, site_id, reason_code, justification, status, requested_by, data_bearing)
                VALUES (mat.current_tenant(), mat.next_number('DSP'), ?, ?, ?, ?, 'REQUESTED', ?, ?) RETURNING id""")
                .params(assetId, a.get("site_id"), reasonCode, justification.trim(), me.getUserId(), Boolean.TRUE.equals(a.get("data_bearing")))
                .query(Long.class).single();
        ra.addFlashAttribute("message", "Disposal requested; another person must approve it.");
        return "redirect:/disposals/" + id;
    }

    @GetMapping("/disposals/{id}")
    @PreAuthorize("hasAuthority('PERM_DISPOSAL_REQUEST') or hasAuthority('PERM_DISPOSAL_APPROVE') or hasAuthority('PERM_FINANCE_WRITEOFF')")
    public String detail(@PathVariable long id, Model model) {
        model.addAttribute("d", jdbc.sql("""
                SELECT d.*, a.asset_tag, a.status AS asset_status, a.purchase_cost, a.currency_code, dt.name AS device_type_name,
                       ru.display_name AS requester, au.display_name AS approver,
                       ed.title AS env_doc_title, wd.title AS wipe_doc_title
                  FROM mat.disposal_request d JOIN mat.asset a ON a.id = d.asset_id JOIN mat.device_type dt ON dt.code = a.device_type_code
                  LEFT JOIN mat.app_user ru ON ru.id = d.requested_by LEFT JOIN mat.app_user au ON au.id = d.approved_by
                  LEFT JOIN mat.document ed ON ed.id = d.environmental_document_id LEFT JOIN mat.document wd ON wd.id = d.data_wipe_document_id
                 WHERE d.id = ?""").param(id).query().listOfRows().stream().findFirst().orElseThrow(() -> new ResponseStatusException(NOT_FOUND)));
        model.addAttribute("docs", jdbc.sql("""
                SELECT id, title, document_type_code FROM mat.document WHERE entity = 'DISPOSAL' AND entity_id = ? AND status = 'ACTIVE' ORDER BY id""")
                .param(id).query().listOfRows());
        model.addAttribute("writeOff", jdbc.sql("""
                SELECT w.*, u.display_name FROM mat.write_off w LEFT JOIN mat.app_user u ON u.id = w.written_off_by WHERE w.disposal_id = ?""")
                .param(id).query().listOfRows().stream().findFirst().orElse(null));
        return "disposals/detail";
    }

    @PostMapping("/disposals/{id}/decide")
    @PreAuthorize("hasAuthority('PERM_DISPOSAL_APPROVE')")
    public String decide(@PathVariable long id, @RequestParam boolean approve, @RequestParam(required = false) String comment,
                         @AuthenticationPrincipal MatUser me, RedirectAttributes ra) {
        int n = jdbc.sql("""
                UPDATE mat.disposal_request SET status = ?, approved_by = ?, approved_at = now(), decision_comment = ?
                 WHERE id = ? AND status = 'REQUESTED'""").params(approve ? "APPROVED" : "REJECTED", me.getUserId(), comment, id).update();
        if (n == 0) {
            throw new BusinessRuleException("This disposal is not awaiting a decision.");
        }
        ra.addFlashAttribute("message", approve ? "Disposal approved. Upload the evidence next." : "Disposal rejected.");
        return "redirect:/disposals/" + id;
    }

    /** Link uploaded certificates as evidence; the database refuses EVIDENCED without them. */
    @PostMapping("/disposals/{id}/evidence")
    @PreAuthorize("hasAuthority('PERM_DISPOSAL_REQUEST') or hasAuthority('PERM_DISPOSAL_APPROVE')")
    public String evidence(@PathVariable long id, @RequestParam Long environmentalDocId, @RequestParam(required = false) Long wipeDocId,
                           @RequestParam String method, RedirectAttributes ra) {
        int n = jdbc.sql("""
                UPDATE mat.disposal_request SET status = 'EVIDENCED', environmental_document_id = ?, data_wipe_document_id = ?, disposal_method = ?
                 WHERE id = ? AND status = 'APPROVED'""").params(environmentalDocId, wipeDocId, method, id).update();
        if (n == 0) {
            throw new BusinessRuleException("Evidence can be recorded only for approved disposals.");
        }
        ra.addFlashAttribute("message", "Evidence recorded. Finance can now write the asset off.");
        return "redirect:/disposals/" + id;
    }

    @PostMapping("/disposals/{id}/writeoff")
    @PreAuthorize("hasAuthority('PERM_FINANCE_WRITEOFF')")
    @Transactional
    public String writeOff(@PathVariable long id, @RequestParam BigDecimal bookValue, @RequestParam String financeReference,
                           @AuthenticationPrincipal MatUser me, RedirectAttributes ra) {
        Map<String, Object> d = jdbc.sql("""
                SELECT d.*, a.status AS asset_status, a.currency_code FROM mat.disposal_request d JOIN mat.asset a ON a.id = d.asset_id
                 WHERE d.id = ? AND d.status = 'EVIDENCED' FOR UPDATE OF d""").param(id).query().listOfRows().stream().findFirst()
                .orElseThrow(() -> new BusinessRuleException("Write-off needs an evidenced disposal."));
        long assetId = ((Number) d.get("asset_id")).longValue();
        int years = jdbc.sql("SELECT coalesce((SELECT value::int FROM mat.tenant_setting WHERE key = 'disposal_retention_years'), 10)")
                .query(Integer.class).single();
        jdbc.sql("""
                INSERT INTO mat.write_off(tenant_id, disposal_id, asset_id, book_value, currency_code, finance_reference, retention_until, written_off_by)
                VALUES (mat.current_tenant(), ?, ?, ?, ?, ?, current_date + make_interval(years => ?), ?)""")
                .params(id, assetId, bookValue, d.get("currency_code") == null ? "USD" : d.get("currency_code"), financeReference.trim(), years, me.getUserId()).update();
        jdbc.sql("UPDATE mat.disposal_request SET status = 'WRITTEN_OFF' WHERE id = ?").param(id).update();
        jdbc.sql("UPDATE mat.work_order SET status = 'CANCELLED', cancel_reason = 'Asset disposed' WHERE asset_id = ? AND status IN ('OPEN', 'ASSIGNED', 'IN_PROGRESS')")
                .param(assetId).update();
        jdbc.sql("UPDATE mat.maintenance_schedule SET active = false WHERE asset_id = ?").param(assetId).update();
        String status = (String) d.get("asset_status");
        if (!assets.allowedTransitions(status).contains("DISPOSED")) {
            assets.changeStatus(assetId, "OUT_OF_SERVICE", "Disposal " + d.get("disposal_no"));
        }
        assets.changeStatus(assetId, "DISPOSED", "Written off: " + financeReference.trim());
        ra.addFlashAttribute("message", "Asset written off and disposed. The record is now read-only.");
        return "redirect:/disposals/" + id;
    }
}
