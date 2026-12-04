"""End-to-end write flows against a FRESH dev database (run once after a reset): setup wizard and go-live for SOLO,
equipment import, user administration and forced password change, API keys and REST API, signed webhooks,
work-order execution and sign-off, field-trip offline sync with conflict detection, platform onboarding and verification.
Needs port 9099 free on this machine for the webhook receiver. Usage: python3 flows.py
"""
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import re, json, hmac, hashlib, threading, time, uuid, urllib.request, urllib.error
from http.server import BaseHTTPRequestHandler, HTTPServer
from smoke import S, q, BASE

ok_count = fail_count = 0
def expect(cond, label, detail=""):
    global ok_count, fail_count
    if cond: ok_count += 1; print("ok  ", label)
    else: fail_count += 1; print("FAIL", label, str(detail)[:300])

def flash(s, path):
    body = s.get(path)[2]
    m = re.search(r'alert-success[^>]*>\s*<span>([^<]*)</span>', body); e = re.search(r'alert-danger[^>]*>\s*<span>([^<]*)</span>', body)
    return (m.group(1) if m else None), (e.group(1) if e else None)

def post(s, path, form, page="/"):
    form = dict(form); form["_csrf"] = s.csrf(page)
    return s.post(path, form, page)

def multipart(s, path, fields, fname, content, ctype, page="/"):
    fields = dict(fields); fields["_csrf"] = s.csrf(page)
    b = uuid.uuid4().hex; parts = []
    for k, v in fields.items():
        parts.append(f'--{b}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode())
    parts.append(f'--{b}\r\nContent-Disposition: form-data; name="file"; filename="{fname}"\r\nContent-Type: {ctype}\r\n\r\n'.encode() + content + b"\r\n")
    parts.append(f"--{b}--\r\n".encode())
    req = urllib.request.Request(BASE + path, data=b"".join(parts), headers={"Content-Type": f"multipart/form-data; boundary={b}", "Referer": BASE + page})
    try:
        r = s.op.open(req); return r.status, r.headers.get("Location"), r.read().decode()
    except urllib.error.HTTPError as e:
        return e.code, e.headers.get("Location"), e.read().decode("utf-8", "replace")

def api(key, method, path, body=None):
    req = urllib.request.Request(BASE + "/api/v1" + path, method=method, data=json.dumps(body).encode() if body else None,
                                 headers={"X-API-Key": key, "Content-Type": "application/json"})
    try:
        r = urllib.request.urlopen(req); return r.status, json.loads(r.read() or b"null")
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode()

# ---------------------------------------------------------------- webhook receiver
hooks = []
class H(BaseHTTPRequestHandler):
    def do_POST(self):
        body = self.rfile.read(int(self.headers["Content-Length"]))
        hooks.append((dict(self.headers), body)); self.send_response(204); self.end_headers()
    def log_message(self, *a): pass
HOOK_HOST = os.environ.get("MAT_HOOK_HOST", "127.0.0.1")  # use host.docker.internal when the app runs in Docker
srv = HTTPServer(("0.0.0.0", 9099), H); threading.Thread(target=srv.serve_forever, daemon=True).start()

# ---------------------------------------------------------------- A. SOLO wizard + import + go-live
s = S("facility_admin@SOLO"); expect(s.ok, "SOLO admin login")
st, loc, _ = s.get("/"); expect(loc and loc.endswith("/setup"), "DRAFT tenant redirected to setup", loc)
st, loc, _ = post(s, "/setup/identity", {"nameEn": "Solo Street Clinic Ltd", "nameAr": "عيادة سولو", "facilityType": "CLINIC",
                                        "licenceExpiry": "2027-06-30", "contactEmail": "admin@solo.invalid", "address": "1 Solo Street"}, "/setup?step=1")
expect(st == 302 and "step=2" in loc, "step 1 identity", (st, loc))
post(s, "/setup/site", {"code": "SOLO-MAIN", "name": "Solo main clinic", "siteType": "CLINIC", "country": "GB"}, "/setup?step=2")
site = q("select id from mat.site where code='SOLO-MAIN'"); expect(site, "site created")
post(s, "/setup/room", {"siteId": site, "code": "TR1", "name": "Treatment room 1", "roomType": "TREATMENT"}, "/setup?step=2")
st, loc, _ = post(s, "/setup/locations/done", {}, "/setup?step=2"); expect("step=3" in (loc or ""), "step 2 locations", loc)
st, loc, _ = post(s, "/setup/capabilities", {"caps": ["PRIMARY_CARE", "DENTAL", "EMERGENCY"]}, "/setup?step=3"); expect("step=4" in (loc or ""), "step 3 capabilities", loc)
post(s, "/setup/roles/adopt", {}, "/setup?step=4")
roles = q("select string_agg(code, ',') from mat.role_template where scope='TENANT'").split(",")
sod = q("select string_agg(code, ',') from mat.sod_rule where enabled_default").split(",")
st, loc, _ = post(s, "/setup/roles", {"enabled": roles, "sod": sod}, "/setup?step=4"); expect("step=5" in (loc or ""), "step 4 roles", (loc, flash(s, "/setup?step=4")))
tabs = q("select string_agg(code, ',') from mat.lifecycle_tab").split(",")
st, loc, _ = post(s, "/setup/tabs", {"tabs": tabs}, "/setup?step=5"); expect("step=6" in (loc or ""), "step 5 tabs", loc)
csv = ("asset_tag,device_type,site_code,room_code,manufacturer,model,serial_no,purchase_date,purchase_cost,currency_code,status\r\n"
       ",Defibrillator,SOLO-MAIN,TR1,Zoll,AED Plus,Z-1001,2022-03-01,1800,GBP,IN_SERVICE\r\n"
       ",dental chair,SOLO-MAIN,,Sirona,Intego,S-2002,2021-07-15,22000,GBP,\r\n"
       ",blood pressure monitr,SOLO-MAIN,TR1,Omron,HBP-1320,O-3003,,,,\r\n"
       ",Flux capacitor,SOLO-MAIN,,Acme,X,X-1,,,,\r\n"
       ",Defibrillator,NO-SUCH-SITE,,Zoll,AED,Z-9,,,,\r\n").encode()
st, loc, body = multipart(s, "/admin/import", {}, "solo.csv", csv, "text/csv", "/admin/import")
expect(st == 302 and "/admin/import/" in (loc or ""), "import upload", (st, loc, body[:200]))
batch = loc.rsplit("/", 1)[1]
print("     import rows:", q(f"select string_agg(row_no||':'||coalesce(matched_device_type_code,'-')||':'||coalesce(match_confidence::text,'-')||':'||confirmed||':'||array_to_string(errors,'|'), '  ' order by row_no) from mat.import_row where batch_id={batch}"))
unconf = q(f"select string_agg(id::text, ',') from mat.import_row where batch_id={batch} and not confirmed and cardinality(errors)=0")
any_type = q("select min(code) from mat.device_type where capability_code='PRIMARY_CARE'")
if unconf:
    post(s, f"/admin/import/{batch}/confirm", {f"type_{i}": any_type for i in unconf.split(",")}, f"/admin/import/{batch}")
st, loc, _ = post(s, f"/admin/import/{batch}/commit", {}, f"/admin/import/{batch}")
created = q(f"select count(*) from mat.import_row where batch_id={batch} and created_entity_id is not null")
expect(int(created) >= 3, f"import commit created {created} assets", flash(s, f"/admin/import/{batch}"))
st, loc, _ = post(s, "/setup/golive", {"note": "Initial configuration (test)"}, "/setup?step=6")
expect(q("select status from mat.tenant where code='SOLO'") == "LIVE", "SOLO go-live", flash(s, "/setup?step=6"))
expect(int(q("select count(*) from mat.maintenance_schedule s join mat.tenant t on t.id=s.tenant_id where t.code='SOLO'")) > 0, "schedules generated at go-live")
expect(q("select count(*) from mat.config_version c join mat.tenant t on t.id=c.tenant_id where t.code='SOLO' and c.is_active") == "1", "config version published")

# ---------------------------------------------------------------- B. users, password change, API keys, webhooks
a = S("facility_admin@GEMS"); expect(a.ok, "GEMS admin login")
site_g = q("select min(id) from mat.site where tenant_id=(select id from mat.tenant where code='GEMS')")
st, loc, _ = post(a, "/admin/users", {"username": "newtech", "displayName": "New Technician", "email": "newtech@demo.invalid",
                                      "roles": ["BIOMED_TECHNICIAN"], "sites": [site_g]}, "/admin/users/new")
msg, err = flash(a, "/admin/users"); temp = re.search(r"\): (\S+)$", msg or "")
expect(temp, "user created with temporary password", (msg, err))
n = S("newtech@GEMS", temp.group(1)); expect(n.ok, "new user signs in with temporary password")
st, loc, _ = n.get("/assets"); expect(loc and loc.endswith("/account/password"), "forced password change", loc)
st, loc, _ = post(n, "/account/password", {"current": temp.group(1), "password": "short", "confirm": "short"}, "/account/password")
expect("account/password" in (loc or ""), "weak password rejected", loc)
st, loc, _ = post(n, "/account/password", {"current": temp.group(1), "password": "Calibrate-2026!x", "confirm": "Calibrate-2026!x"}, "/account/password")
expect("login?changed" in (loc or ""), "password changed", loc)
n = S("newtech@GEMS", "Calibrate-2026!x"); expect(n.ok and n.get("/assets")[0] == 200, "sign in with new password")
st, loc, _ = post(a, "/admin/api-keys", {"name": "flow test", "write": "true"}, "/admin/api-keys")
msg, err = flash(a, "/admin/api-keys"); key = re.search(r"(matk_\w+)", msg or "")
expect(key, "API key created", (msg, err)); key = key.group(1)
st, loc, _ = post(a, "/admin/webhooks", {"name": "flow hook", "url": f"http://{HOOK_HOST}:9099/hook", "events": ["fault.reported", "workorder.closed"]}, "/admin/api-keys")
msg, err = flash(a, "/admin/api-keys"); secret = re.search(r"shown once: (\S+)$", msg or "")
expect(secret, "webhook created", (msg, err)); secret = secret.group(1)

st, body = api(key, "GET", "/sites"); expect(st == 200 and len(body) > 5, f"API sites ({len(body) if st == 200 else body})")
st, body = api(key, "GET", "/assets?limit=5"); expect(st == 200 and len(body["items"]) == 5 and body["nextAfterId"], "API assets page")
tag = body["items"][0]["asset_tag"]
st, body = api(key, "GET", f"/assets/{tag}"); expect(st == 200 and body["asset_tag"] == tag, "API asset by tag")
st, body = api(key, "GET", "/work-orders?status=OPEN&limit=3"); expect(st == 200 and len(body["items"]) == 3, "API work orders")
st, body = api(key, "POST", "/faults", {"assetTag": tag, "description": "Alarm sounds continuously (API test)", "severity": "HIGH", "reporter": "Ward 3 nurse"})
expect(st == 201 and body.get("workOrder", "").startswith("WO-"), "API fault -> corrective WO", body)
st, body = api("matk_wrongwrongwrong_123456", "GET", "/sites"); expect(st == 401, "API rejects bad key", st)
st, body = api("matk_GEMSdemo_7f3c9a1e5b2d4c6f8a0b1c2d3e4f5a6b", "POST", "/faults", {"assetTag": tag, "description": "x"})
expect(st == 403, "read-only key cannot write", st)
st, body = api(key, "GET", "/assets/DOES-NOT-EXIST"); expect(st == 404, "API 404 for unknown tag", st)
other = q("select asset_tag from mat.asset where tenant_id=(select id from mat.tenant where code='SAMC') limit 1")
st, body = api(key, "GET", f"/assets/{other}"); expect(st == 404, "API cannot see another tenant's asset (RLS)", st)

for i in range(30):
    if hooks: break
    time.sleep(1)
expect(hooks, "webhook delivered")
if hooks:
    hdr, body = hooks[0]
    sig = "sha256=" + hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()
    expect(hdr.get("X-MAT-Signature") == sig, "webhook HMAC signature valid")
    expect(json.loads(body)["type"] == "fault.reported", "webhook event type", body[:200])

# ---------------------------------------------------------------- C. work order execute + sign-off (separation of duties)
t = S("tech1@GEMS"); h = S("biomed_head@GEMS")
wo = q("""select w.id from mat.work_order w join mat.app_user u on u.username='tech1' and u.tenant_id=w.tenant_id
          where w.tenant_id=(select id from mat.tenant where code='GEMS') and w.status='OPEN' and w.kind='PM'
          and (u.all_sites or w.site_id in (select site_id from mat.user_site where user_id=u.id)) order by w.id limit 1""")
st, loc, _ = post(t, f"/workorders/{wo}/start", {}, f"/workorders/{wo}")
expect(q(f"select status from mat.work_order where id={wo}") == "IN_PROGRESS", "tech starts WO", flash(t, f"/workorders/{wo}"))
page = t.get(f"/workorders/{wo}")[2]
form = {}
for m in re.finditer(r'name="item_(\d+)"[^>]*', page):
    tagtxt = m.group(0); iid = m.group(1)
    if 'type="number"' in tagtxt or 'inputmode' in tagtxt:
        lim = q(f"select coalesce((coalesce(min_value,0)+coalesce(max_value,min_value+1,1))/2, 1) from mat.checklist_item where id={iid}")
        form[f"item_{iid}"] = lim
    else:
        form[f"item_{iid}"] = "PASS"
expect(form, f"checklist rendered ({len(form)} items)")
post(t, f"/workorders/{wo}/readings", form, f"/workorders/{wo}")
post(t, f"/workorders/{wo}/complete", {"labourMinutes": "45", "findings": "All checks passed (flow test)."}, f"/workorders/{wo}")
expect(q(f"select status||'/'||result from mat.work_order where id={wo}") == "AWAITING_SIGNOFF/PASS", "WO submitted for sign-off", flash(t, f"/workorders/{wo}"))
st, loc, _ = post(h, f"/workorders/{wo}/signoff", {"password": "wrong"}, f"/workorders/{wo}")
expect(q(f"select status from mat.work_order where id={wo}") == "AWAITING_SIGNOFF", "sign-off with wrong password refused")
post(h, f"/workorders/{wo}/signoff", {"password": "dev"}, f"/workorders/{wo}")
expect(q(f"select status from mat.work_order where id={wo}") == "CLOSED", "head signs off", flash(h, f"/workorders/{wo}"))
expect(q(f"select count(*) from mat.maintenance_schedule s join mat.work_order w on w.schedule_id=s.id where w.id={wo} and s.last_done_date=current_date") == "1",
       "schedule rolled forward")

# ---------------------------------------------------------------- D. trip offline pack + sync with conflict
trip = q("select min(id) from mat.field_trip where tenant_id=(select id from mat.tenant where code='GEMS')")
st, _, packtxt = h.get(f"/trips/{trip}/pack.json"); pack = json.loads(packtxt)
expect(pack["workOrders"], f"trip pack with {len(pack['workOrders'])} work orders")
w1, w2 = pack["workOrders"][0], pack["workOrders"][1]
q(f"update mat.work_order set priority = 'URGENT' where id = {w2['id']}")  # server-side change -> conflict
res = {"trip": pack["trip"], "device": "tablet-07", "results": []}
for w, ver in ((w1, w1["version"]), (w2, w2["version"])):
    readings = {f"item_{c['id']}": ("PASS" if c["item_type"] == "CHECK" else str(c["min_value"] if c["min_value"] is not None else 1)) for c in w["checklist"]}
    res["results"].append({"workOrderId": w["id"], "version": ver, "readings": readings, "labourMinutes": 20, "findings": "Done offline", "complete": True})
st, loc, body = multipart(t, f"/trips/{trip}/sync", {}, "results.json", json.dumps(res).encode(), "application/json", f"/trips/{trip}")
msg, err = flash(t, f"/trips/{trip}")
expect(msg and "1 results applied, 1 conflicts" in msg, "sync applied 1 / conflict 1", (msg, err))

# ---------------------------------------------------------------- E. platform: onboard + verify
p = S("platform@PLATFORM"); expect(p.ok, "platform login")
st, loc, _ = post(p, "/platform/tenants", {"code": "NEWCL", "name": "New Clinic", "country": "GB", "authority": "GB-CQC",
                                           "registrationNo": "12345", "adminUser": "admin", "adminName": "Admin"}, "/platform/tenants")
msg, err = flash(p, "/platform/tenants"); expect(err and "not valid" in err, "invalid registration number rejected", (msg, err))
st, loc, _ = post(p, "/platform/tenants", {"code": "NEWCL", "name": "New Clinic", "country": "GB", "authority": "GB-CQC",
                                           "registrationNo": "1-555000111", "adminUser": "admin", "adminName": "Admin"}, "/platform/tenants")
msg, err = flash(p, "/platform/tenants"); expect(msg and "NEWCL" in msg, "tenant onboarded", (msg, err))
tid = q("select id from mat.tenant where code='SOLO'")
post(p, f"/platform/tenants/{tid}/verify", {"approve": "true"}, "/platform/tenants")
expect(q("select verification_status from mat.tenant where code='SOLO'") == "VERIFIED", "SOLO verified by platform")
st, body = api(key, "GET", "/sites"); expect(st == 200, "API still works")
expect(q("select bool_and(v.chain_ok) from mat.tenant t, lateral mat.verify_audit_chain(t.id, NULL, NULL) v") == "t", "audit hash chains intact for all tenants")
print(f"\nRESULT ok={ok_count} fail={fail_count}")
