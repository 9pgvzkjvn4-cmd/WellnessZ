package com.medassettracker.web;

import com.medassettracker.security.ApiKeyAuthFilter;
import com.medassettracker.security.MatUser;
import com.medassettracker.service.UserService;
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

import java.security.SecureRandom;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;

import static org.springframework.http.HttpStatus.NOT_FOUND;

/** Facility administration: users, roles and site scope (E02, E07) and API keys (E19-03). */
@Controller
public class AdminController {

    private static final SecureRandom RANDOM = new SecureRandom();
    private static final String B62 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
    private final JdbcClient jdbc;
    private final UserService users;

    public AdminController(JdbcClient jdbc, UserService users) {
        this.jdbc = jdbc;
        this.users = users;
    }

    @GetMapping("/admin/users")
    @PreAuthorize("hasAuthority('PERM_USER_MANAGE')")
    public String list(Model model) {
        model.addAttribute("rows", jdbc.sql("""
                SELECT u.id, u.username, u.display_name, u.email, u.status, u.all_sites, u.is_demo, u.last_login_at,
                       (u.locked_until > now()) AS locked, u.failed_attempts,
                       (SELECT string_agg(r.role_code, ', ' ORDER BY r.role_code) FROM mat.user_role r WHERE r.user_id = u.id) AS roles,
                       (SELECT count(*) FROM mat.user_site s WHERE s.user_id = u.id) AS site_count
                  FROM mat.app_user u WHERE u.tenant_id IS NOT NULL ORDER BY u.username""").query().listOfRows());
        return "admin/users";
    }

    @GetMapping({"/admin/users/new", "/admin/users/{id}"})
    @PreAuthorize("hasAuthority('PERM_USER_MANAGE')")
    public String form(@PathVariable(required = false) Long id, Model model) {
        if (id != null) {
            model.addAttribute("u", jdbc.sql("SELECT * FROM mat.app_user WHERE id = ? AND tenant_id IS NOT NULL").param(id).query().listOfRows()
                    .stream().findFirst().orElseThrow(() -> new ResponseStatusException(NOT_FOUND)));
            model.addAttribute("userRoles", jdbc.sql("SELECT role_code FROM mat.user_role WHERE user_id = ?").param(id).query(String.class).list());
            model.addAttribute("userSites", jdbc.sql("SELECT site_id FROM mat.user_site WHERE user_id = ?").param(id).query(Long.class).list());
        } else {
            model.addAttribute("userRoles", List.of());
            model.addAttribute("userSites", List.of());
        }
        model.addAttribute("roles", jdbc.sql("""
                SELECT r.code, r.name, r.group_name, r.network_role FROM mat.role_template r
                 WHERE r.scope = 'TENANT'
                   AND coalesce((SELECT tr.enabled FROM mat.tenant_role tr WHERE tr.role_code = r.code AND tr.is_current), true)
                 ORDER BY r.group_name, r.sort_order""").query().listOfRows());
        model.addAttribute("sites", jdbc.sql("SELECT id, code, name FROM mat.site ORDER BY code").query().listOfRows());
        return "admin/user-form";
    }

    @PostMapping("/admin/users")
    @PreAuthorize("hasAuthority('PERM_USER_MANAGE')")
    public String create(@RequestParam String username, @RequestParam String displayName, @RequestParam(required = false) String email,
                         @RequestParam(required = false) List<String> roles, @RequestParam(defaultValue = "false") boolean allSites,
                         @RequestParam(required = false) List<Long> sites, @AuthenticationPrincipal MatUser me, RedirectAttributes ra) {
        String temp = users.create(me.getTenantId(), username, displayName, email, roles, allSites, sites, me.getUserId());
        ra.addFlashAttribute("message", "User " + username.trim().toLowerCase() + "@" + me.getTenantCode()
                + " created. Temporary password (shown once, must be changed at first sign-in): " + temp);
        return "redirect:/admin/users";
    }

    @PostMapping("/admin/users/{id}")
    @PreAuthorize("hasAuthority('PERM_USER_MANAGE')")
    public String update(@PathVariable long id, @RequestParam String displayName, @RequestParam(required = false) String email,
                         @RequestParam(required = false) List<String> roles, @RequestParam(defaultValue = "false") boolean allSites,
                         @RequestParam(required = false) List<Long> sites, @RequestParam(defaultValue = "ACTIVE") String status,
                         @AuthenticationPrincipal MatUser me, RedirectAttributes ra) {
        if (id == me.getUserId() && "DISABLED".equals(status)) {
            throw new BusinessRuleException("You cannot disable your own account.");
        }
        users.update(id, displayName, email, roles, allSites, sites, status, me.getUserId());
        ra.addFlashAttribute("message", "User saved. Role changes apply at the user's next sign-in.");
        return "redirect:/admin/users";
    }

    @PostMapping("/admin/users/{id}/reset")
    @PreAuthorize("hasAuthority('PERM_USER_MANAGE')")
    public String reset(@PathVariable long id, RedirectAttributes ra) {
        ra.addFlashAttribute("message", "Password reset. Temporary password (shown once): " + users.resetPassword(id));
        return "redirect:/admin/users";
    }

    @PostMapping("/admin/users/{id}/unlock")
    @PreAuthorize("hasAuthority('PERM_USER_MANAGE')")
    public String unlock(@PathVariable long id, RedirectAttributes ra) {
        users.unlock(id);
        ra.addFlashAttribute("message", "Account unlocked.");
        return "redirect:/admin/users";
    }

    // ---------------- API keys ----------------

    @GetMapping("/admin/api-keys")
    @PreAuthorize("hasAuthority('PERM_API_KEY_MANAGE')")
    public String keys(Model model) {
        model.addAttribute("rows", jdbc.sql("""
                SELECT k.id, k.name, k.key_prefix, array_to_string(k.permissions, ', ') AS permissions, k.created_at, k.expires_at,
                       k.last_used_at, k.revoked_at, u.display_name AS created_by_name
                  FROM mat.api_key k LEFT JOIN mat.app_user u ON u.id = k.created_by ORDER BY k.created_at DESC""").query().listOfRows());
        model.addAttribute("hooks", jdbc.sql("""
                SELECT id, name, url, array_to_string(event_types, ', ') AS events, active,
                       (SELECT count(*) FROM mat.webhook_delivery d WHERE d.subscription_id = w.id AND d.status = 'DELIVERED') AS delivered,
                       (SELECT count(*) FROM mat.webhook_delivery d WHERE d.subscription_id = w.id AND d.status <> 'DELIVERED') AS failed
                  FROM mat.webhook_subscription w ORDER BY id""").query().listOfRows());
        return "admin/api-keys";
    }

    @PostMapping("/admin/api-keys")
    @PreAuthorize("hasAuthority('PERM_API_KEY_MANAGE')")
    public String createKey(@RequestParam String name, @RequestParam(defaultValue = "false") boolean write,
                            @RequestParam(required = false) LocalDate expires, @AuthenticationPrincipal MatUser me, RedirectAttributes ra) {
        StringBuilder sb = new StringBuilder("matk_");
        for (int i = 0; i < 40; i++) {
            sb.append(B62.charAt(RANDOM.nextInt(B62.length())));
        }
        String key = sb.toString();
        jdbc.sql("""
                INSERT INTO mat.api_key(tenant_id, name, key_prefix, key_hash, permissions, created_by, expires_at)
                VALUES (mat.current_tenant(), ?, ?, ?, ?, ?, ?)""")
                .params(name.trim(), key.substring(0, ApiKeyAuthFilter.PREFIX_LENGTH), ApiKeyAuthFilter.sha256(key),
                        write ? new String[]{"API_READ", "API_WRITE"} : new String[]{"API_READ"}, me.getUserId(),
                        expires == null ? null : java.sql.Timestamp.valueOf(expires.atStartOfDay()))
                .update();
        ra.addFlashAttribute("message", "API key created. Copy it now - it is not stored and cannot be shown again: " + key);
        return "redirect:/admin/api-keys";
    }

    @PostMapping("/admin/api-keys/{id}/revoke")
    @PreAuthorize("hasAuthority('PERM_API_KEY_MANAGE')")
    public String revoke(@PathVariable long id, RedirectAttributes ra) {
        jdbc.sql("UPDATE mat.api_key SET revoked_at = now() WHERE id = ? AND revoked_at IS NULL").param(id).update();
        ra.addFlashAttribute("message", "API key revoked.");
        return "redirect:/admin/api-keys";
    }

    @PostMapping("/admin/webhooks")
    @PreAuthorize("hasAuthority('PERM_API_KEY_MANAGE')")
    public String createHook(@RequestParam String name, @RequestParam String url, @RequestParam(required = false) List<String> events,
                             @AuthenticationPrincipal MatUser me, RedirectAttributes ra) {
        if (!url.matches("https?://[^\\s]{3,500}")) {
            throw new BusinessRuleException("Enter an http(s) URL.");
        }
        String secret = UserService.temporaryPassword() + UserService.temporaryPassword();
        jdbc.sql("""
                INSERT INTO mat.webhook_subscription(tenant_id, name, url, secret, event_types, active, created_by)
                VALUES (mat.current_tenant(), ?, ?, ?, ?, true, ?)""")
                .params(name.trim(), url.trim(), secret, events == null ? new String[]{"workorder.closed"} : events.toArray(String[]::new), me.getUserId())
                .update();
        ra.addFlashAttribute("message", "Webhook created. Signing secret (HMAC-SHA256, header X-MAT-Signature), shown once: " + secret);
        return "redirect:/admin/api-keys";
    }

    @PostMapping("/admin/webhooks/{id}/toggle")
    @PreAuthorize("hasAuthority('PERM_API_KEY_MANAGE')")
    public String toggleHook(@PathVariable long id) {
        jdbc.sql("UPDATE mat.webhook_subscription SET active = NOT active WHERE id = ?").param(id).update();
        return "redirect:/admin/api-keys";
    }

    static Map<String, Object> none() {
        return Map.of();
    }
}
