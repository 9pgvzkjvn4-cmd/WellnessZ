"""Smoke test: signs in as several demo roles and opens every page (dev / sandbox data only).

Environment: MAT_BASE (default http://localhost:8080/medassettracker), PGHOST, PGPORT, PGUSER, PGPASSWORD, MAT_DB_NAME
for the psql look-ups of record ids. Usage: python3 smoke.py
"""
import os, sys, re, json, subprocess, urllib.request, urllib.parse, http.cookiejar
BASE = os.environ.get("MAT_BASE", "http://localhost:8080/medassettracker")
def q(sql):
    env = dict(os.environ); env.setdefault("PGPASSWORD", "postgres")
    return subprocess.run(["psql", "-h", os.environ.get("PGHOST", "localhost"), "-p", os.environ.get("PGPORT", "5432"),
                           "-U", os.environ.get("PGUSER", "postgres"), "-d", os.environ.get("MAT_DB_NAME", "medassettracker"), "-Atc", sql],
                          capture_output=True, text=True, env=env).stdout.strip()
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k): return None
class S:
    def __init__(self, login, pw="dev"):
        self.cj = http.cookiejar.CookieJar()
        self.op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(self.cj), NoRedirect())
        r = self.get("/login"); tok = re.search(r'name="_csrf" value="([^"]+)"', r[2]).group(1)
        st, loc, _ = self.post("/login", {"username": login, "password": pw, "_csrf": tok})
        self.ok = st == 302 and "error" not in (loc or "")
        self.login = login
    def req(self, path, data=None, referer=None, headers=None):
        h = dict(headers or {})
        if referer: h["Referer"] = BASE + referer
        try:
            r = self.op.open(urllib.request.Request(BASE + path, data=data, headers=h))
            return r.status, r.headers.get("Location"), r.read().decode("utf-8", "replace")
        except urllib.error.HTTPError as e:
            return e.code, e.headers.get("Location"), e.read().decode("utf-8", "replace")
    def get(self, path): return self.req(path)
    def post(self, path, form, referer=None): return self.req(path, urllib.parse.urlencode(form, doseq=True).encode(), referer)
    def csrf(self, path="/"):
        return re.search(r'name="_csrf" value="([^"]+)"', self.get(path)[2]).group(1)
fails = 0
def check(s, paths, expected=200):
    """GET each path; a page fails on an unexpected status, an error page or an unresolved message key (??key??)."""
    global fails
    for p in paths:
        st, loc, body = s.get(p)
        binary = p.endswith((".xlsx", ".png"))
        if expected != 200:
            bad = st != expected
        else:
            bad = st >= 400 or "Whitelabel" in body or (not binary and re.search(r"\?\?[\w.]+\?\?", body) is not None)
        if bad: fails += 1
        mark = "FAIL" if bad else "ok  "
        extra = ""
        if bad:
            m = re.search(r"\?\?[\w.]+\?\?", body); extra = (m.group(0) if m else body[:200].replace("\n", " "))
        print(f"{mark} {st} {s.login:24} {p} {('-> ' + loc) if loc else ''} {extra}")
if __name__ == "__main__":
    a = q("select min(id) from mat.asset where tenant_id=(select id from mat.tenant where code='GEMS') and status='IN_SERVICE'")
    wo = q("select min(id) from mat.work_order where tenant_id=(select id from mat.tenant where code='GEMS') and status='IN_PROGRESS'") or q("select min(id) from mat.work_order where tenant_id=(select id from mat.tenant where code='GEMS')")
    woc = q("select max(id) from mat.work_order where tenant_id=(select id from mat.tenant where code='GEMS') and status='CLOSED'")
    rc = q("select min(id) from mat.recall where tenant_id=(select id from mat.tenant where code='GEMS')")
    rq = q("select min(id) from mat.equipment_request where tenant_id=(select id from mat.tenant where code='GEMS')")
    dp = q("select min(id) from mat.disposal_request where tenant_id=(select id from mat.tenant where code='GEMS')")
    tr = q("select min(id) from mat.field_trip where tenant_id=(select id from mat.tenant where code='GEMS')")
    dt = q("select device_type_code from mat.asset where id=%s" % a)
    u = q("select min(id) from mat.app_user where tenant_id=(select id from mat.tenant where code='GEMS')")
    s = S("biomed_head@GEMS"); print("login", s.ok)
    check(s, ["/", f"/assets", f"/assets?q=pump", f"/assets/{a}", f"/assets/new?deviceType={dt}", f"/assets/{a}/edit", f"/assets/{a}/qr.png",
              "/workorders", "/workorders?view=mine", "/workorders?view=signoff", "/workorders?view=closed", "/workorders?view=all&overdue=true",
              f"/workorders/{wo}", f"/workorders/{woc}", "/faults", f"/faults/new?asset={a}", "/recalls", "/recalls/new", f"/recalls/{rc}",
              "/requests", f"/requests/{rq}", "/disposals", f"/disposals/new?asset={a}", f"/disposals/{dp}",
              "/documents", "/documents?view=all", "/documents/upload", "/notifications", "/reports", "/reports/assets.xlsx",
              "/reports/replacement.xlsx", "/reports/compliance.csv", "/audit/export.csv", "/scan",
              "/trips", f"/trips/{tr}", f"/trips/{tr}/pack.json", "/catalogue", "/account", "/account/password", "/?lang=ar", "/assets?lang=ar", "/?lang=en"])
    check(s, ["/requests/new", "/audit", "/audit/verify"], expected=403)   # biomed_head lacks REQUEST_CREATE and AUDIT_VIEW
    d = S("department_head@GEMS"); check(d, ["/requests/new"])
    s = S("facility_admin@GEMS"); print("login", s.ok)
    check(s, ["/admin/users", "/admin/users/new", f"/admin/users/{u}", "/admin/api-keys", "/admin/import", "/admin/import/template.csv",
              "/setup"] + [f"/setup?step={i}" for i in range(1, 7)])
    s = S("facility_admin@SOLO"); print("login", s.ok)
    check(s, ["/"] + [f"/setup?step={i}" for i in range(1, 7)])
    s = S("platform@PLATFORM"); print("login", s.ok)
    check(s, ["/", "/platform/tenants", "/platform/catalogue", "/platform/catalogue?q=pump", "/audit", "/audit/verify", "/swagger-ui/index.html", "/v3/api-docs"])
    for who in ["tech1@GEMS", "clinical_user@GEMS", "auditor@SAMC", "finance_approver@GEMS"]:
        s = S(who); print("login", who, s.ok)
        check(s, ["/", "/assets"] + ([] if who.startswith("clinical_user") else ["/workorders"]))
        if who.startswith("clinical_user"):   # least privilege (re-using the session: sign-in is rate limited to 20/min per IP)
            check(s, ["/workorders", "/admin/users", "/platform/tenants", "/audit"], expected=403)
    print("FAILS", fails)
    sys.exit(1 if fails else 0)
