package com.medassettracker.web;

import com.medassettracker.security.MatUser;
import com.medassettracker.service.UserService;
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
import org.springframework.web.servlet.mvc.support.RedirectAttributes;

import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Platform operations (E04, E05, E08): tenant onboarding and lifecycle, facility verification, catalogue curation.
 * Also the tenant-side catalogue view and new-device-type proposals.
 */
@Controller
public class PlatformController {

    private static final int PAGE_SIZE = 50;
    private final JdbcClient jdbc;
    private final UserService users;

    public PlatformController(JdbcClient jdbc, UserService users) {
        this.jdbc = jdbc;
        this.users = users;
    }

    @GetMapping("/platform/tenants")
    @PreAuthorize("hasAuthority('SCOPE_PLATFORM')")
    public String tenants(Model model) {
        model.addAttribute("rows", jdbc.sql("""
                SELECT t.*, a.name AS authority_name,
                       (SELECT count(*) FROM mat.site s WHERE s.tenant_id = t.id) AS sites,
                       (SELECT count(*) FROM mat.asset x WHERE x.tenant_id = t.id) AS assets,
                       (SELECT count(*) FROM mat.app_user u WHERE u.tenant_id = t.id) AS users,
                       (SELECT count(*) FROM mat.wizard_step_state w WHERE w.tenant_id = t.id AND w.status = 'COMPLETE') AS steps_done
                  FROM mat.tenant t LEFT JOIN mat.registration_authority a ON a.code = t.authority_code ORDER BY t.code""").query().listOfRows());
        model.addAttribute("authorities", jdbc.sql("""
                SELECT code, country_code, name, number_example, number_hint FROM mat.registration_authority ORDER BY country_code, name""")
                .query().listOfRows());
        model.addAttribute("countries", jdbc.sql("SELECT code, name FROM mat.country ORDER BY name").query().listOfRows());
        return "platform/tenants";
    }

    @PostMapping("/platform/tenants")
    @PreAuthorize("hasAuthority('PERM_PLATFORM_TENANT_MANAGE')")
    @Transactional
    public String create(@RequestParam String code, @RequestParam String name, @RequestParam String country, @RequestParam String authority,
                         @RequestParam String registrationNo, @RequestParam String adminUser, @RequestParam String adminName,
                         @RequestParam(required = false) String adminEmail, RedirectAttributes ra) {
        String c = code.trim().toUpperCase(Locale.ROOT);
        if (!c.matches("[A-Z0-9]{2,12}") || "PLATFORM".equals(c)) {
            throw new BusinessRuleException("Facility code: 2-12 letters or digits.");
        }
        Map<String, Object> a = jdbc.sql("SELECT country_code, number_hint, number_example, is_generic FROM mat.registration_authority WHERE code = ?")
                .param(authority).query().listOfRows().stream().findFirst()
                .orElseThrow(() -> new BusinessRuleException("Unknown registration authority."));
        if (!country.equals(a.get("country_code")) && !Boolean.TRUE.equals(a.get("is_generic"))) {
            throw new BusinessRuleException("The authority does not belong to the selected country.");
        }
        String reg = registrationNo.trim();
        if (!jdbc.sql("SELECT mat.registration_number_valid(?, ?)").params(authority, reg).query(Boolean.class).single()) {
            throw new BusinessRuleException("Registration number is not valid for this authority. " + (a.get("number_hint") == null ? ""
                    : a.get("number_hint")) + (a.get("number_example") == null ? "" : " Example: " + a.get("number_example")));
        }
        long tenantId = jdbc.sql("""
                INSERT INTO mat.tenant(code, name, country_code, authority_code, registration_no) VALUES (?, ?, ?, ?, ?) RETURNING id""")
                .params(c, name.trim(), country, authority, reg).query(Long.class).single();
        jdbc.sql("INSERT INTO mat.facility_profile(tenant_id, legal_names) VALUES (?, jsonb_build_object('en', CAST(? AS text)))")
                .params(tenantId, name.trim()).update();
        jdbc.sql("INSERT INTO mat.wizard_step_state(tenant_id, step_no, status) SELECT ?, s, 'NOT_STARTED' FROM generate_series(1, 6) s")
                .param(tenantId).update();
        String temp = users.create(tenantId, adminUser, adminName, adminEmail, List.of("FACILITY_ADMIN"), true, List.of(), null);
        ra.addFlashAttribute("message", "Tenant " + c + " created (DRAFT). Facility administrator " + adminUser.trim().toLowerCase(Locale.ROOT)
                + "@" + c + " - temporary password (shown once): " + temp);
        return "redirect:/platform/tenants";
    }

    @PostMapping("/platform/tenants/{id}/verify")
    @PreAuthorize("hasAuthority('PERM_PLATFORM_VERIFY')")
    public String verify(@PathVariable long id, @RequestParam boolean approve, @RequestParam(required = false) String note,
                         @AuthenticationPrincipal MatUser me, RedirectAttributes ra) {
        if (!approve && (note == null || note.isBlank())) {
            throw new BusinessRuleException("A rejection needs a note for the facility.");
        }
        jdbc.sql("""
                UPDATE mat.tenant SET verification_status = ?, verified_by = ?, verified_at = now(), verification_note = ? WHERE id = ?""")
                .params(approve ? "VERIFIED" : "REJECTED", me.getUserId(), AssetController.blank(note), id).update();
        ra.addFlashAttribute("message", approve ? "Facility verified." : "Verification rejected.");
        return "redirect:/platform/tenants";
    }

    @PostMapping("/platform/tenants/{id}/status")
    @PreAuthorize("hasAuthority('PERM_PLATFORM_TENANT_MANAGE')")
    public String status(@PathVariable long id, @RequestParam String status, RedirectAttributes ra) {
        if (!List.of("SUSPENDED", "LIVE", "CONFIGURING", "ARCHIVED").contains(status)) {
            throw new BusinessRuleException("Unsupported status.");
        }
        jdbc.sql("UPDATE mat.tenant SET status = ? WHERE id = ?").params(status, id).update();
        ra.addFlashAttribute("message", "Tenant status changed to " + status + ".");
        return "redirect:/platform/tenants";
    }

    // ---------------- catalogue ----------------

    @GetMapping("/platform/catalogue")
    @PreAuthorize("hasAuthority('SCOPE_PLATFORM')")
    public String catalogue(@RequestParam(required = false) String q, @RequestParam(required = false) String capability,
                            @RequestParam(required = false) Integer page, Model model) {
        catalogueModel(q, capability, page, model, false);
        model.addAttribute("proposals", jdbc.sql("""
                SELECT p.*, t.code AS tenant_code, c.name AS capability_name FROM mat.catalogue_proposal p
                  JOIN mat.tenant t ON t.id = p.tenant_id JOIN mat.clinical_capability c ON c.code = p.capability_code
                 ORDER BY (p.status = 'SUBMITTED') DESC, p.created_at DESC LIMIT 100""").query().listOfRows());
        return "platform/catalogue";
    }

    @GetMapping("/catalogue")
    @PreAuthorize("hasAuthority('PERM_ASSET_VIEW')")
    public String tenantCatalogue(@RequestParam(required = false) String q, @RequestParam(required = false) String capability,
                                  @RequestParam(required = false) Integer page, Model model) {
        catalogueModel(q, capability, page, model, true);
        model.addAttribute("proposals", jdbc.sql("""
                SELECT p.*, c.name AS capability_name FROM mat.catalogue_proposal p JOIN mat.clinical_capability c ON c.code = p.capability_code
                 ORDER BY p.created_at DESC LIMIT 50""").query().listOfRows());
        return "platform/catalogue";
    }

    private void catalogueModel(String q, String capability, Integer page, Model model, boolean tenant) {
        int p = Pages.page(page);
        List<Map<String, Object>> rows = jdbc.sql("""
                SELECT d.code, d.name, d.capability_code, d.emdn_code, d.regulatory_class, d.electrical_class, d.applied_part, d.risk_score,
                       d.expected_life_years, d.data_bearing, d.status,
                       (SELECT string_agg(m.kind || ' ' || m.interval_value || ' ' || lower(m.interval_unit), ', ')
                          FROM mat.maintenance_template m WHERE m.device_type_code = d.code) AS maintenance,
                       EXISTS (SELECT 1 FROM mat.tenant_device_type t WHERE t.device_type_code = d.code) AS adopted
                  FROM mat.device_type d
                 WHERE (CAST(:q AS text) IS NULL OR d.name ILIKE '%' || :q || '%' OR d.code = upper(:q) OR d.emdn_code ILIKE :q || '%')
                   AND (CAST(:cap AS text) IS NULL OR d.capability_code = :cap)
                   AND (NOT :tenant OR EXISTS (SELECT 1 FROM mat.tenant_device_type t WHERE t.device_type_code = d.code))
                 ORDER BY d.name LIMIT :lim OFFSET :off""")
                .param("q", AssetController.blank(q)).param("cap", AssetController.blank(capability)).param("tenant", tenant)
                .param("lim", PAGE_SIZE).param("off", p * PAGE_SIZE).query().listOfRows();
        model.addAttribute("rows", rows);
        model.addAttribute("page", p);
        model.addAttribute("pages", rows.size() == PAGE_SIZE ? p + 2 : p + 1);
        model.addAttribute("capabilities", jdbc.sql("SELECT code, name FROM mat.clinical_capability ORDER BY sort_order").query().listOfRows());
        model.addAttribute("tenantView", tenant);
    }

    @PostMapping("/catalogue/proposals")
    @PreAuthorize("hasAuthority('PERM_CATALOGUE_PROPOSE')")
    public String propose(@RequestParam String name, @RequestParam String capability, @RequestParam(required = false) String manufacturer,
                          @RequestParam(required = false) String reason, @AuthenticationPrincipal MatUser me, RedirectAttributes ra) {
        if (name.isBlank()) {
            throw new BusinessRuleException("Enter the device type name.");
        }
        jdbc.sql("""
                INSERT INTO mat.catalogue_proposal(tenant_id, proposed_name, capability_code, details, created_by)
                VALUES (mat.current_tenant(), ?, ?, jsonb_strip_nulls(jsonb_build_object('manufacturer', CAST(? AS text), 'reason', CAST(? AS text))), ?)""")
                .params(name.trim(), capability, AssetController.blank(manufacturer), AssetController.blank(reason), me.getUserId()).update();
        ra.addFlashAttribute("message", "Proposal submitted to the platform curator.");
        return "redirect:/catalogue";
    }

    @PostMapping("/platform/catalogue/proposals/{id}/approve")
    @PreAuthorize("hasAuthority('PERM_PLATFORM_CATALOGUE')")
    public String approve(@PathVariable long id, @RequestParam int function, @RequestParam int physical, @RequestParam int maintenance,
                          @RequestParam int life, @RequestParam int pmMonths, @RequestParam String source, RedirectAttributes ra) {
        if (source.isBlank()) {
            throw new BusinessRuleException("A source reference (standard or OEM manual) is required.");
        }
        String code = jdbc.sql("SELECT mat.approve_catalogue_proposal(?, ?, ?, ?, ?, ?, ?)")
                .params(id, function, physical, maintenance, life, pmMonths, source.trim()).query(String.class).single();
        ra.addFlashAttribute("message", "Proposal approved as " + code + ".");
        return "redirect:/platform/catalogue";
    }

    @PostMapping("/platform/catalogue/proposals/{id}/reject")
    @PreAuthorize("hasAuthority('PERM_PLATFORM_CATALOGUE')")
    public String reject(@PathVariable long id, @RequestParam String reason, @AuthenticationPrincipal MatUser me, RedirectAttributes ra) {
        jdbc.sql("""
                UPDATE mat.catalogue_proposal SET status = 'REJECTED', decision_reason = ?, decided_by = ?, decided_at = now()
                 WHERE id = ? AND status = 'SUBMITTED'""").params(AssetController.blank(reason), me.getUserId(), id).update();
        ra.addFlashAttribute("message", "Proposal rejected.");
        return "redirect:/platform/catalogue";
    }
}
