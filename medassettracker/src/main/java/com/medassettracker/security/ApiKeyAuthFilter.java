package com.medassettracker.security;

import com.medassettracker.db.ActorContext;
import com.medassettracker.db.DbContext;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.sql.Array;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;

/**
 * REST API authentication (E19-03): {@code Authorization: Bearer <key>} or {@code X-API-Key: <key>}.
 * The first 12 characters identify the key; the full key is compared as a SHA-256 hash in constant time.
 * The request then runs with a tenant-wide database context of the key's tenant.
 */
public class ApiKeyAuthFilter extends OncePerRequestFilter {

    public static final int PREFIX_LENGTH = 12;
    private final JdbcClient jdbc;

    public ApiKeyAuthFilter(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        String key = request.getHeader("X-API-Key");
        String authz = request.getHeader("Authorization");
        if (key == null && authz != null && authz.startsWith("Bearer ")) {
            key = authz.substring(7).trim();
        }
        if (key == null || key.length() < PREFIX_LENGTH + 8) {
            unauthorized(response);
            return;
        }
        List<Map<String, Object>> rows = jdbc.sql("SELECT * FROM mat.api_key_lookup(?)").param(key.substring(0, PREFIX_LENGTH))
                .query().listOfRows();
        if (rows.isEmpty() || !Boolean.TRUE.equals(rows.get(0).get("active"))
                || !MessageDigest.isEqual(sha256(key).getBytes(StandardCharsets.US_ASCII),
                ((String) rows.get(0).get("key_hash")).getBytes(StandardCharsets.US_ASCII))) {
            unauthorized(response);
            return;
        }
        Map<String, Object> row = rows.get(0);
        long tenantId = ((Number) row.get("tenant_id")).longValue();
        long keyId = ((Number) row.get("key_id")).longValue();
        List<GrantedAuthority> authorities = new ArrayList<>();
        for (String p : toStrings(row.get("permissions"))) {
            authorities.add(new SimpleGrantedAuthority("PERM_" + p));
        }
        ApiClient client = new ApiClient(keyId, tenantId, (String) row.get("tenant_code"));
        SecurityContextHolder.getContext().setAuthentication(UsernamePasswordAuthenticationToken.authenticated(client, null, authorities));
        DbContext ctx = DbContext.tenantSystem(tenantId, "api-key:" + keyId);
        try {
            ActorContext.runAs(ctx, () -> jdbc.sql("UPDATE mat.api_key SET last_used_at = now() WHERE id = ?").param(keyId).update());
            ActorContext.set(ctx);
            chain.doFilter(request, response);
        } finally {
            ActorContext.clear();
            SecurityContextHolder.clearContext();
        }
    }

    private static List<String> toStrings(Object array) {
        if (array instanceof Array a) {
            try {
                return List.of((String[]) a.getArray());
            } catch (SQLException e) {
                return List.of();
            }
        }
        return List.of();
    }

    private static void unauthorized(HttpServletResponse response) throws IOException {
        response.setStatus(401);
        response.setHeader("WWW-Authenticate", "Bearer");
        response.setContentType("application/json");
        response.getWriter().write("{\"error\":\"unauthorized\",\"message\":\"A valid API key is required\"}");
    }

    public static String sha256(String value) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    public record ApiClient(long keyId, long tenantId, String tenantCode) {
        @Override
        public String toString() {
            return "api-key:" + keyId + "@" + tenantCode;
        }
    }
}
