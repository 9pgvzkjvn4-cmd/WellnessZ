"""Read-only database connectors.

Interface: prove_read_only(), privileges(), tables(), columns(t), row_count(t), sample(t, cols, n),
distinct(t, col, limit), select(t, cols), server_info(), close().

* Read-only proof: the connector tries CREATE TABLE ... SMARTAUDIT_PROBE. A refusal is the expected
  outcome. If the create succeeds the connector rolls back and the caller stops the run and logs it.
* Bounded reads: row counts come from catalogue statistics where the engine has them; samples use
  TABLESAMPLE / FETCH FIRST n (sandbox: every k-th row), default 4,000 rows.
* Identifiers are only ever taken from the catalogue the connector itself returned, and are quoted.
* The password lives only in this object, in process memory, for the session. It is never logged.
"""

import math
import os
import re
import sqlite3

PROBE = "SMARTAUDIT_PROBE"


class ConnectorError(Exception):
    pass


class WriteAccessDetected(ConnectorError):
    """The write probe succeeded: the account can change data. The session must stop."""


class BaseConnector:
    engine = "base"

    def __init__(self):
        self._tables = None
        self._columns = {}

    # helpers -------------------------------------------------------------------------------
    def _check_table(self, t):
        if t not in self.tables():
            raise ConnectorError(f"unknown table {t!r}")

    def _check_cols(self, t, cols):
        known = {c["name"] for c in self.columns(t)}
        bad = [c for c in cols if c not in known]
        if bad:
            raise ConnectorError(f"unknown columns {bad} in {t}")

    def q(self, ident):
        return '"' + ident.replace('"', '""') + '"'

    def fq(self, t):
        return self.q(t)

    # interface -----------------------------------------------------------------------------
    def describe(self):
        return {"engine": self.engine}

    def close(self):
        pass


class SandboxSQLiteConnector(BaseConnector):
    """Opens a sandbox SQLite file with mode=ro and PRAGMA query_only."""

    engine = "sqlite"

    def __init__(self, path):
        super().__init__()
        if not os.path.isfile(path):
            raise ConnectorError(f"sandbox database not found: {os.path.basename(path)}")
        self.path = path
        uri = "file:" + os.path.abspath(path).replace("?", "%3f").replace("#", "%23") + "?mode=ro"
        self.con = sqlite3.connect(uri, uri=True, check_same_thread=False)
        self.con.execute("PRAGMA query_only = ON")

    def describe(self):
        return {"engine": "sqlite (sandbox)", "database": os.path.basename(self.path)}

    def prove_read_only(self):
        try:
            self.con.execute(f"CREATE TABLE {PROBE} (x INTEGER)")
        except sqlite3.Error as e:
            return {"ok": True, "detail": f"write refused: {e}"}
        try:
            self.con.rollback()
        finally:
            raise WriteAccessDetected("CREATE TABLE succeeded: the account can write")

    def privileges(self):
        return {"ok": True, "detail": "file opened read-only (mode=ro, query_only=ON)", "warnings": []}

    def server_info(self):
        return {"product": "SQLite", "version": sqlite3.sqlite_version, "read_only": True}

    def tables(self):
        if self._tables is None:
            rows = self.con.execute("SELECT name FROM sqlite_master WHERE type IN ('table','view') "
                                    "AND name NOT LIKE 'sqlite_%' ORDER BY name").fetchall()
            self._tables = [r[0] for r in rows]
        return self._tables

    def columns(self, t):
        self._check_table(t)
        if t not in self._columns:
            rows = self.con.execute(f"PRAGMA table_info({self.q(t)})").fetchall()
            self._columns[t] = [{"name": r[1], "type": (r[2] or "").upper()} for r in rows]
        return self._columns[t]

    def row_count(self, t):
        self._check_table(t)
        try:
            row = self.con.execute("SELECT stat FROM sqlite_stat1 WHERE tbl = ? LIMIT 1", (t,)).fetchone()
            if row and row[0]:
                return int(str(row[0]).split()[0])
        except sqlite3.Error:
            pass
        return self.con.execute(f"SELECT COUNT(*) FROM {self.q(t)}").fetchone()[0]

    def sample(self, t, cols, n=4000):
        self._check_table(t)
        self._check_cols(t, cols)
        if not cols:
            return []
        total = max(1, self.row_count(t))
        k = max(1, math.ceil(total / n))
        sel = ", ".join(self.q(c) for c in cols)
        return self.con.execute(f"SELECT {sel} FROM {self.q(t)} WHERE rowid % {k} = 0 LIMIT {int(n)}").fetchall()

    def distinct(self, t, col, limit=500):
        self._check_table(t)
        self._check_cols(t, [col])
        rows = self.con.execute(f"SELECT DISTINCT {self.q(col)} FROM {self.q(t)} LIMIT {int(limit) + 1}").fetchall()
        return [r[0] for r in rows]

    def select(self, t, cols, batch=5000):
        self._check_table(t)
        self._check_cols(t, cols)
        cur = self.con.execute(f"SELECT {', '.join(self.q(c) for c in cols)} FROM {self.q(t)}")
        while True:
            rows = cur.fetchmany(batch)
            if not rows:
                break
            yield from rows

    def close(self):
        try:
            self.con.close()
        except Exception:
            pass


# ---------------------------------------------------------------------------------------------
# Production DB-API connector
# ---------------------------------------------------------------------------------------------

DIALECTS = {
    "postgres": {
        "driver": "psycopg",
        "tables": "SELECT table_name FROM information_schema.tables WHERE table_schema = %(schema)s "
                  "AND table_type IN ('BASE TABLE','VIEW') ORDER BY table_name",
        "columns": "SELECT column_name, data_type FROM information_schema.columns WHERE table_schema = %(schema)s "
                   "AND table_name = %(table)s ORDER BY ordinal_position",
        "rowcount": "SELECT c.reltuples::bigint FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace "
                    "WHERE n.nspname = %(schema)s AND c.relname = %(table)s",
        "version": "SELECT version()",
        "privileges": "SELECT DISTINCT privilege_type FROM information_schema.table_privileges "
                      "WHERE grantee = current_user AND table_schema = %(schema)s",
        "readonly_session": ["SET SESSION CHARACTERISTICS AS TRANSACTION READ ONLY"],
    },
    "oracle": {
        "driver": "oracledb",
        "tables": "SELECT table_name FROM all_tables WHERE owner = :schema UNION SELECT view_name FROM all_views WHERE owner = :schema",
        "columns": "SELECT column_name, data_type FROM all_tab_columns WHERE owner = :schema AND table_name = :table ORDER BY column_id",
        "rowcount": "SELECT num_rows FROM all_tables WHERE owner = :schema AND table_name = :table",
        "version": "SELECT banner FROM v$version WHERE ROWNUM = 1",
        "privileges": "SELECT DISTINCT privilege FROM user_tab_privs WHERE owner = :schema",
        "readonly_session": ["SET TRANSACTION READ ONLY"],
    },
    "hana": {
        "driver": "hdbcli",
        "tables": "SELECT TABLE_NAME FROM SYS.TABLES WHERE SCHEMA_NAME = ? UNION SELECT VIEW_NAME FROM SYS.VIEWS WHERE SCHEMA_NAME = ?",
        "columns": "SELECT COLUMN_NAME, DATA_TYPE_NAME FROM SYS.TABLE_COLUMNS WHERE SCHEMA_NAME = ? AND TABLE_NAME = ? ORDER BY POSITION",
        "rowcount": "SELECT RECORD_COUNT FROM SYS.M_TABLES WHERE SCHEMA_NAME = ? AND TABLE_NAME = ?",
        "version": "SELECT VERSION FROM SYS.M_DATABASE",
        "privileges": "SELECT DISTINCT PRIVILEGE FROM SYS.EFFECTIVE_PRIVILEGES WHERE USER_NAME = CURRENT_USER AND SCHEMA_NAME = ?",
        "readonly_session": [],
    },
    "mssql": {
        "driver": "pyodbc",
        "tables": "SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = ? ORDER BY TABLE_NAME",
        "columns": "SELECT COLUMN_NAME, DATA_TYPE FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? "
                   "ORDER BY ORDINAL_POSITION",
        "rowcount": "SELECT SUM(p.rows) FROM sys.partitions p JOIN sys.tables t ON t.object_id = p.object_id "
                    "JOIN sys.schemas s ON s.schema_id = t.schema_id WHERE s.name = ? AND t.name = ? AND p.index_id IN (0, 1)",
        "version": "SELECT @@VERSION",
        "privileges": "SELECT DISTINCT permission_name FROM fn_my_permissions(NULL, 'DATABASE')",
        "readonly_session": [],
    },
}


def _params(engine, schema, table=None):
    if engine == "postgres":
        return {"schema": schema, "table": table}
    if engine == "oracle":
        d = {"schema": schema}
        if table is not None:
            d["table"] = table
        return d
    if engine == "hana" and table is None:
        return (schema, schema)
    return (schema,) if table is None else (schema, table)


class DBAPIConnector(BaseConnector):
    """Production connector for PostgreSQL, Oracle, SAP HANA and SQL Server.

    PostgreSQL is exercised against the dev replica shipped in deploy/database. The Oracle, HANA
    and SQL Server dialects hold the catalogue, sample and probe SQL but must be tested against a
    replica of each engine before production use.
    """

    def __init__(self, engine, host, port, database, schema, username, password, sample_rows=4000, connect_timeout=15):
        super().__init__()
        if engine not in DIALECTS:
            raise ConnectorError(f"unsupported engine {engine!r}")
        self.engine = engine
        self.d = DIALECTS[engine]
        self.schema = schema or ("public" if engine == "postgres" else "dbo" if engine == "mssql" else (username or "").upper())
        self.database = database
        self.host, self.port = host, int(port)
        self.con = self._connect(host, int(port), database, username, password, connect_timeout)
        self._readonly_set = False

    # connection --------------------------------------------------------------------------
    def _connect(self, host, port, database, username, password, timeout):
        try:
            if self.engine == "postgres":
                import psycopg
                con = psycopg.connect(host=host, port=port, dbname=database, user=username, password=password,
                                      connect_timeout=timeout, application_name="SmartAudit Desktop")
                con.autocommit = False
                return con
            if self.engine == "oracle":
                import oracledb  # thin mode: no client install
                return oracledb.connect(user=username, password=password, dsn=f"{host}:{port}/{database}")
            if self.engine == "hana":
                from hdbcli import dbapi
                return dbapi.connect(address=host, port=port, user=username, password=password, databaseName=database or None,
                                     encrypt=True, sslValidateCertificate=True)
            if self.engine == "mssql":
                import pyodbc
                cs = (f"DRIVER={{ODBC Driver 18 for SQL Server}};SERVER={host},{port};DATABASE={database};UID={username};"
                      f"PWD={password};Encrypt=yes;ApplicationIntent=ReadOnly;Connection Timeout={timeout}")
                return pyodbc.connect(cs, autocommit=False)
        except ImportError as e:
            raise ConnectorError(f"driver for {self.engine} is not installed ({e.name}); pip install it on this PC") from None
        except Exception as e:  # driver errors carry no password
            raise ConnectorError(f"connection failed: {type(e).__name__}: {str(e).splitlines()[0][:200]}") from None

    def describe(self):
        return {"engine": self.engine, "host": self.host, "port": self.port, "database": self.database, "schema": self.schema}

    def q(self, ident):
        if self.engine == "mssql":
            return "[" + ident.replace("]", "]]") + "]"
        return '"' + ident.replace('"', '""') + '"'

    def fq(self, t):
        return f"{self.q(self.schema)}.{self.q(t)}"

    def _exec(self, sql, params=None):
        cur = self.con.cursor()
        cur.execute(sql, params) if params is not None else cur.execute(sql)
        return cur

    def _rollback(self):
        try:
            self.con.rollback()
        except Exception:
            pass

    # interface ---------------------------------------------------------------------------
    def prove_read_only(self):
        sql = f"CREATE TABLE {self.fq(PROBE)} (x INTEGER)"
        try:
            self._exec(sql)
        except Exception as e:
            self._rollback()
            self._set_readonly_session()
            return {"ok": True, "detail": f"write refused: {type(e).__name__}: {str(e).splitlines()[0][:160]}"}
        self._rollback()
        try:  # engines with implicit DDL commit (Oracle, HANA): remove the probe if it was created
            self._exec(f"DROP TABLE {self.fq(PROBE)}")
            self.con.commit()
        except Exception:
            self._rollback()
        raise WriteAccessDetected("CREATE TABLE succeeded: the account can write")

    def _set_readonly_session(self):
        for s in self.d["readonly_session"]:
            try:
                self._exec(s)
                if self.engine == "postgres":
                    self.con.commit()
            except Exception:
                self._rollback()
        self._readonly_set = True

    def privileges(self):
        try:
            rows = self._exec(self.d["privileges"], _params(self.engine, self.schema) if self.engine != "mssql" else None).fetchall()
            privs = sorted({str(r[0]).upper() for r in rows})
        except Exception as e:
            self._rollback()
            return {"ok": True, "detail": f"privilege view not readable ({type(e).__name__})", "warnings": []}
        writes = [p for p in privs if p not in ("SELECT", "CONNECT", "USAGE", "REFERENCES", "VIEW DEFINITION", "SHOWPLAN",
                                                "VIEW DATABASE STATE", "EXECUTE")]
        return {"ok": not writes, "detail": "privileges: " + (", ".join(privs) or "none listed"),
                "warnings": [f"account holds {p}" for p in writes]}

    def server_info(self):
        try:
            v = self._exec(self.d["version"]).fetchone()[0]
            self._rollback() if self.engine == "postgres" else None
        except Exception as e:
            self._rollback()
            v = f"unknown ({type(e).__name__})"
        return {"product": self.engine, "version": str(v)[:160], "read_only": True}

    def tables(self):
        if self._tables is None:
            rows = self._exec(self.d["tables"], _params(self.engine, self.schema)).fetchall()
            self._tables = sorted({r[0] for r in rows if r[0] and r[0].upper() != PROBE})
            self._rollback() if self.engine == "postgres" else None
        return self._tables

    def columns(self, t):
        self._check_table(t)
        if t not in self._columns:
            rows = self._exec(self.d["columns"], _params(self.engine, self.schema, t)).fetchall()
            self._columns[t] = [{"name": r[0], "type": str(r[1]).upper()} for r in rows]
        return self._columns[t]

    def row_count(self, t):
        self._check_table(t)
        n = None
        try:
            row = self._exec(self.d["rowcount"], _params(self.engine, self.schema, t)).fetchone()
            n = int(row[0]) if row and row[0] is not None else None
        except Exception:
            self._rollback()
        if n is None or n < 0:  # no statistics yet: count once
            n = int(self._exec(f"SELECT COUNT(*) FROM {self.fq(t)}").fetchone()[0])
        return n

    def sample(self, t, cols, n=4000):
        self._check_table(t)
        self._check_cols(t, cols)
        if not cols:
            return []
        sel = ", ".join(self.q(c) for c in cols)
        total = max(1, self.row_count(t))
        pct = min(100.0, max(0.01, 100.0 * n * 1.3 / total))
        n = int(n)
        if self.engine == "postgres":
            sql = f"SELECT {sel} FROM {self.fq(t)} TABLESAMPLE SYSTEM ({pct:.4f}) LIMIT {n}" if total > n else \
                  f"SELECT {sel} FROM {self.fq(t)} LIMIT {n}"
        elif self.engine == "oracle":
            sql = (f"SELECT {sel} FROM {self.fq(t)} SAMPLE ({min(pct, 99.999):.4f}) FETCH FIRST {n} ROWS ONLY" if total > n
                   else f"SELECT {sel} FROM {self.fq(t)} FETCH FIRST {n} ROWS ONLY")
        elif self.engine == "hana":
            sql = f"SELECT {sel} FROM {self.fq(t)} TABLESAMPLE SYSTEM ({pct:.4f}) LIMIT {n}" if total > n else \
                  f"SELECT {sel} FROM {self.fq(t)} LIMIT {n}"
        else:
            sql = f"SELECT TOP ({n}) {sel} FROM {self.fq(t)} TABLESAMPLE ({pct:.4f} PERCENT)" if total > n else \
                  f"SELECT TOP ({n}) {sel} FROM {self.fq(t)}"
        rows = [tuple(r) for r in self._exec(sql).fetchall()]
        if total > n and len(rows) < min(n, total) // 4:  # block sampling can under-shoot on small tables
            sql2 = (f"SELECT TOP ({n}) {sel} FROM {self.fq(t)}" if self.engine == "mssql" else
                    f"SELECT {sel} FROM {self.fq(t)} FETCH FIRST {n} ROWS ONLY" if self.engine == "oracle" else
                    f"SELECT {sel} FROM {self.fq(t)} LIMIT {n}")
            rows = [tuple(r) for r in self._exec(sql2).fetchall()]
        return [tuple(_plain(v) for v in r) for r in rows]

    def distinct(self, t, col, limit=500):
        self._check_table(t)
        self._check_cols(t, [col])
        lim = int(limit) + 1
        c = self.q(col)
        if self.engine == "mssql":
            sql = f"SELECT DISTINCT TOP ({lim}) {c} FROM {self.fq(t)}"
        elif self.engine == "oracle":
            sql = f"SELECT DISTINCT {c} FROM {self.fq(t)} FETCH FIRST {lim} ROWS ONLY"
        else:
            sql = f"SELECT DISTINCT {c} FROM {self.fq(t)} LIMIT {lim}"
        return [_plain(r[0]) for r in self._exec(sql).fetchall()]

    def select(self, t, cols, batch=5000):
        self._check_table(t)
        self._check_cols(t, cols)
        cur = self.con.cursor()
        cur.execute(f"SELECT {', '.join(self.q(c) for c in cols)} FROM {self.fq(t)}")
        while True:
            rows = cur.fetchmany(batch)
            if not rows:
                break
            for r in rows:
                yield tuple(_plain(v) for v in r)

    def close(self):
        try:
            self._rollback()
            self.con.close()
        except Exception:
            pass


def _plain(v):
    """Driver types (Decimal, date, datetime) -> plain Python values the extractor understands."""
    if v is None or isinstance(v, (int, float, str)):
        return v
    name = type(v).__name__
    if name == "Decimal":
        return float(v)
    if name in ("date", "datetime"):
        return v.isoformat(sep=" ") if name == "datetime" else v.isoformat()
    return str(v)


_SAFE = re.compile(r"^[A-Za-z0-9_.\-]+$")


def open_connector(cfg, vendor, form):
    """Create the connector for a connection form. Sandbox mode opens SQLite files from sandbox_data."""
    mode = cfg.get("mode", "sandbox")
    if mode == "sandbox":
        db = (form.get("database") or vendor.get("sandbox_database") or "").strip()
        if not db or not _SAFE.match(db) or ".." in db:
            raise ConnectorError("choose one of the sandbox databases")
        if db.endswith(".sqlite"):
            db = db[:-7]
        path = os.path.join(cfg["sandbox_data_dir"], db + ".sqlite")
        return SandboxSQLiteConnector(path)
    engine = form.get("engine") or vendor.get("engine")
    if engine in (None, "none"):
        raise ConnectorError("this connector has no direct database access (planned file connector)")
    for k in ("host", "database", "username"):
        if not form.get(k):
            raise ConnectorError(f"{k} is required")
    if not _SAFE.match(form["host"]):
        raise ConnectorError("invalid host")
    return DBAPIConnector(engine, form["host"], form.get("port") or vendor.get("default_port"), form["database"],
                          form.get("schema") or None, form["username"], form.get("password") or "",
                          sample_rows=cfg.get("sample_rows", 4000))


def sandbox_databases(cfg):
    d = cfg["sandbox_data_dir"]
    if not os.path.isdir(d):
        return []
    return sorted(f[:-7] for f in os.listdir(d) if f.endswith(".sqlite"))
