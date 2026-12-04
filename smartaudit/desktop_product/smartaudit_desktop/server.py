"""Loopback HTTP server: routing, step guard, security headers.

* Binds 127.0.0.1 only and refuses non-loopback clients; any Host header other than
  127.0.0.1:<port> or localhost:<port> gets 421 (DNS-rebinding guard).
* Every request except the two sign-in calls (and the sandbox outbox) needs the sa_session cookie;
  every POST also needs X-SA-CSRF equal to the session's CSRF token and a JSON body.
* CSP default-src 'self', no inline script, frame-ancestors 'none'; no external calls.
* The single-session cycle is enforced on the server: App.require() refuses any call for a later
  step until the earlier step is complete.
"""

import ipaddress
import json
import mimetypes
import os
import secrets
import sys
import threading
import time
import traceback
from datetime import date, datetime, timezone
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

from . import __version__, auditlog, canonical, connectors, engine, extract, mapper, reports, scanner, vendors
from .auth import OTPAuth, SessionStore
from .config import ROOT
from .mailer import make_mailer

WEB = os.path.join(ROOT, "web")
STATIC = {"/": "index.html", "/index.html": "index.html", "/app.js": "app.js", "/app.css": "app.css", "/favicon.svg": "favicon.svg"}
STEP_NAMES = ["sign in", "audit areas", "connector", "dictionary scan", "canonical mapping", "run audit", "reports"]
SIGNIN, AREAS, CONNECTOR, SCAN, MAPPING, RUN, REPORTS = range(7)
CSP = ("default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; font-src 'self'; "
       "object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'")
MAX_BODY = 1 << 20


class HTTPError(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status
        self.message = message


class App:
    def __init__(self, cfg):
        self.cfg = cfg
        self.log = auditlog.AuditLog(os.path.join(cfg["log_dir"], "activity.jsonl"))
        self.mailer = make_mailer(cfg)
        self.auth = OTPAuth(cfg, self.mailer, self.log)
        self.sessions = SessionStore(cfg, self.log)
        self.hosts = {f"127.0.0.1:{cfg['port']}", f"localhost:{cfg['port']}"}
        self.routes = {}
        r = self.route
        r("POST", "/api/auth/request-otp", self.request_otp, None)
        r("POST", "/api/auth/verify-otp", self.verify_otp, None)
        r("GET", "/api/dev/outbox", self.dev_outbox, None)
        r("POST", "/api/auth/logout", self.logout, SIGNIN)
        r("GET", "/api/session", self.session_view, SIGNIN)
        r("GET", "/api/activity", self.activity, SIGNIN)
        r("GET", "/api/catalog/areas", self.catalog_areas, AREAS)
        r("POST", "/api/session/areas", self.set_areas, AREAS)
        r("GET", "/api/catalog/connectors", self.catalog_connectors, CONNECTOR)
        r("POST", "/api/connector/test", self.connector_test, CONNECTOR)
        r("POST", "/api/scan", self.scan, SCAN)
        r("GET", "/api/scan/result", self.scan_result, MAPPING)
        r("POST", "/api/mapping/propose", self.mapping_propose, MAPPING)
        r("GET", "/api/mapping", self.mapping_get, MAPPING)
        r("POST", "/api/mapping/field", self.mapping_field, MAPPING)
        r("POST", "/api/mapping/code", self.mapping_code, MAPPING)
        r("POST", "/api/mapping/accept", self.mapping_accept, MAPPING)
        r("POST", "/api/audit/run", self.audit_run, RUN)
        r("GET", "/api/reports/summary", self.reports_summary, REPORTS)
        r("GET", "/api/reports/findings", self.reports_findings, REPORTS)
        self.log.append(None, "server_started", {"mode": cfg["mode"], "port": cfg["port"], "version": __version__})

    def route(self, method, path, fn, step):
        self.routes[(method, path)] = (fn, step)

    @staticmethod
    def require(s, step):
        if s.step < step:
            raise HTTPError(403, f"complete the '{STEP_NAMES[s.step]}' step first")

    # -- sign in -----------------------------------------------------------------------------
    def request_otp(self, req, s, body, q):
        msg = self.auth.request(body.get("email"))
        return {"ok": True, "message": msg, "sandbox_mailbox": self.cfg["mode"] != "live" and self.mailer.kind == "sandbox"}

    def verify_otp(self, req, s, body, q):
        email = self.auth.verify(body.get("email"), body.get("code"))
        if not email:
            raise HTTPError(401, "invalid or expired code")
        sess = self.sessions.create(email)
        req.set_cookie = f"sa_session={sess.token}; HttpOnly; SameSite=Strict; Path=/"
        return {"ok": True, "csrf": sess.csrf, "email": email}

    def dev_outbox(self, req, s, body, q):
        if self.cfg["mode"] == "live" or self.mailer.kind != "sandbox":
            raise HTTPError(400, "the sandbox mailbox is not available in live mode")
        m = self.mailer.last((q.get("email") or [""])[0].strip())
        return {"message": m}

    def logout(self, req, s, body, q):
        self.sessions.destroy(s.token, "signed_out")
        req.set_cookie = "sa_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0"
        return {"ok": True}

    def session_view(self, req, s, body, q):
        return {"email": s.email, "csrf": s.csrf, "step": s.step, "step_name": STEP_NAMES[s.step], "areas": s.areas,
                "connector": s.conn_info, "mode": self.cfg["mode"], "version": __version__,
                "has_scan": s.scan is not None, "has_mapping": s.mapping is not None,
                "mapping_locked": bool(s.mapping and s.mapping.locked), "has_results": s.results is not None,
                "idle_minutes": self.cfg["session"]["idle_minutes"],
                "as_of_default": self.cfg.get("as_of") or date.today().isoformat()}

    def activity(self, req, s, body, q):
        return {"entries": self.log.tail(s.email, 300), "chain": self.log.verify()}

    # -- 1 areas -----------------------------------------------------------------------------
    def catalog_areas(self, req, s, body, q):
        areas = [{k: a[k] for k in ("id", "family", "name", "question", "owner")} | {"tables": sorted(a["needs"])} for a in engine.AREAS]
        return {"areas": areas, "families": engine.FAMILIES, "canonical": canonical.field_list(), "selected": s.areas}

    def set_areas(self, req, s, body, q):
        ids = body.get("areas")
        if not isinstance(ids, list) or not ids:
            raise HTTPError(400, "choose at least one audit area")
        bad = [a for a in ids if a not in engine.AREA_BY_ID]
        if bad:
            raise HTTPError(400, f"unknown area {bad[0]}")
        ids = [a["id"] for a in engine.AREAS if a["id"] in ids]
        changed = ids != s.areas
        s.areas = ids
        if s.results is not None and changed:
            s.results = s.summary = None
            s.step = RUN
        s.step = max(s.step, CONNECTOR)
        self.log.append(s.email, "areas_selected", {"areas": ids})
        return self.session_view(req, s, body, q)

    # -- 2 connector -------------------------------------------------------------------------
    def catalog_connectors(self, req, s, body, q):
        return {"connectors": vendors.catalogue(), "mode": self.cfg["mode"],
                "sandbox_databases": connectors.sandbox_databases(self.cfg) if self.cfg["mode"] == "sandbox" else [],
                "defaults": self.cfg.get("connection_defaults", {})}

    def connector_test(self, req, s, body, q):
        vendor = vendors.CONNECTOR_BY_ID.get(body.get("vendor"))
        if not vendor:
            raise HTTPError(400, "choose a connector")
        if vendor.get("planned"):
            raise HTTPError(400, f"{vendor['name']}: {vendor['access']}")
        form = {k: (str(body.get(k)).strip() if body.get(k) is not None else None)
                for k in ("host", "port", "database", "schema", "username", "engine")}
        form["password"] = body.get("password") or ""
        s.reset(CONNECTOR)
        s.step = CONNECTOR
        steps = []
        t0 = time.time()
        try:
            con = connectors.open_connector(self.cfg, vendor, form)
            steps.append({"name": "Open connection", "ok": True, "detail": json.dumps(con.describe())})
        except connectors.ConnectorError as e:
            steps.append({"name": "Open connection", "ok": False, "detail": str(e)})
            self.log.append(s.email, "connector_failed", {"vendor": vendor["id"], "error": str(e)})
            return {"ok": False, "steps": steps}
        finally:
            form.pop("password", None)
            body.pop("password", None)
        try:
            probe = con.prove_read_only()
            steps.append({"name": "Prove read-only (write probe must fail)", "ok": True, "detail": probe["detail"]})
        except connectors.WriteAccessDetected as e:
            con.close()
            steps.append({"name": "Prove read-only (write probe must fail)", "ok": False, "detail": str(e)})
            self.log.append(s.email, "write_probe_succeeded", {"vendor": vendor["id"], "conn": con.describe(),
                                                               "action": "session stopped"})
            self.sessions.destroy(s.token, "write access detected")
            req.set_cookie = "sa_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0"
            return {"ok": False, "steps": steps, "session_ended": True,
                    "error": "The account can write to the database. SmartAudit stopped the session; ask the DBA for a SELECT-only account."}
        try:
            priv = con.privileges()
            steps.append({"name": "Privileges", "ok": priv["ok"], "detail": priv["detail"] + ("; " + "; ".join(priv["warnings"]) if priv["warnings"] else "")})
            tables = con.tables()
            steps.append({"name": "Catalogue", "ok": bool(tables), "detail": f"{len(tables)} tables or views visible"})
            info = con.server_info()
            steps.append({"name": "Server", "ok": True, "detail": f"{info['product']} {info['version']}"})
        except Exception as e:
            con.close()
            steps.append({"name": "Catalogue", "ok": False, "detail": f"{type(e).__name__}: {str(e)[:200]}"})
            return {"ok": False, "steps": steps}
        ok = all(x["ok"] for x in steps if x["name"] != "Privileges") and bool(tables)
        if not ok:
            con.close()
            return {"ok": False, "steps": steps}
        s.connector = con
        s.vendor = vendor
        s.conn_info = {"vendor": vendor["id"], "vendor_name": vendor["name"], "template": vendor["template"], **con.describe(),
                       "username": form.get("username") if self.cfg["mode"] != "sandbox" else "sandbox"}
        s.step = SCAN
        self.log.append(s.email, "connector_ok", {"conn": s.conn_info, "seconds": round(time.time() - t0, 2)})
        return {"ok": True, "steps": steps, "connector": s.conn_info}

    # -- 3 scan ------------------------------------------------------------------------------
    def scan(self, req, s, body, q):
        if s.connector is None:
            raise HTTPError(400, "connect first")
        s.reset(SCAN)
        res, prof = scanner.scan(s.connector, self.cfg["sample_rows"])
        s.scan, s.profiles = res, prof
        s.step = MAPPING
        self.log.append(s.email, "scan_completed", res["summary"] | {"excluded": res["excluded"], "dropped": res["dropped"],
                                                                     "masked": res["masked"]})
        return res

    def scan_result(self, req, s, body, q):
        return s.scan

    # -- 4 mapping ---------------------------------------------------------------------------
    def _mapping(self, s):
        if s.mapping is None:
            raise HTTPError(400, "propose a mapping first")
        return s.mapping

    def mapping_propose(self, req, s, body, q):
        if s.mapping is not None and s.mapping.locked:
            raise HTTPError(400, "mapping is locked; run a new scan to start again")
        s.reset(MAPPING)
        tpl = vendors.TEMPLATES.get(s.vendor.get("template")) if s.vendor.get("template") else None
        s.mapping = mapper.propose(s.scan, s.profiles, s.vendor["id"], tpl, s.connector)
        s.step = MAPPING
        st = s.mapping.stats()
        self.log.append(s.email, "mapping_proposed", {"version": s.mapping.version, "stats": st, "template": bool(tpl)})
        return s.mapping.view(engine.AREAS)

    def mapping_get(self, req, s, body, q):
        return self._mapping(s).view(engine.AREAS)

    def mapping_field(self, req, s, body, q):
        m = self._mapping(s)
        try:
            if "table_source" in body:
                m.set_table(body.get("canonical_table"), body.get("table_source") or None, s.connector)
                self.log.append(s.email, "mapping_table_changed", {"canonical_table": body.get("canonical_table"),
                                                                    "source": body.get("table_source"), "version": m.version})
            else:
                m.set_field(body.get("canonical_table"), body.get("field"), body.get("column") or None, s.connector)
                self.log.append(s.email, "mapping_field_changed", {"canonical_table": body.get("canonical_table"), "field": body.get("field"),
                                                                    "column": body.get("column"), "version": m.version})
        except (ValueError, KeyError) as e:
            raise HTTPError(400, str(e).strip("'"))
        return m.view(engine.AREAS)

    def mapping_code(self, req, s, body, q):
        m = self._mapping(s)
        try:
            m.set_code(body.get("key"), body.get("value"), body.get("canonical"))
        except ValueError as e:
            raise HTTPError(400, str(e))
        self.log.append(s.email, "mapping_code_set", {"key": body.get("key"), "value": body.get("value"),
                                                       "canonical": body.get("canonical"), "version": m.version})
        return m.view(engine.AREAS)

    def mapping_accept(self, req, s, body, q):
        m = self._mapping(s)
        try:
            m.accept_all()
        except ValueError as e:
            raise HTTPError(400, str(e))
        s.step = RUN
        self.log.append(s.email, "mapping_locked", {"version": m.version, "stats": m.stats(),
                                                     "readiness": [r for r in m.readiness(engine.AREAS) if not r["ready"]]})
        return m.view(engine.AREAS)

    # -- 5 run -------------------------------------------------------------------------------
    def audit_run(self, req, s, body, q):
        m = self._mapping(s)
        if not m.locked:
            raise HTTPError(400, "lock the mapping first")
        as_of = body.get("as_of") or self.cfg.get("as_of") or date.today().isoformat()
        try:
            date.fromisoformat(as_of)
        except (TypeError, ValueError):
            raise HTTPError(400, "as_of must be YYYY-MM-DD")
        t0 = time.time()
        s.reset(RUN)
        s.vault = extract.Vault()
        store, dq, ext_steps = extract.extract(s.connector, m.snapshot(), s.scan, s.vault)
        s.store, s.dq = store, dq
        res = engine.run(store, s.areas, as_of, self.cfg.get("engine"), m.readiness(engine.AREAS))
        s.results = res
        s.summary = reports.summary(res, dq, m)
        s.step = REPORTS
        secs = round(time.time() - t0, 2)
        h = s.summary["headline"]
        self.log.append(s.email, "audit_run", {"as_of": as_of, "areas": s.areas, "findings": h["findings"], "critical": h["critical"],
                                                "recoverable": h["recoverable"], "rows": dq["rows_total"], "seconds": secs,
                                                "mapping_version": m.version})
        return {"as_of": as_of, "scope": s.areas, "steps": ext_steps + res["steps"], "headline": h, "seconds": secs,
                "data_quality": dq["severity"], "rows": dq["rows_total"],
                "skipped": [a for a in res["areas"] if a["status"] == "skipped"]}

    # -- 6 reports ---------------------------------------------------------------------------
    def reports_summary(self, req, s, body, q):
        return s.summary

    def reports_findings(self, req, s, body, q):
        g = lambda k: (q.get(k) or [None])[0] or None  # noqa: E731
        fs = reports.filter_findings(s.results["findings"], g("area"), g("severity"), g("value_type"), g("owner"), g("q"))
        return {"findings": fs, "total": len(fs), "all": len(s.results["findings"])}

    def export(self, req, s, kind):
        self.require(s, REPORTS)
        fs = s.results["findings"]
        meta = {"user": s.email, "generated": datetime.now(timezone.utc).isoformat(timespec="seconds"),
                "connector": (s.conn_info or {}).get("vendor_name"), "mode": self.cfg["mode"], "as_of": s.results["as_of"],
                "areas": s.areas}
        if kind == "report.html":
            data, ctype = reports.html_report(s.summary, fs, meta), "text/html; charset=utf-8"
        elif kind == "findings.csv":
            data, ctype = reports.findings_csv(fs), "text/csv; charset=utf-8"
        elif kind == "adjustments.csv":
            data, ctype = reports.adjustments_csv(fs, s.vault), "text/csv; charset=utf-8"
        elif kind == "evidence.json":
            hashes = {"report.html": reports.sha256(reports.html_report(s.summary, fs, meta)),
                      "findings.csv": reports.sha256(reports.findings_csv(fs)),
                      "adjustments.csv": reports.sha256(reports.adjustments_csv(fs, s.vault))}
            self.log.append(s.email, "export", {"kind": kind, "restricted": False})
            data = reports.evidence_pack(meta, s.scan["summary"], s.mapping, s.dq, s.results, s.summary, self.log.tail(s.email, 1000),
                                         self.log.verify(), hashes)
            return data, "application/json; charset=utf-8"
        else:
            raise HTTPError(404, "unknown export")
        self.log.append(s.email, "export", {"kind": kind, "restricted": kind == "adjustments.csv", "sha256": reports.sha256(data)})
        return data, ctype


class Handler(BaseHTTPRequestHandler):
    server_version = "SmartAudit"
    sys_version = ""
    protocol_version = "HTTP/1.1"

    @property
    def app(self):
        return self.server.app

    def log_message(self, fmt, *args):
        if os.environ.get("SMARTAUDIT_HTTP_LOG"):
            sys.stderr.write("%s %s\n" % (self.log_date_time_string(), fmt % args))

    def _headers(self, status, ctype, length, extra=None):
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(length))
        self.send_header("Content-Security-Policy", CSP)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Cross-Origin-Opener-Policy", "same-origin")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()")
        self.send_header("Cache-Control", "no-store")
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()

    def _send(self, status, payload, extra=None):
        data = json.dumps(payload, default=str).encode()
        self._headers(status, "application/json; charset=utf-8", len(data), extra)
        self.wfile.write(data)

    def _error(self, status, msg):
        self._send(status, {"error": msg})

    def _guard(self):
        try:
            if not ipaddress.ip_address(self.client_address[0]).is_loopback:
                self._error(403, "loopback clients only")
                return False
        except ValueError:
            self._error(403, "loopback clients only")
            return False
        if self.headers.get("Host", "") not in self.app.hosts:
            self._error(421, "misdirected request: unexpected Host header")
            return False
        return True

    def _cookie(self):
        for part in (self.headers.get("Cookie") or "").split(";"):
            k, _, v = part.strip().partition("=")
            if k == "sa_session":
                return v
        return None

    def do_GET(self):
        self._dispatch("GET")

    def do_POST(self):
        self._dispatch("POST")

    def do_PUT(self):
        self._error(405, "method not allowed")

    do_DELETE = do_PATCH = do_PUT

    def _dispatch(self, method):
        self.set_cookie = None
        if not self._guard():
            return
        url = urlparse(self.path)
        path = url.path
        try:
            if method == "GET" and path in STATIC:
                return self._static(STATIC[path])
            if method == "GET" and path.startswith("/api/reports/export/"):
                s = self._session()
                data, ctype = self.app.export(self, s, path.rsplit("/", 1)[1])
                body = data.encode() if isinstance(data, str) else data
                name = path.rsplit("/", 1)[1]
                return self._headers(200, ctype, len(body), {"Content-Disposition": f'attachment; filename="smartaudit_{name}"'}) or \
                    self.wfile.write(body)
            route = self.app.routes.get((method, path))
            if not route:
                if any(p == path for (_, p) in self.app.routes):
                    raise HTTPError(405, "method not allowed")
                raise HTTPError(404, "not found")
            fn, step = route
            body = {}
            if method == "POST":
                ctype = (self.headers.get("Content-Type") or "").split(";")[0].strip()
                n = int(self.headers.get("Content-Length") or 0)
                if n > MAX_BODY:
                    raise HTTPError(400, "request too large")
                raw = self.rfile.read(n) if n else b""
                origin = self.headers.get("Origin")
                if origin and origin.replace("http://", "") not in self.app.hosts:
                    raise HTTPError(403, "cross-origin request refused")
                if raw and ctype != "application/json":
                    raise HTTPError(400, "JSON body required")
                try:
                    body = json.loads(raw or b"{}")
                except ValueError:
                    raise HTTPError(400, "invalid JSON")
                if not isinstance(body, dict):
                    raise HTTPError(400, "JSON object required")
            s = None
            if step is not None:
                s = self._session()
                if method == "POST":
                    sent = self.headers.get("X-SA-CSRF") or ""
                    if not secrets.compare_digest(sent.encode(), s.csrf.encode()):
                        raise HTTPError(403, "missing or invalid CSRF token")
                self.app.require(s, step)
            q = parse_qs(url.query)
            if s is not None:
                with s.lock:
                    out = fn(self, s, body, q)
            else:
                out = fn(self, s, body, q)
            extra = {"Set-Cookie": self.set_cookie} if self.set_cookie else None
            self._send(200, out, extra)
        except HTTPError as e:
            extra = {"Set-Cookie": self.set_cookie} if self.set_cookie else None
            self._send(e.status, {"error": e.message}, extra)
        except (BrokenPipeError, ConnectionResetError):
            pass
        except Exception as e:  # never leak internals to the browser
            traceback.print_exc()
            self.app.log.append(None, "server_error", {"path": path, "error": type(e).__name__})
            try:
                self._error(500, "internal error; see the console")
            except Exception:
                pass

    def _session(self):
        s = self.app.sessions.get(self._cookie())
        if s is None:
            raise HTTPError(401, "sign in first")
        return s

    def _static(self, name):
        path = os.path.join(WEB, name)
        with open(path, "rb") as fh:
            data = fh.read()
        ctype = mimetypes.guess_type(name)[0] or "application/octet-stream"
        if ctype.startswith("text/") or ctype in ("application/javascript",):
            ctype += "; charset=utf-8"
        self._headers(200, ctype, len(data))
        self.wfile.write(data)


class Server(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True

    def __init__(self, app):
        self.app = app
        super().__init__((app.cfg["host"], int(app.cfg["port"])), Handler)


def serve(cfg, ready=None):
    app = App(cfg)
    httpd = Server(app)

    def sweeper():
        while True:
            time.sleep(30)
            app.sessions.sweep()

    threading.Thread(target=sweeper, daemon=True).start()
    if ready:
        ready(httpd)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        app.sessions.clear_all()
        app.log.append(None, "server_stopped", {})
        httpd.server_close()
