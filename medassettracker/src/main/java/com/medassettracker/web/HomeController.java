package com.medassettracker.web;

import com.medassettracker.security.MatUser;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.stereotype.Controller;
import org.springframework.ui.Model;
import org.springframework.web.bind.annotation.GetMapping;

/** Login page and the role-aware home dashboard (E18-01). All figures are tenant/site scoped by the database. */
@Controller
public class HomeController {

    private final JdbcClient jdbc;

    public HomeController(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @GetMapping("/login")
    public String login() {
        return "login";
    }

    @GetMapping("/")
    public String home(@AuthenticationPrincipal MatUser me, Model model) {
        if (me.isPlatform()) {
            return "redirect:/platform/tenants";
        }
        if (!"LIVE".equals(me.getTenantStatus()) && me.has("TENANT_CONFIGURE")) {
            return "redirect:/setup";
        }
        model.addAttribute("kpi", jdbc.sql("""
                SELECT coalesce(sum(assets), 0) AS assets,
                       coalesce(sum(in_service), 0) AS in_service,
                       round(sum(availability_pct * assets) / nullif(sum(assets) FILTER (WHERE availability_pct IS NOT NULL), 0), 1) AS availability,
                       round(100.0 * sum(planned_closed_12m * pm_on_time_pct / 100.0) / nullif(sum(planned_closed_12m), 0), 1) AS pm_on_time,
                       coalesce(sum(overdue_work), 0) AS overdue,
                       coalesce(sum(open_work), 0) AS open_work,
                       coalesce(sum(open_recall_matches), 0) AS recall_matches,
                       count(*) AS sites
                  FROM mat.rpt_site_compliance""").query().singleRow());
        model.addAttribute("myWork", jdbc.sql("""
                SELECT w.id, w.wo_number, w.kind, w.status, w.priority, w.due_date, a.asset_tag, s.code AS site_code,
                       (w.due_date < current_date) AS overdue
                  FROM mat.work_order w JOIN mat.asset a ON a.id = w.asset_id JOIN mat.site s ON s.id = w.site_id
                 WHERE w.status NOT IN ('CLOSED', 'CANCELLED')
                   AND (w.assigned_to = ? OR (w.status = 'AWAITING_SIGNOFF' AND ? ))
                 ORDER BY w.due_date NULLS LAST LIMIT 10""")
                .params(me.getUserId(), me.has("WO_SIGNOFF")).query().listOfRows());
        model.addAttribute("worstSites", jdbc.sql("""
                SELECT site_id, site_code, site_name, availability_pct, pm_on_time_pct, overdue_work, open_recall_matches
                  FROM mat.rpt_site_compliance WHERE assets > 0
                 ORDER BY overdue_work DESC, pm_on_time_pct NULLS LAST LIMIT 8""").query().listOfRows());
        model.addAttribute("expiring", jdbc.sql("""
                SELECT d.id, d.title, d.document_type_code, d.expiry_date, (d.expiry_date < current_date) AS expired
                  FROM mat.document d WHERE d.status = 'ACTIVE' AND d.expiry_date <= current_date + 60
                 ORDER BY d.expiry_date LIMIT 8""").query().listOfRows());
        model.addAttribute("openRecalls", jdbc.sql("""
                SELECT r.id, r.reference, r.title, r.severity, r.status,
                       (SELECT count(*) FROM mat.recall_match m WHERE m.recall_id = r.id AND m.status = 'MATCHED') AS open_matches
                  FROM mat.recall r WHERE r.status <> 'CLOSED' ORDER BY r.issued_date DESC LIMIT 5""").query().listOfRows());
        return "home";
    }
}
