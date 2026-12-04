package com.medassettracker.db;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.testcontainers.containers.Container.ExecResult;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.utility.MountableFile;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.time.Duration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * Integration test against the real engine (Percona Distribution for PostgreSQL 17 with pg_tde and pgaudit):
 * runs the bootstrap scripts with psql, applies all Flyway migrations plus the dev demo data as mat_owner, then checks
 * tenant isolation and the immutability rules as the runtime role mat_app.
 * Run with: mvn -Pit test   (needs Docker)
 */
@Tag("container")
class DatabaseIsolationContainerTest {

    private static final String IMAGE = "percona/percona-distribution-postgresql:17";
    private static GenericContainer<?> pg;
    private static String url;

    @BeforeAll
    static void start() throws Exception {
        pg = new GenericContainer<>(IMAGE)
                .withEnv("POSTGRES_PASSWORD", "postgres")
                .withCommand("-c", "shared_preload_libraries=pg_tde,pgaudit")
                .withExposedPorts(5432)
                .withCopyFileToContainer(MountableFile.forHostPath("database/bootstrap"), "/tmp/bootstrap")
                .waitingFor(Wait.forSuccessfulCommand("pg_isready -U postgres -h 127.0.0.1"))
                .withStartupTimeout(Duration.ofMinutes(3));
        pg.start();
        psql("postgres", "-v", "mat_owner_pw=owner_it", "-v", "mat_app_pw=app_it", "-v", "mat_reporting_pw=rpt_it",
                "-v", "db_name=medassettracker", "-f", "/tmp/bootstrap/00_cluster_roles.sql");
        psql("medassettracker", "-v", "tde_keyring=/data/db/pg_tde_keyring.per", "-f", "/tmp/bootstrap/01_extensions_tde.sql");
        url = "jdbc:postgresql://" + pg.getHost() + ":" + pg.getMappedPort(5432) + "/medassettracker";
        Flyway.configure().dataSource(url, "mat_owner", "owner_it").schemas("mat").defaultSchema("mat").createSchemas(true)
                .placeholderReplacement(false).locations("classpath:db/migration", "classpath:db/demo").load().migrate();
    }

    private static void psql(String db, String... args) throws Exception {
        String[] cmd = new String[6 + args.length];
        System.arraycopy(new String[]{"psql", "-U", "postgres", "-d", db, "-vON_ERROR_STOP=1", "-q"}, 0, cmd, 0, 6);
        System.arraycopy(args, 0, cmd, 6, args.length);
        ExecResult r = pg.execInContainer(cmd);
        assertThat(r.getExitCode()).as(r.getStderr()).isZero();
    }

    @AfterAll
    static void stop() {
        if (pg != null) {
            pg.stop();
        }
    }

    /** Tenant ids are read with the superuser: the runtime role cannot even list tenants without a context. */
    private static long tenant(String code) throws SQLException {
        try (Connection c = DriverManager.getConnection(url, "postgres", "postgres"); Statement st = c.createStatement()) {
            return one(st, "SELECT id FROM mat.tenant WHERE code = '" + code + "'");
        }
    }

    private static Connection app() throws SQLException {
        return DriverManager.getConnection(url, "mat_app", "app_it");
    }

    private static long one(Statement st, String sql) throws SQLException {
        try (ResultSet rs = st.executeQuery(sql)) {
            rs.next();
            return rs.getLong(1);
        }
    }

    @Test
    void withoutContextTheAppRoleSeesNoTenantData() throws SQLException {
        try (Connection c = app(); Statement st = c.createStatement()) {
            assertThat(one(st, "SELECT count(*) FROM mat.asset")).isZero();
            assertThat(one(st, "SELECT count(*) FROM mat.work_order")).isZero();
            assertThat(one(st, "SELECT count(*) FROM mat.app_user")).isZero();
        }
    }

    @Test
    void tenantContextOnlyShowsOwnRows() throws SQLException {
        try (Connection c = app(); Statement st = c.createStatement()) {
            long gems = tenant("GEMS");
            st.execute("SELECT mat.set_tenant(" + gems + ")");
            st.execute("SELECT mat.set_actor(NULL, 'it', true, NULL)");
            long visible = one(st, "SELECT count(*) FROM mat.asset");
            assertThat(visible).isGreaterThan(1000);
            assertThat(one(st, "SELECT count(*) FROM mat.asset WHERE tenant_id <> " + gems)).isZero();
            assertThat(one(st, "SELECT count(DISTINCT tenant_id) FROM mat.work_order")).isEqualTo(1);
        }
    }

    @Test
    void cannotWriteIntoAnotherTenant() throws SQLException {
        try (Connection c = app(); Statement st = c.createStatement()) {
            long gems = tenant("GEMS");
            long samc = tenant("SAMC");
            st.execute("SELECT mat.set_tenant(" + gems + ")");
            st.execute("SELECT mat.set_actor(NULL, 'it', true, NULL)");
            assertThatThrownBy(() -> st.execute(
                    "INSERT INTO mat.service_vendor(tenant_id, name) VALUES (" + samc + ", 'cross-tenant write')"))
                    .isInstanceOf(SQLException.class).hasMessageContaining("row-level security");
        }
    }

    @Test
    void signedWorkOrdersAreImmutable() throws SQLException {
        try (Connection c = app(); Statement st = c.createStatement()) {
            long gems = tenant("GEMS");
            st.execute("SELECT mat.set_tenant(" + gems + ")");
            st.execute("SELECT mat.set_actor(NULL, 'it', true, NULL)");
            long wo = one(st, "SELECT min(id) FROM mat.work_order WHERE status = 'CLOSED' AND signed_off_by IS NOT NULL");
            assertThatThrownBy(() -> st.executeUpdate("UPDATE mat.work_order SET findings = 'tampered' WHERE id = " + wo))
                    .isInstanceOf(SQLException.class);
        }
    }

    @Test
    void auditChainVerifies() throws SQLException {
        try (Connection c = DriverManager.getConnection(url, "postgres", "postgres"); Statement st = c.createStatement()) {
            try (ResultSet rs = st.executeQuery("""
                    SELECT bool_and(v.chain_ok) FROM mat.tenant t, LATERAL mat.verify_audit_chain(t.id, NULL, NULL) v""")) {
                rs.next();
                assertThat(rs.getBoolean(1)).isTrue();
            }
        }
    }
}
