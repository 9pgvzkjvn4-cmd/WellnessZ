package com.medassettracker.security;

import com.medassettracker.config.MatProperties;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.authentication.AuthenticationProvider;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.authentication.DisabledException;
import org.springframework.security.authentication.LockedException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.AuthenticationException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.authentication.WebAuthenticationDetails;
import org.springframework.stereotype.Component;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

/**
 * Authenticates {@code name@FACILITYCODE} against {@code mat.app_user} (E02-01..E02-04).
 * Lookups and failure counting run through SECURITY DEFINER functions, so no tenant context is needed
 * before login. Lockout after N failures for M minutes; generic error message for every failure.
 */
@Component
public class DbAuthenticationProvider implements AuthenticationProvider {

    private static final Logger log = LoggerFactory.getLogger(DbAuthenticationProvider.class);

    private final JdbcClient jdbc;
    private final PasswordEncoder encoder;
    private final MatProperties props;
    /** BCrypt of a random value: keeps response timing equal for unknown users. */
    private final String dummyHash;

    public DbAuthenticationProvider(JdbcClient jdbc, PasswordEncoder encoder, MatProperties props) {
        this.jdbc = jdbc;
        this.encoder = encoder;
        this.props = props;
        this.dummyHash = encoder.encode(java.util.UUID.randomUUID().toString());
    }

    @Override
    public Authentication authenticate(Authentication authentication) throws AuthenticationException {
        String login = String.valueOf(authentication.getPrincipal()).trim();
        String password = authentication.getCredentials() == null ? "" : authentication.getCredentials().toString();
        String ip = authentication.getDetails() instanceof WebAuthenticationDetails d ? d.getRemoteAddress() : null;

        if (!login.matches("(?i)[a-z0-9._-]{2,64}@[a-z0-9]{2,12}")) {
            encoder.matches(password, dummyHash);
            throw new BadCredentialsException("bad credentials");
        }
        Optional<Map<String, Object>> found = jdbc.sql("SELECT * FROM mat.auth_lookup(?)").param(login.toLowerCase(Locale.ROOT))
                .query().listOfRows().stream().findFirst();
        if (found.isEmpty()) {
            encoder.matches(password, dummyHash);
            throw new BadCredentialsException("bad credentials");
        }
        Map<String, Object> u = found.get();
        long userId = ((Number) u.get("user_id")).longValue();

        Timestamp lockedUntil = (Timestamp) u.get("locked_until");
        if (lockedUntil != null && lockedUntil.toInstant().isAfter(Instant.now())) {
            throw new LockedException("locked");
        }
        if (!encoder.matches(password, (String) u.get("password_hash"))) {
            Boolean locked = jdbc.sql("SELECT mat.auth_failure(?, ?, ?, ?)")
                    .params(userId, props.security().maxFailedAttempts(), props.security().lockMinutes(), ip)
                    .query(Boolean.class).single();
            if (Boolean.TRUE.equals(locked)) {
                log.warn("Account locked after repeated failures: {}", login);
                throw new LockedException("locked");
            }
            throw new BadCredentialsException("bad credentials");
        }
        if (!"ACTIVE".equals(u.get("status"))) {
            throw new DisabledException("disabled");
        }
        String tenantStatus = (String) u.get("tenant_status");
        if ("SUSPENDED".equals(tenantStatus) || "ARCHIVED".equals(tenantStatus)) {
            throw new DisabledException("tenant not active");
        }

        jdbc.sql("SELECT mat.auth_success(?, ?)").params(userId, ip).query().singleRow();
        Set<String> roles = new HashSet<>(jdbc.sql("SELECT * FROM mat.auth_user_roles(?)").param(userId).query(String.class).list());
        Set<String> perms = new HashSet<>(jdbc.sql("SELECT * FROM mat.auth_user_permissions(?)").param(userId).query(String.class).list());
        List<Long> sites = jdbc.sql("SELECT * FROM mat.auth_user_sites(?)").param(userId).query(Long.class).list();
        Number tenantId = (Number) u.get("tenant_id");

        MatUser user = new MatUser(userId, tenantId == null ? null : tenantId.longValue(), (String) u.get("tenant_code"), tenantStatus,
                (String) u.get("username"), (String) u.get("display_name"), (String) u.get("locale"),
                Boolean.TRUE.equals(u.get("all_sites")), sites, roles, perms,
                Boolean.TRUE.equals(u.get("is_demo")), Boolean.TRUE.equals(u.get("must_change_password")));
        UsernamePasswordAuthenticationToken result = UsernamePasswordAuthenticationToken.authenticated(user, null, user.getAuthorities());
        result.setDetails(authentication.getDetails());
        return result;
    }

    @Override
    public boolean supports(Class<?> authentication) {
        return UsernamePasswordAuthenticationToken.class.isAssignableFrom(authentication);
    }
}
