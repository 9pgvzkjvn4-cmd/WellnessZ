package com.medassettracker.web;

import com.medassettracker.security.MatUser;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.stereotype.Controller;
import org.springframework.ui.Model;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;

import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;

/**
 * Audit trail (E03): every change is written by database triggers into a per-tenant SHA-256 hash chain.
 * This screen filters it, exports an evidence extract and re-verifies the chain.
 */
@Controller
public class AuditController {

    private static final int PAGE_SIZE = 100;
    private final JdbcClient jdbc;

    public AuditController(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    private static final String WHERE = """
            WHERE (CAST(:entity AS text) IS NULL OR e.entity = :entity)
              AND (CAST(:entityId AS text) IS NULL OR e.entity_id = :entityId)
              AND (CAST(:action AS text) IS NULL OR e.action ILIKE '%' || :action || '%')
              AND (CAST(:actor AS text) IS NULL OR e.actor_login ILIKE '%' || :actor || '%')
              AND (CAST(:from AS date) IS NULL OR e.occurred_at >= CAST(:from AS date))
              AND (CAST(:to AS date) IS NULL OR e.occurred_at < CAST(:to AS date) + 1)
              AND (CAST(:tenant AS bigint) IS NULL OR e.tenant_id = :tenant)""";

    @GetMapping("/audit")
    @PreAuthorize("hasAuthority('PERM_AUDIT_VIEW') or hasAuthority('SCOPE_PLATFORM')")
    public String list(@RequestParam(required = false) String entity, @RequestParam(required = false) String entityId,
                       @RequestParam(required = false) String action, @RequestParam(required = false) String actor,
                       @RequestParam(required = false) LocalDate from, @RequestParam(required = false) LocalDate to,
                       @RequestParam(required = false) Long tenant, @RequestParam(required = false) Integer page, Model model) {
        int p = Pages.page(page);
        var q = jdbc.sql("""
                SELECT e.id, e.tenant_id, e.seq, e.occurred_at, e.actor_login, e.action, e.entity, e.entity_id, e.reason, e.client_ip,
                       left(e.row_hash, 16) AS hash_short, left(coalesce(e.after_data, e.before_data)::text, 300) AS data_preview
                  FROM mat.audit_event e
                """ + WHERE + " ORDER BY e.occurred_at DESC, e.id DESC LIMIT :lim OFFSET :off");
        List<Map<String, Object>> rows = bind(q, entity, entityId, action, actor, from, to, tenant).param("lim", PAGE_SIZE)
                .param("off", p * PAGE_SIZE).query().listOfRows();
        model.addAttribute("rows", rows);
        model.addAttribute("page", p);
        model.addAttribute("pages", rows.size() == PAGE_SIZE ? p + 2 : p + 1);
        model.addAttribute("entities", jdbc.sql("SELECT DISTINCT entity FROM mat.audit_event WHERE entity IS NOT NULL ORDER BY 1").query(String.class).list());
        model.addAttribute("f", Map.of("entity", nz(entity), "entityId", nz(entityId), "action", nz(action), "actor", nz(actor),
                "from", from == null ? "" : from.toString(), "to", to == null ? "" : to.toString()));
        return "audit/list";
    }

    @GetMapping("/audit/verify")
    @PreAuthorize("hasAuthority('PERM_AUDIT_VIEW') or hasAuthority('SCOPE_PLATFORM')")
    public String verify(@RequestParam(required = false) Long tenant, @AuthenticationPrincipal MatUser me, Model model) {
        Long t = me.isPlatform() ? tenant : me.getTenantId();
        List<Map<String, Object>> results = jdbc.sql("""
                SELECT t.code, c.* FROM mat.tenant t, LATERAL mat.verify_audit_chain(t.id, NULL, NULL) c
                 WHERE CAST(:t AS bigint) IS NULL OR t.id = :t ORDER BY t.code""").param("t", t).query().listOfRows();
        model.addAttribute("results", results);
        return "audit/verify";
    }

    @GetMapping("/audit/export.csv")
    @PreAuthorize("hasAuthority('PERM_EVIDENCE_PACK') or hasAuthority('PERM_AUDIT_VIEW')")
    public ResponseEntity<byte[]> export(@RequestParam(required = false) String entity, @RequestParam(required = false) String entityId,
                                         @RequestParam(required = false) String action, @RequestParam(required = false) String actor,
                                         @RequestParam(required = false) LocalDate from, @RequestParam(required = false) LocalDate to) {
        var q = jdbc.sql("""
                SELECT e.tenant_id, e.seq, e.occurred_at, e.actor_login, e.action, e.entity, e.entity_id, e.reason, e.client_ip,
                       e.before_data::text AS before_data, e.after_data::text AS after_data, e.prev_hash, e.row_hash
                  FROM mat.audit_event e
                """ + WHERE + " ORDER BY e.tenant_id, e.seq LIMIT 50000");
        List<Map<String, Object>> rows = bind(q, entity, entityId, action, actor, from, to, null).query().listOfRows();
        return ReportController.download("audit-evidence-" + LocalDate.now() + ".csv", "text/csv", Csv.write(rows).getBytes(StandardCharsets.UTF_8));
    }

    private static JdbcClient.StatementSpec bind(JdbcClient.StatementSpec q, String entity, String entityId, String action, String actor,
                                                 LocalDate from, LocalDate to, Long tenant) {
        return q.param("entity", AssetController.blank(entity)).param("entityId", AssetController.blank(entityId))
                .param("action", AssetController.blank(action)).param("actor", AssetController.blank(actor))
                .param("from", from).param("to", to).param("tenant", tenant);
    }

    private static String nz(String s) {
        return s == null ? "" : s;
    }
}
