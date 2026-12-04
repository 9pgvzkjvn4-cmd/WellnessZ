package com.medassettracker.db;

import com.medassettracker.security.MatUser;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;

import java.util.Optional;
import java.util.function.Supplier;

/**
 * Resolves the {@link DbContext} for the current thread: an explicit override (jobs, API-key requests)
 * wins, otherwise the logged-in {@link MatUser}. No context means the database returns no tenant rows.
 */
public final class ActorContext {

    private static final ThreadLocal<DbContext> OVERRIDE = new ThreadLocal<>();

    private ActorContext() {
    }

    public static Optional<DbContext> current() {
        DbContext override = OVERRIDE.get();
        if (override != null) {
            return Optional.of(override);
        }
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth != null && auth.getPrincipal() instanceof MatUser user) {
            return Optional.of(user.dbContext());
        }
        return Optional.empty();
    }

    public static <T> T callAs(DbContext ctx, Supplier<T> work) {
        DbContext previous = OVERRIDE.get();
        OVERRIDE.set(ctx);
        try {
            return work.get();
        } finally {
            if (previous == null) {
                OVERRIDE.remove();
            } else {
                OVERRIDE.set(previous);
            }
        }
    }

    public static void runAs(DbContext ctx, Runnable work) {
        callAs(ctx, () -> {
            work.run();
            return null;
        });
    }

    public static void set(DbContext ctx) {
        OVERRIDE.set(ctx);
    }

    public static void clear() {
        OVERRIDE.remove();
    }
}
