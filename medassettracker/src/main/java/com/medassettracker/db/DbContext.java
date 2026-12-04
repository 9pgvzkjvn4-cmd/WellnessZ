package com.medassettracker.db;

import java.util.List;

/**
 * The database session context applied to every pooled connection before use:
 * tenant (or platform), acting user and site scope. Row-level security policies read it through
 * {@code mat.current_tenant()}, {@code mat.is_platform()} and {@code mat.site_ids()}.
 */
public record DbContext(Long tenantId, boolean platform, Long userId, String login, boolean allSites, List<Long> siteIds) {

    public static DbContext platform(Long userId, String login) {
        return new DbContext(null, true, userId, login, true, List.of());
    }

    public static DbContext tenant(long tenantId, Long userId, String login, boolean allSites, List<Long> siteIds) {
        return new DbContext(tenantId, false, userId, login, allSites, siteIds == null ? List.of() : List.copyOf(siteIds));
    }

    /** Tenant-wide system context (background jobs, API keys): all sites of one tenant. */
    public static DbContext tenantSystem(long tenantId, String login) {
        return new DbContext(tenantId, false, null, login, true, List.of());
    }
}
