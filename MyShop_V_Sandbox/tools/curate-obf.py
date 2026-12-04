#!/usr/bin/env python3
"""Curate the raw Open Beauty Facts extract into sandbox catalogue rows.

Maps each product to a sandbox GPC brick with keyword rules over categories and
name, drops food/unclassifiable rows and writes obf-products.jsonl that the
seeder loads (MyShop.Seed import-obf / DemoSeeder.EnsureGlobalAsync).
Usage: python3 tools/curate-obf.py sandbox/seed/data/obf-raw.jsonl sandbox/seed/data/obf-products.jsonl
"""
import json, re, sys

RULES = [  # (brick, regex over "categories + name"), first match wins
    (91010301, r"sun|spf|solaire|solar|bronz|after-sun"),
    (91050201, r"perfum|parfum|fragranc|eau-de-toilette|eau de toilette|cologne"),
    (91030102, r"mouthwash|bain-de-bouche|bain de bouche|mouth-rinse|enjuague"),
    (91030101, r"toothpaste|dentifrice|tooth|dental|dent|pasta de dientes|zahnpasta"),
    (91020102, r"conditioner|apres-shampo|après-shampo|apres shampo|après shampo|acondicionador|spülung|hair-mask|masque"),
    (91020101, r"shampoo|shampoing|champ[uú]"),
    (91020201, r"hair|cheveux|gel-coiff|styling|hairspray|laque|cabello"),
    (91040201, r"deodorant|d[ée]odorant|antiperspirant|desodorante|deo"),
    (91040101, r"shower|douche|ducha|bath|bain|dusch"),
    (91040102, r"soap|savon|jab[oó]n|seife"),
    (91050101, r"lip|l[eè]vre|labial|rouge-a-levre|lipstick|baume"),
    (91050102, r"mascara|eye|yeux|eyeliner|kohl|sourcil"),
    (91050103, r"foundation|make-up|makeup|maquillage|fond-de-teint|powder|poudre|blush|concealer|nail|vernis|ongle"),
    (91060101, r"wipe|lingette|toallita"),
    (91060201, r"baby|b[ée]b[ée]|infant|kid|enfant"),
    (91010103, r"serum|s[ée]rum|essence|ampoule"),
    (91010102, r"cleans|nettoy|micellar|micellaire|demaquill|démaquill|makeup-remover|face-wash|scrub|gommage|exfoli|toner|tonique|lotion-tonique"),
    (91010202, r"hand|mains|manos"),
    (91010201, r"body|corps|corporal|k[öo]rper|body-milk|lait-corps"),
    (91010101, r"cream|cr[eè]me|crema|moistur|hydrat|face|visage|facial|day|nuit|night|anti-age|anti-ride|skin|peau"),
    (92010101, r"protein|whey|prot[ée]ine"),
]
FOOD = re.compile(r"en:(dairies|beverages|snacks|meals|fruits|vegetables|cereals|sweet|confection|breads|cheeses|meats|fishes|plant-based-foods|desserts|condiments|sauces|spreads|chocolate|biscuits|yogurts)")

def gtin14(code: str) -> str:
    return code.zfill(14)

def main(src, dst):
    kept = dropped = 0
    out = open(dst, "w", encoding="utf-8")
    for line in open(src, encoding="utf-8"):
        p = json.loads(line)
        cats = " ".join(p.get("categories_tags") or [])
        name = (p.get("product_name") or "").strip()
        if FOOD.search(cats.lower()) or len(name) < 3:
            dropped += 1; continue
        hay = (cats + " " + name).lower()
        brick = next((b for b, rx in RULES if re.search(rx, hay)), None)
        if brick is None:
            dropped += 1; continue
        brand = (p.get("brands") or "").split(",")[0].strip() or "Unbranded"
        out.write(json.dumps({
            "gtin": gtin14(p["code"]), "name": name[:200], "brand": brand[:120], "brick": brick,
            "size": (p.get("quantity") or "")[:40] or None,
            "ingredients": (p.get("ingredients_text") or "")[:2000] or None,
            "image": p.get("image_front_small_url"), "source": "OBF", "sourceRef": p["code"],
        }, ensure_ascii=False) + "\n")
        kept += 1
    print(f"kept {kept}, dropped {dropped}")

if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
