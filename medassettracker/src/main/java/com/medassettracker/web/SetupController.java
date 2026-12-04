package com.medassettracker.web;

import com.medassettracker.security.MatUser;
import com.medassettracker.service.ScheduleService;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.stereotype.Controller;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.ui.Model;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.servlet.mvc.support.RedirectAttributes;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Facility configuration wizard (E01, E04-E07, E11): six steps with saved state per step, readiness checks and go-live.
 * 1 identity, 2 locations, 3 clinical capabilities and catalogue, 4 roles / RACI / SoD, 5 lifecycle tabs, 6 data and go-live.
 */
@Controller
@PreAuthorize("hasAuthority('PERM_TENANT_CONFIGURE')")
public class SetupController {

    static final String[] STEPS = {"Facility identity", "Sites and rooms", "Clinical capabilities", "Roles, RACI and separation of duties",
            "Lifecycle tabs", "Equipment data and go-live"};

    private final JdbcClient jdbc;
    private final ScheduleService schedules;

    public SetupController(JdbcClient jdbc, ScheduleService schedules) {
        this.jdbc = jdbc;
        this.schedules = schedules;
    }

    @GetMapping("/setup")
    public String wizard(@RequestParam(required = false) Integer step, Model model) {
        int s = step == null ? firstOpenStep() : Math.max(1, Math.min(6, step));
        Map<Integer, String> state = new LinkedHashMap<>();
        for (int i = 1; i <= 6; i++) {
            state.put(i, "NOT_STARTED");
        }
        jdbc.sql("SELECT step_no, status FROM mat.wizard_step_state").query()
                .listOfRows().forEach(r -> state.put(((Number) r.get("step_no")).intValue(), (String) r.get("status")));
        model.addAttribute("step", s);
        model.addAttribute("steps", STEPS);
        model.addAttribute("state", state);
        model.addAttribute("tenant", jdbc.sql("SELECT * FROM mat.tenant WHERE id = mat.current_tenant()").query().singleRow());
        switch (s) {
            case 1 -> {
                model.addAttribute("profile", jdbc.sql("""
                        SELECT legal_names->>'en' AS name_en, legal_names->>'ar' AS name_ar, facility_type, licence_expiry, contact_email, address
                          FROM mat.facility_profile""").query().listOfRows().stream().findFirst().orElse(Map.of()));
                model.addAttribute("authority", jdbc.sql("""
                        SELECT a.* FROM mat.registration_authority a JOIN mat.tenant t ON t.authority_code = a.code WHERE t.id = mat.current_tenant()""")
                        .query().listOfRows().stream().findFirst().orElse(null));
            }
            case 2 -> {
                model.addAttribute("sites", jdbc.sql("""
                        SELECT s.*, (SELECT count(*) FROM mat.room r WHERE r.site_id = s.id) AS rooms FROM mat.site s ORDER BY s.code""").query().listOfRows());
                model.addAttribute("countries", jdbc.sql("SELECT code, name, default_time_zone, currency_code FROM mat.country ORDER BY name").query().listOfRows());
                model.addAttribute("rooms", jdbc.sql("""
                        SELECT r.code, r.name, r.room_type, s.code AS site_code FROM mat.room r JOIN mat.site s ON s.id = r.site_id ORDER BY s.code, r.code LIMIT 200""")
                        .query().listOfRows());
            }
            case 3 -> model.addAttribute("capabilities", jdbc.sql("""
                    SELECT c.code, c.name, c.description,
                           EXISTS (SELECT 1 FROM mat.tenant_capability tc WHERE tc.capability_code = c.code) AS selected,
                           (SELECT count(*) FROM mat.device_type d WHERE d.capability_code = c.code) AS types
                      FROM mat.clinical_capability c ORDER BY c.sort_order""").query().listOfRows());
            case 4 -> {
                model.addAttribute("roles", jdbc.sql("""
                        SELECT r.code, r.name, r.group_name, tr.enabled, tr.version, cardinality(tr.permissions) AS perms
                          FROM mat.role_template r LEFT JOIN mat.tenant_role tr ON tr.role_code = r.code AND tr.is_current
                         WHERE r.scope = 'TENANT' ORDER BY r.group_name, r.sort_order""").query().listOfRows());
                model.addAttribute("sod", jdbc.sql("""
                        SELECT s.code, s.description, s.hard_enforced, coalesce(t.enabled, s.enabled_default) AS enabled
                          FROM mat.sod_rule s LEFT JOIN mat.tenant_sod_rule t ON t.rule_code = s.code ORDER BY s.code""").query().listOfRows());
                model.addAttribute("raciGaps", raciGaps());
            }
            case 5 -> model.addAttribute("tabs", jdbc.sql("""
                    SELECT l.code, l.name, l.always_on, coalesce(t.enabled, true) AS enabled
                      FROM mat.lifecycle_tab l LEFT JOIN mat.tenant_tab t ON t.tab_code = l.code ORDER BY l.sort_order""").query().listOfRows());
            default -> {
                model.addAttribute("checks", readiness());
                model.addAttribute("assets", jdbc.sql("SELECT count(*) FROM mat.asset").query(Long.class).single());
                model.addAttribute("versions", jdbc.sql("SELECT version, note, is_active, created_at FROM mat.config_version ORDER BY version DESC")
                        .query().listOfRows());
            }
        }
        return "setup/wizard";
    }

    private int firstOpenStep() {
        return jdbc.sql("SELECT min(step_no) FROM mat.wizard_step_state WHERE status <> 'COMPLETE'").query(Integer.class).optional()
                .orElse(6);
    }

    private void mark(int step, String status, MatUser me) {
        jdbc.sql("""
                INSERT INTO mat.wizard_step_state(tenant_id, step_no, status, updated_by, updated_at) VALUES (mat.current_tenant(), ?, ?, ?, now())
                ON CONFLICT (tenant_id, step_no) DO UPDATE SET status = EXCLUDED.status, updated_by = EXCLUDED.updated_by, updated_at = now()""")
                .params(step, status, me.getUserId()).update();
    }

    // ---------- step 1 ----------
    @PostMapping("/setup/identity")
    @Transactional
    public String identity(@RequestParam String nameEn, @RequestParam(required = false) String nameAr, @RequestParam String facilityType,
                           @RequestParam(required = false) LocalDate licenceExpiry, @RequestParam(required = false) String contactEmail,
                           @RequestParam(required = false) String address, @AuthenticationPrincipal MatUser me, RedirectAttributes ra) {
        if (nameEn.isBlank()) {
            throw new BusinessRuleException("The legal name is required.");
        }
        jdbc.sql("""
                INSERT INTO mat.facility_profile(tenant_id, legal_names, facility_type, licence_expiry, contact_email, address, updated_by)
                VALUES (mat.current_tenant(), jsonb_strip_nulls(jsonb_build_object('en', CAST(:en AS text), 'ar', CAST(:ar AS text))), :type, :exp, :email, :addr, :by)
                ON CONFLICT (tenant_id) DO UPDATE SET legal_names = EXCLUDED.legal_names, facility_type = EXCLUDED.facility_type,
                       licence_expiry = EXCLUDED.licence_expiry, contact_email = EXCLUDED.contact_email, address = EXCLUDED.address,
                       updated_by = EXCLUDED.updated_by""")
                .param("en", nameEn.trim()).param("ar", AssetController.blank(nameAr)).param("type", facilityType).param("exp", licenceExpiry)
                .param("email", AssetController.blank(contactEmail)).param("addr", AssetController.blank(address)).param("by", me.getUserId())
                .update();
        if (licenceExpiry != null) {
            jdbc.sql("DELETE FROM mat.reminder WHERE kind = 'LICENCE_EXPIRY' AND ref_entity = 'TENANT'").update();
            jdbc.sql("""
                    INSERT INTO mat.reminder(tenant_id, kind, ref_entity, ref_id, title, due_date)
                    VALUES (mat.current_tenant(), 'LICENCE_EXPIRY', 'TENANT', mat.current_tenant(), 'Facility licence expiry', ?)""")
                    .param(licenceExpiry).update();
        }
        jdbc.sql("UPDATE mat.tenant SET status = 'CONFIGURING' WHERE id = mat.current_tenant() AND status = 'DRAFT'").update();
        jdbc.sql("""
                UPDATE mat.tenant SET verification_status = 'SUBMITTED'
                 WHERE id = mat.current_tenant() AND verification_status IN ('UNVERIFIED', 'REJECTED')""").update();
        mark(1, "COMPLETE", me);
        ra.addFlashAttribute("message", "Facility identity saved and submitted for platform verification.");
        return "redirect:/setup?step=2";
    }

    // ---------- step 2 ----------
    @PostMapping("/setup/site")
    @Transactional
    public String site(@RequestParam String code, @RequestParam String name, @RequestParam String siteType, @RequestParam String country,
                       @RequestParam(required = false) String timeZone, @RequestParam(required = false) String currency,
                       @AuthenticationPrincipal MatUser me, RedirectAttributes ra) {
        Map<String, Object> c = jdbc.sql("SELECT default_time_zone, currency_code FROM mat.country WHERE code = ?").param(country).query().singleRow();
        jdbc.sql("""
                INSERT INTO mat.site(tenant_id, code, name, site_type, country_code, time_zone, currency_code)
                VALUES (mat.current_tenant(), ?, ?, ?, ?, ?, ?)""")
                .params(code.trim().toUpperCase(), name.trim(), siteType, country,
                        timeZone == null || timeZone.isBlank() ? c.get("default_time_zone") : timeZone.trim(),
                        currency == null || currency.isBlank() ? c.get("currency_code") : currency.trim().toUpperCase())
                .update();
        mark(2, "IN_PROGRESS", me);
        ra.addFlashAttribute("message", "Site " + code.trim().toUpperCase() + " added.");
        return "redirect:/setup?step=2";
    }

    @PostMapping("/setup/room")
    @Transactional
    public String room(@RequestParam long siteId, @RequestParam String code, @RequestParam String name,
                       @RequestParam(required = false) String roomType, RedirectAttributes ra) {
        jdbc.sql("INSERT INTO mat.room(tenant_id, site_id, code, name, room_type) VALUES (mat.current_tenant(), ?, ?, ?, ?)")
                .params(siteId, code.trim().toUpperCase(), name.trim(), AssetController.blank(roomType)).update();
        ra.addFlashAttribute("message", "Room added.");
        return "redirect:/setup?step=2";
    }

    @PostMapping("/setup/locations/done")
    public String locationsDone(@AuthenticationPrincipal MatUser me) {
        if (jdbc.sql("SELECT count(*) FROM mat.site").query(Long.class).single() == 0) {
            throw new BusinessRuleException("Add at least one site.");
        }
        mark(2, "COMPLETE", me);
        return "redirect:/setup?step=3";
    }

    // ---------- step 3 ----------
    @PostMapping("/setup/capabilities")
    @Transactional
    public String capabilities(@RequestParam(required = false) List<String> caps, @AuthenticationPrincipal MatUser me, RedirectAttributes ra) {
        if (caps == null || caps.isEmpty()) {
            throw new BusinessRuleException("Select at least one clinical capability.");
        }
        jdbc.sql("DELETE FROM mat.tenant_capability WHERE capability_code <> ALL (?)").param(caps.toArray(String[]::new)).update();
        for (String c : caps) {
            jdbc.sql("INSERT INTO mat.tenant_capability(tenant_id, capability_code) VALUES (mat.current_tenant(), ?) ON CONFLICT DO NOTHING")
                    .param(c).update();
        }
        int added = jdbc.sql("""
                INSERT INTO mat.tenant_device_type(tenant_id, device_type_code, selected_by)
                SELECT mat.current_tenant(), d.code, ? FROM mat.device_type d WHERE d.capability_code = ANY (?)
                ON CONFLICT DO NOTHING""").params(me.getUserId(), caps.toArray(String[]::new)).update();
        int removed = jdbc.sql("""
                DELETE FROM mat.tenant_device_type t USING mat.device_type d
                 WHERE d.code = t.device_type_code AND d.capability_code <> ALL (?)
                   AND NOT EXISTS (SELECT 1 FROM mat.asset a WHERE a.device_type_code = t.device_type_code)""")
                .param(caps.toArray(String[]::new)).update();
        mark(3, "COMPLETE", me);
        ra.addFlashAttribute("message", caps.size() + " capabilities selected; " + added + " device types added, " + removed + " removed.");
        return "redirect:/setup?step=4";
    }

    // ---------- step 4 ----------
    @PostMapping("/setup/roles/adopt")
    @Transactional
    public String adopt(@AuthenticationPrincipal MatUser me, RedirectAttributes ra) {
        jdbc.sql("""
                INSERT INTO mat.tenant_role(tenant_id, role_code, version, local_names, permissions, created_by)
                SELECT mat.current_tenant(), r.code, 1, jsonb_build_object('en', r.name),
                       ARRAY(SELECT p.permission_code FROM mat.role_template_permission p WHERE p.role_code = r.code ORDER BY 1), ?
                  FROM mat.role_template r
                 WHERE r.scope = 'TENANT' AND NOT EXISTS (SELECT 1 FROM mat.tenant_role t WHERE t.role_code = r.code)""")
                .param(me.getUserId()).update();
        jdbc.sql("""
                INSERT INTO mat.tenant_raci(tenant_id, role_code, activity_code, raci)
                SELECT mat.current_tenant(), role_code, activity_code, raci FROM mat.raci_default ON CONFLICT DO NOTHING""").update();
        jdbc.sql("""
                INSERT INTO mat.tenant_sod_rule(tenant_id, rule_code, enabled)
                SELECT mat.current_tenant(), code, enabled_default FROM mat.sod_rule ON CONFLICT DO NOTHING""").update();
        mark(4, "IN_PROGRESS", me);
        ra.addFlashAttribute("message", "Standard role, RACI and separation-of-duties library adopted. Review and save.");
        return "redirect:/setup?step=4";
    }

    @PostMapping("/setup/roles")
    @Transactional
    public String roles(@RequestParam(required = false) List<String> enabled, @RequestParam(required = false) List<String> sod,
                        @AuthenticationPrincipal MatUser me, RedirectAttributes ra) {
        List<String> on = enabled == null ? List.of() : enabled;
        if (!on.contains("FACILITY_ADMIN")) {
            throw new BusinessRuleException("The facility administrator role cannot be disabled.");
        }
        jdbc.sql("UPDATE mat.tenant_role SET enabled = (role_code = ANY (?)) WHERE is_current").param(on.toArray(String[]::new)).update();
        List<String> sodOn = sod == null ? List.of() : sod;
        jdbc.sql("""
                UPDATE mat.tenant_sod_rule t SET enabled = (t.rule_code = ANY (?)) OR s.hard_enforced, updated_at = now()
                  FROM mat.sod_rule s WHERE s.code = t.rule_code""").param(sodOn.toArray(String[]::new)).update();
        List<String> gaps = raciGaps();
        mark(4, gaps.isEmpty() ? "COMPLETE" : "BLOCKED", me);
        if (!gaps.isEmpty()) {
            throw new BusinessRuleException("Each lifecycle activity needs exactly one Accountable role. Missing: " + String.join(", ", gaps));
        }
        ra.addFlashAttribute("message", "Roles and separation-of-duties rules saved.");
        return "redirect:/setup?step=5";
    }

    private List<String> raciGaps() {
        return jdbc.sql("""
                SELECT a.code FROM mat.lifecycle_activity a
                 WHERE NOT EXISTS (SELECT 1 FROM mat.tenant_raci r JOIN mat.tenant_role tr ON tr.role_code = r.role_code AND tr.is_current AND tr.enabled
                                    WHERE r.activity_code = a.code AND r.raci = 'A')
                 ORDER BY a.sort_order""").query(String.class).list();
    }

    // ---------- step 5 ----------
    @PostMapping("/setup/tabs")
    @Transactional
    public String tabs(@RequestParam(required = false) List<String> tabs, @AuthenticationPrincipal MatUser me, RedirectAttributes ra) {
        List<String> on = tabs == null ? List.of() : tabs;
        jdbc.sql("""
                INSERT INTO mat.tenant_tab(tenant_id, tab_code, enabled)
                SELECT mat.current_tenant(), l.code, l.always_on OR l.code = ANY (?) FROM mat.lifecycle_tab l
                ON CONFLICT (tenant_id, tab_code) DO UPDATE SET enabled = EXCLUDED.enabled""").param(on.toArray(String[]::new)).update();
        mark(5, "COMPLETE", me);
        ra.addFlashAttribute("message", "Lifecycle tabs saved.");
        return "redirect:/setup?step=6";
    }

    // ---------- step 6 ----------
    private List<Map<String, Object>> readiness() {
        List<Map<String, Object>> out = new ArrayList<>();
        Map<String, Object> t = jdbc.sql("SELECT status, verification_status FROM mat.tenant WHERE id = mat.current_tenant()").query().singleRow();
        boolean needVerify = !"false".equals(jdbc.sql("SELECT value FROM mat.tenant_setting WHERE key = 'golive_requires_verification'")
                .query(String.class).optional().orElse("true"));
        for (int i = 1; i <= 5; i++) {
            String st = jdbc.sql("SELECT status FROM mat.wizard_step_state WHERE step_no = ?").param(i).query(String.class).optional().orElse("NOT_STARTED");
            out.add(check("Step " + i + ": " + STEPS[i - 1], "COMPLETE".equals(st)));
        }
        out.add(check("Facility verified by the platform" + (needVerify ? "" : " (not required in this environment)"),
                !needVerify || "VERIFIED".equals(t.get("verification_status"))));
        out.add(check("At least one facility administrator user", jdbc.sql("""
                SELECT count(*) FROM mat.app_user u JOIN mat.user_role r ON r.user_id = u.id
                 WHERE r.role_code = 'FACILITY_ADMIN' AND u.status = 'ACTIVE'""").query(Long.class).single() > 0));
        return out;
    }

    private static Map<String, Object> check(String label, boolean ok) {
        return Map.of("label", label, "ok", ok);
    }

    @PostMapping("/setup/golive")
    @Transactional
    public String goLive(@RequestParam(required = false) String note, @AuthenticationPrincipal MatUser me, RedirectAttributes ra) {
        List<Map<String, Object>> checks = readiness();
        List<String> failed = checks.stream().filter(c -> !(Boolean) c.get("ok")).map(c -> (String) c.get("label")).toList();
        if (!failed.isEmpty()) {
            throw new BusinessRuleException("Not ready for go-live: " + String.join("; ", failed));
        }
        String status = jdbc.sql("SELECT status FROM mat.tenant WHERE id = mat.current_tenant()").query(String.class).single();
        int version = jdbc.sql("SELECT coalesce(max(version), 0) + 1 FROM mat.config_version").query(Integer.class).single();
        jdbc.sql("UPDATE mat.config_version SET is_active = false WHERE is_active").update();
        jdbc.sql("""
                INSERT INTO mat.config_version(tenant_id, version, snapshot, note, is_active, created_by)
                SELECT mat.current_tenant(), :v, jsonb_build_object(
                         'roles', (SELECT jsonb_agg(jsonb_build_object('role', role_code, 'version', version, 'enabled', enabled, 'permissions', permissions))
                                     FROM mat.tenant_role WHERE is_current),
                         'raci', (SELECT jsonb_agg(jsonb_build_object('role', role_code, 'activity', activity_code, 'raci', raci)) FROM mat.tenant_raci),
                         'sod', (SELECT jsonb_object_agg(rule_code, enabled) FROM mat.tenant_sod_rule),
                         'capabilities', (SELECT jsonb_agg(capability_code) FROM mat.tenant_capability),
                         'device_types', (SELECT count(*) FROM mat.tenant_device_type),
                         'tabs', (SELECT jsonb_object_agg(tab_code, enabled) FROM mat.tenant_tab),
                         'field_rules', (SELECT jsonb_agg(jsonb_build_object('field', field_code, 'type', device_type_code, 'rule', rule)) FROM mat.field_rule)),
                       :note, true, :by""").param("v", version).param("note", AssetController.blank(note)).param("by", me.getUserId()).update();
        long job = jdbc.sql("INSERT INTO mat.golive_job(tenant_id, started_by) VALUES (mat.current_tenant(), ?) RETURNING id")
                .param(me.getUserId()).query(Long.class).single();
        List<Long> assets = jdbc.sql("""
                SELECT a.id FROM mat.asset a WHERE a.status NOT IN ('DISPOSED')
                   AND NOT EXISTS (SELECT 1 FROM mat.maintenance_schedule s WHERE s.asset_id = a.id) ORDER BY a.id""").query(Long.class).list();
        int created = 0;
        for (Long a : assets) {
            created += schedules.createSchedules(a);
        }
        jdbc.sql("UPDATE mat.golive_job SET status = 'DONE', total = ?, processed = ?, last_asset_id = ?, message = ?, finished_at = now() WHERE id = ?")
                .params(assets.size(), assets.size(), assets.isEmpty() ? 0 : assets.get(assets.size() - 1), created + " schedules created", job).update();
        if (!"LIVE".equals(status)) {
            jdbc.sql("UPDATE mat.tenant SET status = 'LIVE', go_live_at = now(), config_version = ? WHERE id = mat.current_tenant()")
                    .param(version).update();
        } else {
            jdbc.sql("UPDATE mat.tenant SET config_version = ? WHERE id = mat.current_tenant()").param(version).update();
        }
        mark(6, "COMPLETE", me);
        ra.addFlashAttribute("message", "Configuration version " + version + " published. " + created + " maintenance schedules created for "
                + assets.size() + " assets. Sign out and in again to refresh your session.");
        return "redirect:/setup?step=6";
    }
}
