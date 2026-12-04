package com.medassettracker.web;

import jakarta.servlet.http.HttpServletRequest;

import java.net.URI;

/** Small helpers for controllers. */
public final class Pages {

    private Pages() {
    }

    /** Same-origin path of the referring page (without context path), or "/" - never an external URL. */
    public static String back(HttpServletRequest request) {
        String ref = request.getHeader("Referer");
        if (ref != null) {
            try {
                URI uri = URI.create(ref);
                String host = request.getServerName();
                if (uri.getHost() == null || uri.getHost().equalsIgnoreCase(host)) {
                    String path = uri.getRawPath() == null ? "/" : uri.getRawPath();
                    String ctx = request.getContextPath();
                    if (!ctx.isEmpty() && path.startsWith(ctx)) {
                        path = path.substring(ctx.length());
                    }
                    if (!path.startsWith("/") || path.startsWith("//")) {
                        return "/";
                    }
                    return path + (uri.getRawQuery() == null ? "" : "?" + uri.getRawQuery());
                }
            } catch (IllegalArgumentException ignored) {
                // fall through
            }
        }
        return "/";
    }

    public static int page(Integer p) {
        return p == null || p < 0 ? 0 : p;
    }
}
