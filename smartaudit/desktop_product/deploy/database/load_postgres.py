#!/usr/bin/env python3
"""Load the five synthetic hospital schemas into a PostgreSQL dev database and create the
read-only audit account.

  python deploy/database/load_postgres.py --admin-dsn "host=127.0.0.1 port=5432 user=postgres dbname=postgres"

What it does (idempotent: re-running drops and reloads the five schemas):
  1. creates database smartaudit_dev if it does not exist;
  2. one schema per source system: sap_s4hana, oracle_health, epic_clarity, infor_cloudsuite,
     homegrown_his, with the vendor-shaped table and column names kept exactly (quoted identifiers,
     e.g. sap_s4hana."MARA"."MATNR");
  3. bulk-loads every table with COPY and runs ANALYZE so row estimates are available;
  4. creates the login role smartaudit_ro with SELECT only and default_transaction_read_only = on
     (password from --ro-password or $SMARTAUDIT_RO_PASSWORD, otherwise generated and printed once);
  5. optionally (--writer-demo) creates smartaudit_writer_demo, an account that CAN write, used only
     to show that SmartAudit refuses to work through a writeable account.

Needs Python 3.10+ and psycopg 3 (pip install "psycopg[binary]"). The SQLite sources are built by
synth/generate_hospital.py if they are missing.
"""

import argparse
import os
import secrets
import sqlite3
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
FLAVOURS = ["sap_s4hana", "oracle_health", "epic_clarity", "infor_cloudsuite", "homegrown_his"]
TYPE_MAP = {"INTEGER": "bigint", "REAL": "numeric", "TEXT": "text", "": "text"}


def qi(name):
    return '"' + name.replace('"', '""') + '"'


def ensure_sources(src_dir):
    missing = [f for f in FLAVOURS if not os.path.exists(os.path.join(src_dir, f + ".sqlite"))]
    if missing:
        print(f"Building the synthetic hospital into {src_dir} ...")
        sys.path.insert(0, ROOT)
        from synth import generate_hospital
        generate_hospital.main(["--out", src_dir])


def ensure_database(psycopg, admin_dsn, dbname):
    with psycopg.connect(admin_dsn, autocommit=True) as con:
        if not con.execute("SELECT 1 FROM pg_database WHERE datname = %s", (dbname,)).fetchone():
            con.execute(f"CREATE DATABASE {qi(dbname)} ENCODING 'UTF8' TEMPLATE template0")
            print(f"created database {dbname}")
        else:
            print(f"database {dbname} exists")


def load_schema(con, sqlite_path, schema):
    src = sqlite3.connect(f"file:{sqlite_path}?mode=ro", uri=True)
    tables = [r[0] for r in src.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")]
    con.execute(f"DROP SCHEMA IF EXISTS {qi(schema)} CASCADE")
    con.execute(f"CREATE SCHEMA {qi(schema)}")
    con.execute(f"COMMENT ON SCHEMA {qi(schema)} IS 'SmartAudit synthetic hospital ({schema}-shaped). Fictional data, no real patients.'")
    total = 0
    for t in tables:
        cols = [(r[1], (r[2] or "").upper()) for r in src.execute(f"PRAGMA table_info({qi(t)})")]
        ddl = ", ".join(f"{qi(c)} {TYPE_MAP.get(ty, 'text')}" for c, ty in cols)
        con.execute(f"CREATE TABLE {qi(schema)}.{qi(t)} ({ddl})")
        n = 0
        with con.cursor().copy(f"COPY {qi(schema)}.{qi(t)} ({', '.join(qi(c) for c, _ in cols)}) FROM STDIN") as cp:
            for row in src.execute(f"SELECT * FROM {qi(t)}"):
                cp.write_row(row)
                n += 1
        total += n
    src.close()
    con.commit()
    return len(tables), total


def create_roles(con, dbname, ro_password, writer_demo, writer_password):
    exists = lambda r: con.execute("SELECT 1 FROM pg_roles WHERE rolname = %s", (r,)).fetchone()
    if not exists("smartaudit_ro"):
        con.execute("CREATE ROLE smartaudit_ro LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION")
    con.execute("ALTER ROLE smartaudit_ro WITH LOGIN PASSWORD %s" % _lit(con, ro_password))
    con.execute("ALTER ROLE smartaudit_ro CONNECTION LIMIT 5")
    con.execute(f"ALTER ROLE smartaudit_ro IN DATABASE {qi(dbname)} SET default_transaction_read_only = on")
    con.execute(f"ALTER ROLE smartaudit_ro IN DATABASE {qi(dbname)} SET statement_timeout = '10min'")
    con.execute(f"REVOKE ALL ON DATABASE {qi(dbname)} FROM PUBLIC")
    con.execute(f"REVOKE CREATE ON SCHEMA public FROM PUBLIC")
    con.execute(f"GRANT CONNECT ON DATABASE {qi(dbname)} TO smartaudit_ro")
    for s in FLAVOURS:
        con.execute(f"REVOKE ALL ON SCHEMA {qi(s)} FROM PUBLIC")
        con.execute(f"GRANT USAGE ON SCHEMA {qi(s)} TO smartaudit_ro")
        con.execute(f"GRANT SELECT ON ALL TABLES IN SCHEMA {qi(s)} TO smartaudit_ro")
        con.execute(f"ALTER DEFAULT PRIVILEGES IN SCHEMA {qi(s)} GRANT SELECT ON TABLES TO smartaudit_ro")
    if writer_demo:
        if not exists("smartaudit_writer_demo"):
            con.execute("CREATE ROLE smartaudit_writer_demo LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE")
        con.execute("ALTER ROLE smartaudit_writer_demo WITH LOGIN PASSWORD %s" % _lit(con, writer_password))
        con.execute(f"GRANT CONNECT ON DATABASE {qi(dbname)} TO smartaudit_writer_demo")
        s = "homegrown_his"
        con.execute(f"GRANT USAGE, CREATE ON SCHEMA {qi(s)} TO smartaudit_writer_demo")
        con.execute(f"GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA {qi(s)} TO smartaudit_writer_demo")
    con.commit()


def _lit(con, value):
    """Quote a literal for DDL that does not take bind parameters (ALTER ROLE ... PASSWORD)."""
    from psycopg import sql
    return sql.Literal(value).as_string(con)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--admin-dsn", default=os.environ.get("SMARTAUDIT_ADMIN_DSN", "host=127.0.0.1 port=5432 user=postgres dbname=postgres"),
                    help="libpq connection string of an account that can create databases and roles")
    ap.add_argument("--dbname", default="smartaudit_dev")
    ap.add_argument("--source", default=os.path.join(ROOT, "sandbox_data"), help="folder with the five .sqlite sources")
    ap.add_argument("--ro-password", default=os.environ.get("SMARTAUDIT_RO_PASSWORD"))
    ap.add_argument("--writer-demo", action="store_true", help="also create smartaudit_writer_demo (can write; for the negative test only)")
    ap.add_argument("--writer-password", default=os.environ.get("SMARTAUDIT_WRITER_DEMO_PASSWORD"))
    ap.add_argument("--only", choices=FLAVOURS, action="append", help="load only these schemas (repeatable)")
    a = ap.parse_args(argv)
    try:
        import psycopg
    except ImportError:
        sys.exit('psycopg 3 is required: pip install "psycopg[binary]"')
    ensure_sources(a.source)
    ensure_database(psycopg, a.admin_dsn, a.dbname)
    dsn = psycopg.conninfo.make_conninfo(a.admin_dsn, dbname=a.dbname)
    generated = not a.ro_password
    ro_password = a.ro_password or secrets.token_urlsafe(18)
    writer_password = a.writer_password or secrets.token_urlsafe(18)
    t0 = time.time()
    with psycopg.connect(dsn) as con:
        for f in a.only or FLAVOURS:
            t1 = time.time()
            nt, nr = load_schema(con, os.path.join(a.source, f + ".sqlite"), f)
            print(f"  {f:<18} {nt:>3} tables {nr:>8,} rows  {time.time() - t1:5.1f} s")
        con.autocommit = True
        con.execute("ANALYZE")  # row estimates for the connector's catalogue and sampling queries
        con.autocommit = False
        create_roles(con, a.dbname, ro_password, a.writer_demo, writer_password)
    print(f"loaded in {time.time() - t0:.1f} s; read-only account smartaudit_ro ready")
    if generated:
        print(f"  generated password for smartaudit_ro: {ro_password}")
        print("  (store it in your password manager; re-run with --ro-password to set your own)")
    if a.writer_demo and not a.writer_password:
        print(f"  generated password for smartaudit_writer_demo: {writer_password}")


if __name__ == "__main__":
    main()
