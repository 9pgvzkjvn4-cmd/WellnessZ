package com.medassettracker.security;

import com.medassettracker.db.DbContext;
import org.springframework.security.core.CredentialsContainer;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.userdetails.UserDetails;

import java.io.Serial;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.Set;

/** Authenticated user loaded from {@code mat.app_user}; authorities are {@code ROLE_x} and {@code PERM_x}. */
public class MatUser implements UserDetails, CredentialsContainer {

    @Serial
    private static final long serialVersionUID = 1L;

    private final long userId;
    private final Long tenantId;
    private final String tenantCode;
    private final String tenantStatus;
    private final String username;
    private final String displayName;
    private final String locale;
    private final boolean allSites;
    private final List<Long> siteIds;
    private final Set<String> roles;
    private final Set<String> permissions;
    private final boolean demo;
    private boolean mustChangePassword;
    private String passwordHash;

    public MatUser(long userId, Long tenantId, String tenantCode, String tenantStatus, String username, String displayName,
                   String locale, boolean allSites, List<Long> siteIds, Set<String> roles, Set<String> permissions,
                   boolean demo, boolean mustChangePassword) {
        this.userId = userId;
        this.tenantId = tenantId;
        this.tenantCode = tenantCode;
        this.tenantStatus = tenantStatus;
        this.username = username;
        this.displayName = displayName;
        this.locale = locale;
        this.allSites = allSites;
        this.siteIds = List.copyOf(siteIds);
        this.roles = Set.copyOf(roles);
        this.permissions = Set.copyOf(permissions);
        this.demo = demo;
        this.mustChangePassword = mustChangePassword;
    }

    public DbContext dbContext() {
        return isPlatform() ? DbContext.platform(userId, getUsername())
                : DbContext.tenant(tenantId, userId, getUsername(), allSites, siteIds);
    }

    public boolean isPlatform() {
        return tenantId == null;
    }

    public boolean has(String permission) {
        return permissions.contains(permission);
    }

    @Override
    public Collection<? extends GrantedAuthority> getAuthorities() {
        List<GrantedAuthority> list = new ArrayList<>();
        roles.forEach(r -> list.add(new SimpleGrantedAuthority("ROLE_" + r)));
        permissions.forEach(p -> list.add(new SimpleGrantedAuthority("PERM_" + p)));
        list.add(new SimpleGrantedAuthority(isPlatform() ? "SCOPE_PLATFORM" : "SCOPE_TENANT"));
        return list;
    }

    /** Login name as typed: {@code name@FACILITYCODE}. */
    @Override
    public String getUsername() {
        return username + "@" + tenantCode;
    }

    @Override
    public String getPassword() {
        return passwordHash;
    }

    @Override
    public void eraseCredentials() {
        passwordHash = null;
    }

    public long getUserId() { return userId; }
    public Long getTenantId() { return tenantId; }
    public String getTenantCode() { return tenantCode; }
    public String getTenantStatus() { return tenantStatus; }
    public String getShortName() { return username; }
    public String getDisplayName() { return displayName; }
    public String getLocale() { return locale; }
    public boolean isAllSites() { return allSites; }
    public List<Long> getSiteIds() { return siteIds; }
    public Set<String> getRoles() { return roles; }
    public Set<String> getPermissions() { return permissions; }
    public boolean isDemo() { return demo; }
    public boolean isMustChangePassword() { return mustChangePassword; }
    public void setMustChangePassword(boolean v) { this.mustChangePassword = v; }

    @Override
    public boolean equals(Object o) {
        return o instanceof MatUser other && other.userId == userId;
    }

    @Override
    public int hashCode() {
        return Long.hashCode(userId);
    }
}
