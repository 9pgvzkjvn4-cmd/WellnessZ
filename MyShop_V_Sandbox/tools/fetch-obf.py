#!/usr/bin/env python3
"""Fetch an Open Beauty Facts extract (ODbL) for the sandbox catalogue.

Writes JSONL with code, product_name, brands, categories_tags, image url,
ingredients and quantity. Run once; the result is committed under
sandbox/seed/data/ and loaded by `MyShop.Seed import-obf`.
Data licence: ODbL (database) / DbCL (contents); attribution "Open Beauty Facts"
must be shown wherever the data is displayed (the storefront footer does this).
"""
import json, sys, time, urllib.request, urllib.parse

OUT = sys.argv[1] if len(sys.argv) > 1 else "obf-extract.jsonl"
PAGES = int(sys.argv[2]) if len(sys.argv) > 2 else 45
FIELDS = "code,product_name,brands,categories_tags,image_front_small_url,ingredients_text,quantity"
UA = "MyShopSandboxSeed/1.0 (sandbox catalogue extract)"

def gtin_ok(code: str) -> bool:
    if not code.isdigit() or len(code) not in (8, 12, 13, 14):
        return False
    g = code.zfill(14)
    s = sum(int(d) * (3 if i % 2 == 0 else 1) for i, d in enumerate(g[:13]))
    return (10 - s % 10) % 10 == int(g[13])

seen = set()
with open(OUT, "w", encoding="utf-8") as f:
    for page in range(1, PAGES + 1):
        q = urllib.parse.urlencode({"page_size": 100, "page": page, "fields": FIELDS, "sort_by": "unique_scans_n"})
        req = urllib.request.Request(f"https://world.openbeautyfacts.org/api/v2/search?{q}", headers={"User-Agent": UA})
        for attempt in range(4):
            try:
                with urllib.request.urlopen(req, timeout=60) as r:
                    data = json.load(r)
                break
            except Exception as e:  # noqa: BLE001
                print(f"page {page} attempt {attempt}: {e}", file=sys.stderr)
                time.sleep(15)
        else:
            continue
        kept = 0
        for p in data.get("products", []):
            code = (p.get("code") or "").strip()
            if code in seen or not gtin_ok(code) or not p.get("product_name") or not p.get("image_front_small_url"):
                continue
            seen.add(code)
            f.write(json.dumps(p, ensure_ascii=False) + "\n")
            kept += 1
        print(f"page {page}: kept {kept}, total {len(seen)}", flush=True)
        time.sleep(7)
