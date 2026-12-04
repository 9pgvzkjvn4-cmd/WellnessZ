#!/usr/bin/env python3
"""Dev-environment acceptance test: the full pipeline against the PostgreSQL dev database.

Connects as the read-only account through the production DB-API connector (psycopg), then for each
of the five schemas: write probe refused, privileges SELECT only, patient table excluded, 72/72
fields mapped, codes resolved, nine areas run, every planted fault found. With --writer it also
connects as smartaudit_writer_demo and checks the connector refuses to continue (WriteAccessDetected).

  SMARTAUDIT_RO_PASSWORD=... python tests/run_dev_postgres.py [--host 127.0.0.1] [--port 5432]
        [--database smartaudit_dev] [--writer]            (writer password: $SMARTAUDIT_WRITER_DEMO_PASSWORD)
Exit code 0 only if every check passes. Results go to tests/last_run_postgres.json.
"""

import argparse
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, ROOT)
sys.path.insert(0, HERE)

from smartaudit_desktop import connectors  # noqa: E402
import check_recall  # noqa: E402
import run_all_flavours  # noqa: E402


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=5432)
    ap.add_argument("--database", default="smartaudit_dev")
    ap.add_argument("--user", default="smartaudit_ro")
    ap.add_argument("--writer", action="store_true", help="also check that a writeable account is refused")
    ap.add_argument("flavours", nargs="*", default=run_all_flavours.FLAVOURS)
    a = ap.parse_args(argv)
    pw = os.environ.get("SMARTAUDIT_RO_PASSWORD")
    if not pw:
        sys.exit("set SMARTAUDIT_RO_PASSWORD to the smartaudit_ro password")
    key = json.load(open(os.path.join(ROOT, "sandbox_data", "_mapping_key.json")))
    answer = check_recall.load_answer_key()
    results, failures = [], 0
    for fl in a.flavours:
        con = connectors.DBAPIConnector("postgres", a.host, a.port, a.database, fl, a.user, pw)
        info = con.server_info()
        priv = con.privileges()
        r = run_all_flavours.run_flavour(fl, key, answer, connector=con)
        if not priv["ok"] or priv["warnings"]:
            r["problems"].append(f"privileges not read-only: {priv}")
        r["server"] = info["version"]
        r["privileges"] = priv["detail"]
        failures += bool(r["problems"])
        results.append({k: v for k, v in r.items() if k != "summary"})
    print(f"\nserver: {results[0]['server'] if results else '?'}")
    print(f"privileges seen by {a.user}: {results[0]['privileges'] if results else '?'}")
    writer = None
    if a.writer:
        wpw = os.environ.get("SMARTAUDIT_WRITER_DEMO_PASSWORD") or sys.exit("set SMARTAUDIT_WRITER_DEMO_PASSWORD")
        con = connectors.DBAPIConnector("postgres", a.host, a.port, a.database, "homegrown_his", "smartaudit_writer_demo", wpw)
        try:
            con.prove_read_only()
            writer = "FAIL: write probe succeeded but was not refused"
        except connectors.WriteAccessDetected as e:
            writer = f"ok: writeable account refused ({e})"
        left = con._exec("SELECT count(*) FROM information_schema.tables WHERE table_name ILIKE 'smartaudit_probe'").fetchone()[0]
        con.close()
        if left:
            writer += "; FAIL: probe table left behind"
        failures += writer.startswith("FAIL") or "FAIL" in writer
        print(f"writer-account check: {writer}")
    with open(os.path.join(HERE, "last_run_postgres.json"), "w") as fh:
        json.dump({"schemas": results, "writer_check": writer}, fh, indent=1, default=str)
    print(f"\n{len(results) - sum(bool(r['problems']) for r in results)}/{len(results)} schemas passed on PostgreSQL"
          + ("" if not failures else f"; {failures} failure(s)"))
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
