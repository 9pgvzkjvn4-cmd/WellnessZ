package com.medassettracker.service;

import com.medassettracker.config.MatProperties;
import com.medassettracker.web.BusinessRuleException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.security.SecureRandom;
import java.util.List;
import java.util.Locale;

/** User administration (E02, E07): passwords are BCrypt-hashed in the application; the database never sees clear text. */
@Service
public class UserService {

    private static final String ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!#%+=";
    private static final SecureRandom RANDOM = new SecureRandom();

    private final JdbcClient jdbc;
    private final PasswordEncoder encoder;
    private final MatProperties props;

    public UserService(JdbcClient jdbc, PasswordEncoder encoder, MatProperties props) {
        this.jdbc = jdbc;
        this.encoder = encoder;
        this.props = props;
    }

    public static String temporaryPassword() {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < 16; i++) {
            sb.append(ALPHABET.charAt(RANDOM.nextInt(ALPHABET.length())));
        }
        return sb.toString();
    }

    /** Minimum length plus at least three character classes; must not contain the user name (E02-05). */
    public void checkPolicy(String password, String username) {
        int min = props.security().minPasswordLength();
        if (password == null || password.length() < min) {
            throw new BusinessRuleException("The password must have at least " + min + " characters.");
        }
        int classes = 0;
        if (password.chars().anyMatch(Character::isUpperCase)) classes++;
        if (password.chars().anyMatch(Character::isLowerCase)) classes++;
        if (password.chars().anyMatch(Character::isDigit)) classes++;
        if (password.chars().anyMatch(c -> !Character.isLetterOrDigit(c))) classes++;
        if (classes < 3) {
            throw new BusinessRuleException("Use at least three of: upper case, lower case, digits, symbols.");
        }
        if (username != null && password.toLowerCase(Locale.ROOT).contains(username.toLowerCase(Locale.ROOT))) {
            throw new BusinessRuleException("The password must not contain the user name.");
        }
    }

    /** Create a user in the given tenant (null = platform user). Returns the temporary password to hand over once. */
    @Transactional
    public String create(Long tenantId, String username, String displayName, String email, List<String> roles, boolean allSites,
                         List<Long> siteIds, Long grantedBy) {
        String u = username == null ? "" : username.trim().toLowerCase(Locale.ROOT);
        if (!u.matches("[a-z0-9._-]{2,64}")) {
            throw new BusinessRuleException("User name: 2-64 characters, letters, digits, dot, dash or underscore.");
        }
        if (displayName == null || displayName.isBlank()) {
            throw new BusinessRuleException("Display name is required.");
        }
        if (roles == null || roles.isEmpty()) {
            throw new BusinessRuleException("Choose at least one role.");
        }
        String temp = temporaryPassword();
        long id = jdbc.sql("""
                INSERT INTO mat.app_user(tenant_id, username, display_name, email, password_hash, must_change_password, all_sites, is_demo)
                VALUES (?, ?, ?, ?, ?, true, ?, false) RETURNING id""")
                .params(tenantId, u, displayName.trim(), blank(email), encoder.encode(temp), allSites).query(Long.class).single();
        setRoles(id, tenantId, roles, grantedBy);
        setSites(id, tenantId, allSites ? List.of() : siteIds);
        return temp;
    }

    @Transactional
    public void update(long userId, String displayName, String email, List<String> roles, boolean allSites, List<Long> siteIds,
                       String status, Long grantedBy) {
        Long tenantId = jdbc.sql("SELECT tenant_id FROM mat.app_user WHERE id = ?").param(userId).query(Long.class).single();
        if (roles == null || roles.isEmpty()) {
            throw new BusinessRuleException("Choose at least one role.");
        }
        jdbc.sql("UPDATE mat.app_user SET display_name = ?, email = ?, all_sites = ?, status = ?, updated_at = now() WHERE id = ?")
                .params(displayName.trim(), blank(email), allSites, "DISABLED".equals(status) ? "DISABLED" : "ACTIVE", userId).update();
        setRoles(userId, tenantId, roles, grantedBy);
        setSites(userId, tenantId, allSites ? List.of() : siteIds);
    }

    private void setRoles(long userId, Long tenantId, List<String> roles, Long grantedBy) {
        jdbc.sql("DELETE FROM mat.user_role WHERE user_id = ?").param(userId).update();
        for (String r : roles) {
            jdbc.sql("INSERT INTO mat.user_role(user_id, tenant_id, role_code, granted_by) VALUES (?, ?, ?, ?)")
                    .params(userId, tenantId, r, grantedBy).update();
        }
    }

    private void setSites(long userId, Long tenantId, List<Long> siteIds) {
        if (tenantId == null) {
            return;
        }
        jdbc.sql("DELETE FROM mat.user_site WHERE user_id = ?").param(userId).update();
        for (Long s : siteIds == null ? List.<Long>of() : siteIds) {
            jdbc.sql("INSERT INTO mat.user_site(user_id, site_id, tenant_id) VALUES (?, ?, ?)").params(userId, s, tenantId).update();
        }
    }

    @Transactional
    public String resetPassword(long userId) {
        String temp = temporaryPassword();
        jdbc.sql("SELECT mat.set_password_hash(?, ?, true)").params(userId, encoder.encode(temp)).query().singleRow();
        jdbc.sql("UPDATE mat.app_user SET failed_attempts = 0, locked_until = NULL WHERE id = ?").param(userId).update();
        return temp;
    }

    @Transactional
    public void unlock(long userId) {
        jdbc.sql("UPDATE mat.app_user SET failed_attempts = 0, locked_until = NULL WHERE id = ?").param(userId).update();
    }

    @Transactional
    public void changeOwnPassword(long userId, String username, String current, String next, String confirm) {
        String hash = jdbc.sql("SELECT password_hash FROM mat.app_user WHERE id = ?").param(userId).query(String.class).single();
        if (current == null || !encoder.matches(current, hash)) {
            throw new BusinessRuleException("The current password is not correct.");
        }
        if (next == null || !next.equals(confirm)) {
            throw new BusinessRuleException("The new passwords do not match.");
        }
        if (encoder.matches(next, hash)) {
            throw new BusinessRuleException("Choose a password different from the current one.");
        }
        checkPolicy(next, username);
        jdbc.sql("SELECT mat.set_password_hash(?, ?, false)").params(userId, encoder.encode(next)).query().singleRow();
    }

    private static String blank(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }
}
