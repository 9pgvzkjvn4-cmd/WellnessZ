package com.medassettracker.db;

import org.springframework.jdbc.datasource.DelegatingDataSource;

import javax.sql.DataSource;
import java.lang.reflect.InvocationHandler;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Proxy;
import java.sql.Array;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.Optional;

/**
 * Wraps the connection pool. On checkout the current {@link DbContext} is written into the
 * PostgreSQL session ({@code mat.set_tenant}/{@code mat.set_platform} + {@code mat.set_actor});
 * on close it is cleared ({@code mat.clear_context}) before the connection returns to the pool,
 * so a pooled connection never carries one tenant's context into another request (E04-03).
 */
public class TenantContextDataSource extends DelegatingDataSource {

    public TenantContextDataSource(DataSource target) {
        super(target);
    }

    @Override
    public Connection getConnection() throws SQLException {
        return prepare(super.getConnection());
    }

    @Override
    public Connection getConnection(String username, String password) throws SQLException {
        return prepare(super.getConnection(username, password));
    }

    private Connection prepare(Connection raw) throws SQLException {
        Optional<DbContext> ctx = ActorContext.current();
        try {
            if (ctx.isPresent()) {
                apply(raw, ctx.get());
            } else {
                clear(raw);
            }
        } catch (SQLException | RuntimeException e) {
            raw.close();
            throw e;
        }
        return (Connection) Proxy.newProxyInstance(Connection.class.getClassLoader(), new Class<?>[]{Connection.class},
                new ClearingHandler(raw));
    }

    static void apply(Connection c, DbContext ctx) throws SQLException {
        boolean auto = c.getAutoCommit();
        if (!auto) {
            c.setAutoCommit(true);
        }
        try {
            if (ctx.platform()) {
                try (Statement st = c.createStatement()) {
                    st.execute("SELECT mat.set_platform()");
                }
            } else {
                try (PreparedStatement ps = c.prepareStatement("SELECT mat.set_tenant(?)")) {
                    ps.setLong(1, ctx.tenantId());
                    ps.execute();
                }
            }
            try (PreparedStatement ps = c.prepareStatement("SELECT mat.set_actor(?, ?, ?, ?)")) {
                if (ctx.userId() == null) {
                    ps.setNull(1, java.sql.Types.BIGINT);
                } else {
                    ps.setLong(1, ctx.userId());
                }
                ps.setString(2, ctx.login());
                ps.setBoolean(3, ctx.allSites());
                Array sites = c.createArrayOf("bigint", ctx.siteIds().toArray());
                ps.setArray(4, sites);
                ps.execute();
            }
        } finally {
            if (!auto) {
                c.setAutoCommit(false);
            }
        }
    }

    static void clear(Connection c) throws SQLException {
        boolean auto = c.getAutoCommit();
        if (!auto) {
            // never leave a half-finished transaction holding the context function call
            c.rollback();
            c.setAutoCommit(true);
        }
        try (Statement st = c.createStatement()) {
            st.execute("SELECT mat.clear_context()");
        } finally {
            if (!auto) {
                c.setAutoCommit(false);
            }
        }
    }

    private static final class ClearingHandler implements InvocationHandler {
        private final Connection target;
        private boolean closed;

        ClearingHandler(Connection target) {
            this.target = target;
        }

        @Override
        public Object invoke(Object proxy, java.lang.reflect.Method method, Object[] args) throws Throwable {
            switch (method.getName()) {
                case "close" -> {
                    if (!closed) {
                        closed = true;
                        try {
                            if (!target.isClosed()) {
                                clear(target);
                            }
                        } catch (SQLException e) {
                            // a connection whose context cannot be cleared must not be reused
                            target.unwrap(Connection.class).abort(Runnable::run);
                        } finally {
                            target.close();
                        }
                    }
                    return null;
                }
                case "isClosed" -> {
                    return closed || target.isClosed();
                }
                case "unwrap" -> {
                    if (((Class<?>) args[0]).isInstance(proxy)) {
                        return proxy;
                    }
                }
                case "equals" -> {
                    return proxy == args[0];
                }
                case "hashCode" -> {
                    return System.identityHashCode(proxy);
                }
                default -> {
                }
            }
            try {
                return method.invoke(target, args);
            } catch (InvocationTargetException e) {
                throw e.getTargetException();
            }
        }
    }
}
