#!/usr/bin/env python3
"""End-to-end API smoke test for a running sandbox (no third-party packages).

Usage: python3 tests/smoke/smoke.py http://localhost:8080 <platform-email> <platform-password> <platform-totp-secret>
Walks: platform sign-in (password + TOTP) -> create invite -> exchange invite -> persona switch ->
search -> cart -> tokenize test card -> checkout (approve, decline, 3DS) -> Pulse vote -> staff views -> reset.
"""
import base64, hashlib, hmac, json, struct, sys, time, urllib.request, urllib.error, http.cookiejar, uuid

BASE, EMAIL, PASSWORD, SECRET = sys.argv[1].rstrip("/"), sys.argv[2], sys.argv[3], sys.argv[4]
TENANT = sys.argv[5] if len(sys.argv) > 5 else "demo-paris"
jar = http.cookiejar.CookieJar()
opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))
results = []

def totp(secret, t=None):
    key = base64.b32decode(secret.upper() + "=" * (-len(secret) % 8))
    counter = int((t or time.time()) // 30)
    h = hmac.new(key, struct.pack(">Q", counter), hashlib.sha1).digest()
    o = h[-1] & 0x0F
    return f"{(struct.unpack('>I', h[o:o + 4])[0] & 0x7FFFFFFF) % 1000000:06d}"

def call(method, path, body=None, expect=200):
    data = None if body is None else json.dumps(body).encode()
    req = urllib.request.Request(BASE + path, data=data, method=method, headers={"Content-Type": "application/json", "X-MyShop": "1"})
    try:
        with opener.open(req, timeout=120) as r:
            status, payload = r.status, r.read()
    except urllib.error.HTTPError as e:
        status, payload = e.code, e.read()
    try:
        parsed = json.loads(payload) if payload else None
    except ValueError:
        parsed = payload[:200]
    ok = status == expect if isinstance(expect, int) else status in expect
    results.append((ok, method, path, status))
    print(("PASS" if ok else "FAIL"), method, path, status, "" if ok else str(parsed)[:300])
    return parsed

t = f"/api/t/{TENANT}"
call("POST", "/api/platform/auth/password", {"email": EMAIL, "password": PASSWORD})
call("POST", "/api/platform/auth/totp", {"code": totp(SECRET)})
overview = call("GET", "/api/platform/overview")
tenant = next(x for x in overview["tenants"] if x["code"] == TENANT)
inv = call("POST", f"/api/platform/clients/{tenant['tenantId']}/invites", {"label": "Smoke test", "persona": "everyday", "days": 1})
token = inv["link"].rsplit("/", 1)[1]
info = call("POST", f"{t}/demo/invite/{token}")
call("GET", f"{t}/demo/personas")
call("POST", f"{t}/demo/switch", {"persona": "everyday"})
me = call("GET", f"{t}/me")
assert me["persona"] == "everyday", me
call("GET", f"{t}/config")
home = call("GET", f"{t}/home")
res = call("GET", f"{t}/search?q=shampoo")
items = res.get("items") or res.get("results") or []
gtin = items[0]["gtin"]
call("GET", f"{t}/products/{gtin}?likeMe=true")
call("PUT", f"{t}/cart/lines", {"gtin": gtin, "qty": 2, "offerId": None})
opts = call("GET", f"{t}/checkout/options")
store_id = opts["stores"][0]["storeId"]
def place(pan, expect):
    tok = call("POST", f"{t}/psp/tokenize", {"pan": pan, "expiry": "12/30", "cvc": "123"})
    call("PUT", f"{t}/cart/lines", {"gtin": gtin, "qty": 1, "offerId": None})
    return call("POST", f"{t}/orders", {"deliveryType": "ClickCollect", "slotId": None, "storeId": store_id, "paymentMethod": "Card",
                                        "cardToken": tok["token"], "pointsToBurn": 0, "idempotencyKey": str(uuid.uuid4())}, expect)
ok_order = place("4242424242424242", 200)
place("4000000000000002", (402, 422))
challenge = place("4000000000003220", 200)
if challenge and challenge.get("challenge"):
    done = call("POST", f"{t}/payments/{challenge['challenge']['paymentId']}/challenge", {"success": True})
    print("3-D Secure completed:", done)
call("GET", f"{t}/orders")
call("GET", f"{t}/loyalty/me")
live = call("GET", f"{t}/pulse/live")
camps = live if isinstance(live, list) else live.get("campaigns", [])
if camps:
    call("POST", f"{t}/pulse/{camps[0]['campaignId']}/vote", {"answer": "WouldBuy", "statedPrice": None, "frequency": "Monthly", "deviceFingerprint": "smoke-" + str(uuid.uuid4())[:8]})
for persona, path in [("warehouse", "/admin/picks"), ("category", "/admin/pulse/board"), ("category", "/admin/sourcing"), ("owner", "/admin/kpis"),
                      ("supplier", "/partner/sourcing"), ("brand", "/partner/campaigns"), ("rider", "/partner/rider/jobs"), ("care", "/admin/returns"), ("finance", "/admin/loyalty")]:
    call("POST", f"{t}/demo/switch", {"persona": persona})
    call("GET", t + path)
call("POST", f"{t}/demo/switch", {"persona": "everyday"})
call("GET", f"{t}/admin/kpis", expect=403)  # shopper must not reach admin
call("GET", f"{t}/demo/inbox")
r = call("POST", f"{t}/demo/reset")
print("reset seconds:", r and r.get("seconds"))
failed = [x for x in results if not x[0]]
print(f"\n{len(results) - len(failed)}/{len(results)} checks passed")
sys.exit(1 if failed else 0)
