package com.medassettracker.config;

import com.medassettracker.db.ActorContext;
import com.medassettracker.db.DbContext;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.env.Environment;
import org.springframework.core.env.Profiles;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * Pre-production must never run with demo identities (E25-04): startup fails if any demo user or demo tenant exists,
 * or if the dev profile is combined with preprod.
 */
@Component
public class EnvironmentGuard implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger(EnvironmentGuard.class);
    private final Environment env;
    private final JdbcClient jdbc;

    public EnvironmentGuard(Environment env, JdbcClient jdbc) {
        this.env = env;
        this.jdbc = jdbc;
    }

    @Override
    public void run(ApplicationArguments args) {
        long demoUsers = ActorContext.callAs(DbContext.platform(null, "startup-guard"), () -> jdbc.sql(
                "SELECT (SELECT count(*) FROM mat.app_user WHERE is_demo) + (SELECT count(*) FROM mat.tenant WHERE is_demo)")
                .query(Long.class).single());
        if (env.acceptsProfiles(Profiles.of("preprod"))) {
            if (env.acceptsProfiles(Profiles.of("dev", "local", "sandbox"))) {
                throw new IllegalStateException("The preprod profile cannot be combined with dev, local or sandbox");
            }
            if (demoUsers > 0) {
                throw new IllegalStateException("Refusing to start in preprod: " + demoUsers
                        + " demo users/tenants exist. Pre-production databases must be built without db/demo migrations.");
            }
            log.info("Pre-production guard passed: no demo identities present");
        } else if (demoUsers > 0) {
            log.warn("DEMO DATA PRESENT ({} demo users/tenants) - development use only. Demo password is 'dev'.", demoUsers);
        }
    }
}
