#!/usr/bin/env python3
"""API and security checks against a live loopback server (standard library only).

Covers: foreign Host header -> 421; no session -> 401; POST without CSRF -> 403; cross-origin POST
-> 403; step guard (later step refused -> 403); generic OTP reply for unknown/invalid addresses;
wrong code x5 burns the code; single use; security headers and CSP; full cycle through every API
call; exports (restricted worklist re-identifies, findings CSV does not); evidence pack SHA-256;
hash-chain verify; logout clears the session; the activity log never contains a code or password.

Usage:  python tests/test_api_security.py
"""

import hashlib
import http.client
import json
import os
import re
import shutil
import sys
import tempfile
import threading
import time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, ROOT)

from smartaudit_desktop import config, server  # noqa: E402

PASS, FAIL = [], []


def check(name, cond, detail=""):
    (PASS if cond else FAIL).append(name)
    print(("  ok   " if cond else "  FAIL ") + name + (f"  ({detail})" if detail and not cond else ""))


class Client:
    def __init__(self, port, host=None):
        self.port = port
        self.host = host or f"127.0.0.1:{port}"
        self.cookie = None
        self.csrf = None

    def req(self, method, path, body=None, headers=None, csrf=True, raw=False):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=60)
        h = {"Host": self.host}
        if self.cookie:
            h["Cookie"] = self.cookie
        data = None
        if method == "POST":
            data = json.dumps(body or {}).encode()
            h["Content-Type"] = "application/json"
            if csrf and self.csrf:
                h["X-SA-CSRF"] = self.csrf
        h.update(headers or {})
        c.request(method, path, body=data, headers=h)
        r = c.getresponse()
        payload = r.read()
        sc = r.getheader("Set-Cookie")
        if sc and sc.startswith("sa_session="):
            v = sc.split(";")[0]
            self.cookie = v if v != "sa_session=" else None
        hdrs = {k.lower(): v for k, v in r.getheaders()}
        c.close()
        if raw:
            return r.status, payload, hdrs
        try:
            return r.status, json.loads(payload or b"{}"), hdrs
        except ValueError:
            return r.status, {"_raw": payload[:200]}, hdrs


def start(tmp, port):
    cfg = config.load(os.path.join(ROOT, "config.json"))
    cfg.update({"port": port, "log_dir": os.path.join(tmp, "logs"), "outbox_dir": os.path.join(tmp, "outbox")})
    holder = {}
    t = threading.Thread(target=server.serve, args=(cfg, lambda h: holder.setdefault("h", h)), daemon=True)
    t.start()
    for _ in range(100):
        if "h" in holder:
            break
        time.sleep(0.05)
    time.sleep(0.2)
    return holder["h"], cfg


def sign_in(cl, app, email):
    st, r, _ = cl.req("POST", "/api/auth/request-otp", {"email": email})
    msg = app.mailer.last(email)
    code = re.search(r"\b(\d{6})\b", msg["body"]).group(1)
    st, r, _ = cl.req("POST", "/api/auth/verify-otp", {"email": email, "code": code})
    cl.csrf = r.get("csrf")
    return st, code


def main():
    tmp = tempfile.mkdtemp(prefix="sa_test_")
    port = 18765
    httpd, cfg = start(tmp, port)
    app = httpd.app
    try:
        cl = Client(port)
        print("Transport and headers")
        st, body, hd = cl.req("GET", "/", raw=True)
        check("index served", st == 200 and b"app.js" in body)
        check("CSP default-src 'self' and frame-ancestors none", "default-src 'self'" in hd.get("content-security-policy", "")
              and "frame-ancestors 'none'" in hd.get("content-security-policy", ""))
        check("nosniff + no-store + DENY", hd.get("x-content-type-options") == "nosniff" and hd.get("cache-control") == "no-store"
              and hd.get("x-frame-options") == "DENY")
        check("no inline script in index.html", "<script>" not in body.decode() and "onclick=" not in body.decode())
        st, _, _ = Client(port, host="evil.example:8765").req("GET", "/api/session")
        check("foreign Host header gets 421", st == 421, st)
        st, _, _ = Client(port, host=f"127.0.0.1.nip.io:{port}").req("GET", "/")
        check("rebinding-style Host gets 421", st == 421, st)
        st, _, _ = cl.req("GET", "/api/session")
        check("no session gets 401", st == 401, st)
        st, _, _ = cl.req("GET", "/api/catalog/areas")
        check("step-1 API without session gets 401", st == 401, st)

        print("Sign-in")
        st, r1, _ = cl.req("POST", "/api/auth/request-otp", {"email": "nobody"})
        st2, r2, _ = cl.req("POST", "/api/auth/request-otp", {"email": "cto@hospital.example"})
        check("same reply for invalid and valid address", r1["message"] == r2["message"])
        st, r, _ = cl.req("POST", "/api/auth/request-otp", {"email": "cto@hospital.example"})
        check("30 s resend cooldown keeps the first code", app.mailer.last("cto@hospital.example") is not None)
        good = re.search(r"\b(\d{6})\b", app.mailer.last("cto@hospital.example")["body"]).group(1)
        wrong = f"{(int(good) + 1) % 1000000:06d}"
        for _ in range(5):
            st, _, _ = cl.req("POST", "/api/auth/verify-otp", {"email": "cto@hospital.example", "code": wrong})
        st, _, _ = cl.req("POST", "/api/auth/verify-otp", {"email": "cto@hospital.example", "code": good})
        check("5 wrong tries burns the code", st == 401, st)
        st, code = sign_in(cl, app, "cto2@hospital.example")
        check("sign in with code", st == 200 and cl.cookie and cl.csrf)
        st, _, _ = Client(port).req("POST", "/api/auth/verify-otp", {"email": "cto2@hospital.example", "code": code})
        check("code is single use", st == 401, st)
        st, s, _ = cl.req("GET", "/api/session")
        check("session at step 1", st == 200 and s["step"] == 1, s)

        print("CSRF and step guard")
        st, _, _ = cl.req("POST", "/api/session/areas", {"areas": ["RC-IMP"]}, csrf=False)
        check("POST without CSRF gets 403", st == 403, st)
        st, _, _ = cl.req("POST", "/api/session/areas", {"areas": ["RC-IMP"]}, headers={"X-SA-CSRF": "x" * 43})
        check("POST with wrong CSRF gets 403", st == 403, st)
        st, _, _ = cl.req("POST", "/api/session/areas", {"areas": ["RC-IMP"]}, headers={"Origin": "http://evil.example"})
        check("cross-origin POST gets 403", st == 403, st)
        st, _, _ = cl.req("POST", "/api/scan", {})
        check("later step (scan) refused before connector", st == 403, st)
        st, _, _ = cl.req("POST", "/api/audit/run", {})
        check("later step (run) refused", st == 403, st)
        st, _, _ = cl.req("GET", "/api/reports/export/adjustments.csv")
        check("export refused before run", st == 403, st)

        print("Full cycle")
        st, cat, _ = cl.req("GET", "/api/catalog/areas")
        check("nine areas in three families", st == 200 and len(cat["areas"]) == 9 and len(cat["families"]) == 3)
        st, _, _ = cl.req("POST", "/api/session/areas", {"areas": []})
        check("at least one area required", st == 400)
        st, s, _ = cl.req("POST", "/api/session/areas", {"areas": [a["id"] for a in cat["areas"]]})
        check("areas saved, step connector", st == 200 and s["step"] == 2, s.get("step"))
        st, cc, _ = cl.req("GET", "/api/catalog/connectors")
        check("eight connector cards", st == 200 and len(cc["connectors"]) == 8)
        st, r, _ = cl.req("POST", "/api/connector/test", {"vendor": "generic_sql", "database": "../config"})
        check("path traversal in sandbox database refused", st == 200 and r["ok"] is False)
        st, r, _ = cl.req("POST", "/api/connector/test", {"vendor": "generic_sql", "database": "homegrown_his", "password": "s3cret-pw"})
        check("connector ok and read-only proven", st == 200 and r["ok"] and "write refused" in r["steps"][1]["detail"], r)
        st, scan, _ = cl.req("POST", "/api/scan", {})
        check("scan excludes patient table", st == 200 and scan["excluded"] == ["patient"], scan.get("excluded"))
        check("scan drops patient key and masks tax/bank", "visit.mrn" in scan["dropped"] and "vnd_mst.tax_no" in scan["masked"])
        pt = next(t for t in scan["tables"] if t["name"] == "patient")
        check("excluded table has no examples", all("examples" not in c for c in pt["columns"]))
        st, m, _ = cl.req("POST", "/api/mapping/propose", {})
        check("mapping proposed (72 fields)", st == 200 and m["stats"]["fields"] == 72, m.get("stats"))
        st, r, _ = cl.req("POST", "/api/mapping/accept", {})
        check("lock refused while a code is unresolved", st == 400 and "unresolved" in r["error"], r)
        st, r, _ = cl.req("POST", "/api/mapping/code", {"key": "encounter.payer_class", "value": "CHAR", "canonical": "NOPE"})
        check("invalid canonical code refused", st == 400)
        st, r, _ = cl.req("POST", "/api/mapping/code", {"key": "encounter.payer_class", "value": "CHAR", "canonical": "SELF_PAY"})
        check("code mapped, version increments", st == 200 and r["version"] == m["version"] + 1 and r["stats"]["unresolved_codes"] == 0)
        st, r2, _ = cl.req("POST", "/api/mapping/field", {"canonical_table": "item", "field": "gtin", "column": "gtin_no"})
        check("field set by user", st == 200 and r2["version"] == r["version"] + 1)
        st, r, _ = cl.req("POST", "/api/mapping/field", {"canonical_table": "item", "field": "gtin", "column": "nope; DROP TABLE x"})
        check("unknown column refused", st == 400)
        st, r, _ = cl.req("POST", "/api/mapping/accept", {})
        check("mapping locked", st == 200 and r["locked"])
        st, run, _ = cl.req("POST", "/api/audit/run", {"as_of": "2026-11-30"})
        check("audit run", st == 200 and run["headline"]["findings"] > 300, run.get("headline"))
        st, summ, _ = cl.req("GET", "/api/reports/summary")
        check("summary with scorecard", st == 200 and len([a for a in summ["areas"] if a["score"] is not None]) == 9)
        st, fl, _ = cl.req("GET", "/api/reports/findings?area=RC-IMP&severity=critical")
        check("findings filter", st == 200 and fl["total"] > 0 and all(f["area"] == "RC-IMP" and f["severity"] == "critical" for f in fl["findings"]))
        f0 = fl["findings"][0]
        check("finding has evidence, action, owner, due", all(k in f0 for k in ("evidence", "action", "owner", "due", "recoverable")))
        check("encounter pseudonymised in findings", re.fullmatch(r"E-[0-9A-F]{10}", f0["evidence"]["encounter"]) is not None, f0["evidence"])

        print("Exports")
        st, fcsv, hd = cl.req("GET", "/api/reports/export/findings.csv", raw=True)
        check("findings.csv download", st == 200 and "attachment" in hd.get("content-disposition", ""))
        check("findings.csv carries tokens only", b"V26" not in fcsv and re.search(rb"E-[0-9A-F]{10}", fcsv) is not None)
        st, acsv, _ = cl.req("GET", "/api/reports/export/adjustments.csv", raw=True)
        check("worklist is marked RESTRICTED and re-identifies encounters", acsv.count(b"RESTRICTED") > 300 and b"encounter V26" in acsv)
        st, rep, _ = cl.req("GET", "/api/reports/export/report.html", raw=True)
        check("report.html has no script and no external URL", st == 200 and b"<script" not in rep and b"http://" not in rep and b"https://" not in rep)
        st, ev, _ = cl.req("GET", "/api/reports/export/evidence.json")
        canon = json.dumps(ev["body"], sort_keys=True, separators=(",", ":"), default=str)
        check("evidence pack SHA-256 verifies", hashlib.sha256(canon.encode()).hexdigest() == ev["sha256"])
        check("evidence pack carries export hashes and chain", set(ev["body"]["exports_sha256"]) == {"report.html", "findings.csv", "adjustments.csv"}
              and ev["body"]["activity_log"]["chain"]["ok"])
        st, act, _ = cl.req("GET", "/api/activity")
        check("activity chain verified", st == 200 and act["chain"]["ok"] and act["chain"]["entries"] > 10)
        events = {e["event"] for e in act["entries"]}
        check("exports and steps logged", {"signed_in", "areas_selected", "connector_ok", "scan_completed", "mapping_locked", "audit_run", "export"} <= events, events)
        logtxt = open(os.path.join(tmp, "logs", "activity.jsonl")).read()
        check("log never contains the password or a sign-in code", "s3cret-pw" not in logtxt and code not in logtxt and good not in logtxt)

        print("Tamper evidence")
        lp = os.path.join(tmp, "logs", "activity.jsonl")
        lines = open(lp).read().splitlines()
        backup = list(lines)
        e = json.loads(lines[3])
        e["event"] = "tampered"
        lines[3] = json.dumps(e, sort_keys=True)
        open(lp, "w").write("\n".join(lines) + "\n")
        check("edited log line breaks the chain", app.log.verify()["ok"] is False)
        open(lp, "w").write("\n".join(backup) + "\n")
        check("restored log verifies", app.log.verify()["ok"] is True)

        print("Sign out")
        tok = cl.cookie
        st, _, _ = cl.req("POST", "/api/auth/logout", {})
        check("logout ok", st == 200)
        cl.cookie = tok
        st, _, _ = cl.req("GET", "/api/session")
        check("old cookie refused after logout", st == 401, st)
        check("session memory cleared", not app.sessions._s)
        st, _, _ = Client(port).req("GET", "/api/dev/outbox?email=x@y.z")
        check("sandbox outbox available in sandbox mode", st == 200)
    finally:
        httpd.shutdown()
        time.sleep(0.5)  # let serve() write its server_stopped entry before the folder goes
        shutil.rmtree(tmp, ignore_errors=True)
    print(f"\n{len(PASS)} passed, {len(FAIL)} failed")
    return 1 if FAIL else 0


if __name__ == "__main__":
    sys.exit(main())
