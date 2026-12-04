#!/usr/bin/env python3
"""Dev-profile smoke test: start the server with config.dev.json and drive the whole API cycle
against the PostgreSQL dev database (sign-in -> areas -> connector -> scan -> mapping -> run -> exports).

  SMARTAUDIT_RO_PASSWORD=... python tests/smoke_dev_server.py [--schema homegrown_his]

Checks the password is never written to the activity log or returned by the API.
"""

import argparse
import os
import shutil
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, ROOT)
sys.path.insert(0, HERE)

from smartaudit_desktop import config, server  # noqa: E402
import test_api_security as t  # noqa: E402  (Client, sign_in, check)
import threading  # noqa: E402
import time  # noqa: E402


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--schema", default="homegrown_his")
    ap.add_argument("--config", default=os.path.join(ROOT, "config.dev.json"))
    a = ap.parse_args()
    pw = os.environ.get("SMARTAUDIT_RO_PASSWORD") or sys.exit("set SMARTAUDIT_RO_PASSWORD")
    tmp = tempfile.mkdtemp(prefix="sa_dev_")
    cfg = config.load(a.config)
    port = 18766
    cfg.update({"port": port, "log_dir": os.path.join(tmp, "logs"), "outbox_dir": os.path.join(tmp, "outbox")})
    holder = {}
    th = threading.Thread(target=server.serve, args=(cfg, lambda h: holder.setdefault("h", h)), daemon=True)
    th.start()
    for _ in range(100):
        if "h" in holder:
            break
        time.sleep(0.05)
    time.sleep(0.2)
    httpd = holder["h"]
    app = httpd.app
    check = t.check
    try:
        cl = t.Client(port)
        st, _ = t.sign_in(cl, app, "cto@dev-hospital.example")
        check("signed in (dev profile, mock mailer)", st == 200)
        st, s, _ = cl.req("GET", "/api/session")
        check("mode is dev", s.get("mode") == "dev", s.get("mode"))
        st, s, _ = cl.req("POST", "/api/session/areas", {"areas": ["RC-IMP", "RC-SUP", "RC-DRG", "RC-ACC", "PP-CON", "PP-DUP", "IN-EXP", "IN-DEAD", "CD-REC"]})
        d = cfg["connection_defaults"]
        card = a.schema if a.schema in ("sap_s4hana", "oracle_health", "epic_clarity", "infor_cloudsuite") else "generic_sql"
        form = {"vendor": card, "engine": "postgres", "host": d["host"], "port": d["port"], "database": d["database"],
                "schema": a.schema, "username": d["username"], "password": pw}
        st, r, _ = cl.req("POST", "/api/connector/test", form)
        check("connector to PostgreSQL ok, write refused", st == 200 and r.get("ok") and "write refused" in r["steps"][1]["detail"], r)
        check("password not echoed", pw not in str(r))
        st, scan, _ = cl.req("POST", "/api/scan", {})
        check("scan: patient table excluded", st == 200 and len(scan["excluded"]) == 1, scan.get("excluded"))
        st, m, _ = cl.req("POST", "/api/mapping/propose", {})
        check("mapping 72 fields", st == 200 and m["stats"]["fields"] == 72, m.get("stats"))
        if m["stats"].get("unresolved_codes"):
            cl.req("POST", "/api/mapping/code", {"key": "encounter.payer_class", "value": "CHAR", "canonical": "SELF_PAY"})
        st, r, _ = cl.req("POST", "/api/mapping/accept", {})
        check("mapping locked", st == 200 and r.get("locked"), r)
        st, run, _ = cl.req("POST", "/api/audit/run", {"as_of": "2026-11-30"})
        check("audit run: 339 findings", st == 200 and run["headline"]["findings"] == 339, run.get("headline"))
        for kind in ("report.html", "findings.csv", "adjustments.csv", "evidence.json"):
            st, body, _ = cl.req("GET", f"/api/reports/export/{kind}", raw=True)
            check(f"export {kind}", st == 200 and len(body) > 1000)
        st, act, _ = cl.req("GET", "/api/activity")
        check("activity chain verified", act.get("chain", {}).get("ok"), act.get("chain"))
        logs = "".join(open(os.path.join(cfg["log_dir"], f)).read() for f in os.listdir(cfg["log_dir"]))
        check("password never in activity log", pw not in logs)
    finally:
        httpd.shutdown()
        th.join(10)  # let serve() write its server_stopped entry before the folder goes
        shutil.rmtree(tmp, ignore_errors=True)
    print(f"\n{len(t.PASS)} passed, {len(t.FAIL)} failed")
    return 1 if t.FAIL else 0


if __name__ == "__main__":
    sys.exit(main())
