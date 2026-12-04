package com.medassettracker.config;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.ApplicationContext;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;

/**
 * Scripted migration step (E24-04): start the WAR with {@code --mat.migrate-only=true}; Flyway runs during start-up as
 * mat_owner, then the process exits with status 0. Used by database/scripts/db-migrate.sh before Tomcat is (re)started
 * with MAT_FLYWAY_ENABLED=false, so the long-running application never needs the owner password.
 */
@Component
@Order(Integer.MIN_VALUE)
@ConditionalOnProperty(name = "mat.migrate-only", havingValue = "true")
public class MigrateOnlyRunner implements ApplicationRunner {

    private static final Logger LOG = LoggerFactory.getLogger(MigrateOnlyRunner.class);
    private final ApplicationContext context;

    public MigrateOnlyRunner(ApplicationContext context) {
        this.context = context;
    }

    @Override
    public void run(ApplicationArguments args) {
        LOG.info("Migrations applied (migrate-only mode) - exiting.");
        System.exit(SpringApplication.exit(context, () -> 0));
    }
}
