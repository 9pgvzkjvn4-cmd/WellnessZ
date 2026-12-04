#!/usr/bin/env python3
"""Validator for the MediTwist sandbox illustrative content packs.

Stdlib only. Run from any directory:  python3 -I check_packs.py
Paths are resolved relative to this script file. Prints OK and exits 0 when
every check passes; otherwise lists the failures and exits 1.
"""
import datetime
import glob
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
IL = " (illustrative)"

SPECIALTIES = {"EMERGENCY": 1, "CARDIOLOGY": 2, "PAEDIATRICS": 3, "MEDICINE": 4, "ICU": 5}
SOURCES = {"NICE", "SIGN", "RCUK", "RCPCH", "BTS", "ESC", "AHA", "ACC", "ADA", "GINA", "GOLD", "SCCM",
           "ESICM", "WHO", "KDIGO", "ICMR", "NHM-IN", "MOHAP-AE", "SCFHS-SA", "NHMRC-AU", "CDC", "ERC", "ILCOR"}
KINDS = {"Evidence", "Threshold", "Drug", "Contact", "Text"}
SECTIONS = {"Dose", "Administration", "Monitoring", "Interactions", "Evidence", "PlainLanguage"}
EXPECTED_FILES = {"EMERGENCY-1.0.0.json", "CARDIOLOGY-1.0.0.json", "CARDIOLOGY-1.1.0.json",
                  "PAEDIATRICS-1.0.0.json", "MEDICINE-1.0.0.json", "ICU-1.0.0.json"}
EXPECTED_COUNTS = {"EMERGENCY": (10, ["SEPSIS-ADULT", "CHEST-PAIN"]),
                   "CARDIOLOGY": (10, ["HTN-ADULT", "HF-FOLLOWUP"]),
                   "PAEDIATRICS": (8, ["ASTHMA-CHILD"]),
                   "MEDICINE": (10, ["T2DM-REVIEW", "COPD-EXAC"]),
                   "ICU": (6, ["SEDATION-DELIRIUM"])}

DOSE_RE = re.compile(
    r"\b\d+(\.\d+)?\s*(mg|mcg|µg|micrograms?|g|grams?|ml|mL|L|units?|IU|mmol|mg/kg|tablets?|puffs?|drops?)\b",
    re.IGNORECASE)
PERCENT_RE = re.compile(r"\d\s*%")
CARD_ID_RE = re.compile(r"^3f1c2a10-0000-4000-8000-0000000(\d{2})(\d{3})$")
PATHWAY_ID_RE = re.compile(r"^7a2e9c40-0000-4000-8000-0000000(\d{2})(\d{3})$")
NUMBER_RE = re.compile(r"^-?\d+(\.\d+)?$")
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")

errors = []


def err(where, msg):
    errors.append(f"{where}: {msg}")


def check_text(where, text, plain=False):
    """Common no-dose rules for any free text."""
    if not isinstance(text, str) or not text.strip():
        err(where, "missing or empty text")
        return
    m = DOSE_RE.search(text)
    if m:
        err(where, f"dose pattern found: {m.group(0)!r}")
    if PERCENT_RE.search(text):
        err(where, "percentage found in text (thresholds belong in Threshold fields)")
    if "mmol" in text.lower():
        err(where, "'mmol' found in text")
    if plain and re.search(r"\d", text):
        err(where, "plain-language text must not contain numbers")


def card_search_text(card):
    parts = [card.get("title", ""), card.get("statement", ""), card.get("plainLanguage", "")]
    parts += card.get("keywords", [])
    return "\n".join(parts).lower()


# ------------------------------------------------------------------ packs
def check_card(where, card, ss, seen_ids):
    cid = card.get("cardId")
    m = CARD_ID_RE.match(cid or "")
    if not m:
        err(where, f"cardId {cid!r} does not follow the id scheme")
    elif int(m.group(1)) != ss:
        err(where, f"cardId {cid} has pack number {m.group(1)}, expected {ss:02d}")
    if cid in seen_ids:
        err(where, f"duplicate id {cid}")
    seen_ids.add(cid)
    where = f"{where} [{cid}]"

    title = card.get("title", "")
    if not title.endswith(IL):
        err(where, "title does not end with ' (illustrative)'")
    check_text(f"{where} title", title)
    check_text(f"{where} statement", card.get("statement"))
    check_text(f"{where} plainLanguage", card.get("plainLanguage"), plain=True)

    if not isinstance(card.get("grade"), int) or isinstance(card.get("grade"), bool) or not 1 <= card["grade"] <= 4:
        err(where, f"grade must be integer 1..4, got {card.get('grade')!r}")
    if card.get("strength") not in ("Strong", "Conditional"):
        err(where, f"bad strength {card.get('strength')!r}")
    if card.get("sourceCode") not in SOURCES:
        err(where, f"sourceCode {card.get('sourceCode')!r} not allowed")
    ref = card.get("sourceReference", "")
    if "(illustrative summary)" not in ref:
        err(where, "sourceReference must say '(illustrative summary)'")
    check_text(f"{where} sourceReference", ref)
    if card.get("languageCode") != "en":
        err(where, "languageCode must be 'en'")
    due = card.get("reviewDue", "")
    try:
        if not DATE_RE.match(due):
            raise ValueError
        datetime.date.fromisoformat(due)
    except (ValueError, TypeError):
        err(where, f"reviewDue {due!r} is not an ISO date")
    kws = card.get("keywords")
    if not isinstance(kws, list) or not 3 <= len(kws) <= 6:
        err(where, "keywords must be a list of 3-6 entries")
    else:
        for k in kws:
            if not isinstance(k, str) or k != k.lower() or not k.strip():
                err(where, f"keyword {k!r} must be non-empty lower-case text")
            else:
                check_text(f"{where} keyword", k)

    trs = card.get("translations") or []
    langs = [t.get("languageCode") for t in trs]
    if sorted(langs) != ["ar", "hi"]:
        err(where, f"translations must be exactly hi and ar, got {langs}")
    for t in trs:
        tw = f"{where} translation {t.get('languageCode')}"
        if not t.get("title", "").endswith(IL):
            err(tw, "title does not end with ' (illustrative)'")
        check_text(f"{tw} title", t.get("title"))
        check_text(f"{tw} statement", t.get("statement"))
        check_text(f"{tw} plainLanguage", t.get("plainLanguage"), plain=True)


def check_pathway(where, pw, code, ss, seen_ids):
    pid = pw.get("pathwayId")
    m = PATHWAY_ID_RE.match(pid or "")
    if not m:
        err(where, f"pathwayId {pid!r} does not follow the id scheme")
    elif int(m.group(1)) != ss:
        err(where, f"pathwayId {pid} has pack number {m.group(1)}, expected {ss:02d}")
    if pid in seen_ids:
        err(where, f"duplicate id {pid}")
    seen_ids.add(pid)

    d = pw.get("definition") or {}
    where = f"{where} [{d.get('code')}]"
    if not d.get("title", "").endswith(IL):
        err(where, "pathway title does not end with ' (illustrative)'")
    check_text(f"{where} title", d.get("title"))
    if d.get("specialtyCode") != code:
        err(where, f"specialtyCode {d.get('specialtyCode')!r} != {code}")
    if "(illustrative summary)" not in d.get("sourceReference", ""):
        err(where, "sourceReference must say '(illustrative summary)'")

    fields = d.get("fields") or []
    if not 8 <= len(fields) <= 12:
        err(where, f"must have 8-12 fields, has {len(fields)}")
    paths = [f.get("path") for f in fields]
    if len(set(paths)) != len(paths):
        err(where, "duplicate field paths")

    sections = set()
    locked_evidence = threshold_ok = drug_ok = dose_text_ok = 0
    contacts = 0
    by_path = {}
    for f in fields:
        fw = f"{where} field {f.get('path')}"
        by_path[f.get("path")] = f
        kind, section, value, unit = f.get("kind"), f.get("section"), f.get("value"), f.get("unit")
        locked, stricter = f.get("isLocked"), f.get("stricterWhen")
        if kind not in KINDS:
            err(fw, f"bad kind {kind!r}")
        if section not in SECTIONS:
            err(fw, f"bad section {section!r}")
        sections.add(section)
        if not isinstance(locked, bool):
            err(fw, "isLocked must be boolean")
        if not f.get("label"):
            err(fw, "missing label")
        else:
            check_text(f"{fw} label", f["label"])
        if not isinstance(value, str) or not value.strip():
            err(fw, "value must be a non-empty string")
            continue
        # no dose pattern in any field value, whatever the section
        m = DOSE_RE.search(value)
        if m:
            err(fw, f"dose pattern found in field value: {m.group(0)!r}")
        if section == "Dose" and f.get("clinicianSupplied") is True:
            err(fw, "clinicianSupplied dose values are not allowed in sandbox packs")

        if kind == "Threshold":
            if not NUMBER_RE.match(value):
                err(fw, f"Threshold value must be a bare number string, got {value!r}")
            if not unit or "mmol" in unit.lower():
                err(fw, f"Threshold unit missing or not allowed: {unit!r}")
            if stricter not in ("Lower", "Higher"):
                err(fw, "Threshold stricterWhen must be Lower or Higher")
            if locked:
                err(fw, "Threshold fields must be unlocked")
            else:
                threshold_ok += 1
        else:
            if stricter != "NotApplicable":
                err(fw, "non-Threshold stricterWhen must be NotApplicable")
            if unit is not None:
                err(fw, "non-Threshold unit must be null")
            check_text(f"{fw} value", value, plain=(section == "PlainLanguage"))
        if kind == "Evidence" and locked:
            locked_evidence += 1
        if kind == "Drug":
            if section != "Dose":
                err(fw, "Drug fields must be in section Dose")
            if value != value.lower():
                err(fw, "Drug value must be a lower-case generic name")
            if not locked and section == "Dose":
                drug_ok += 1
        if kind == "Text" and section == "Dose":
            if value != "Dose per local formulary":
                err(fw, "Dose text must be exactly 'Dose per local formulary'")
            elif locked:
                dose_text_ok += 1
        if kind == "Contact":
            contacts += 1
            if section != "Administration":
                err(fw, "Contact field must be in section Administration")

    missing = SECTIONS - sections
    if missing:
        err(where, f"sections not used: {sorted(missing)}")
    if not locked_evidence:
        err(where, "needs a locked Evidence field")
    if not threshold_ok:
        err(where, "needs an unlocked Threshold field with stricterWhen Lower/Higher")
    if not drug_ok:
        err(where, "needs an unlocked Drug field in section Dose")
    if not dose_text_ok:
        err(where, "needs a locked Text field in Dose with 'Dose per local formulary'")
    if contacts != 1:
        err(where, f"needs exactly one Contact field, has {contacts}")
    for p in ("plain.summary", "plain.questions"):
        f = by_path.get(p)
        if not f or f.get("kind") != "Text" or f.get("section") != "PlainLanguage":
            err(where, f"needs {p} as a Text field in section PlainLanguage")
    q = by_path.get("plain.questions")
    if q and isinstance(q.get("value"), str):
        lines = q["value"].split("\n")
        if len(lines) != 3 or not all(line.strip() for line in lines):
            err(where, "plain.questions must hold exactly 3 questions separated by newlines")

    # translations of the two PlainLanguage fields: hi and ar, placed right after "fields"
    keys = list(d.keys())
    if "translations" not in keys or "fields" not in keys or keys.index("translations") != keys.index("fields") + 1:
        err(where, "definition.translations must be present and placed right after fields")
    trs = d.get("translations") or []
    langs = [t.get("languageCode") for t in trs if isinstance(t, dict)]
    if sorted(langs) != ["ar", "hi"] or len(trs) != 2:
        err(where, f"pathway translations must be exactly hi and ar, got {langs}")
    for t in trs:
        if not isinstance(t, dict):
            err(where, "pathway translation must be an object")
            continue
        tw = f"{where} translation {t.get('languageCode')}"
        tf = t.get("fields")
        if not isinstance(tf, dict) or set(tf) != {"plain.summary", "plain.questions"}:
            err(tw, "fields must hold exactly plain.summary and plain.questions")
            continue
        for p in ("plain.summary", "plain.questions"):
            check_text(f"{tw} {p}", tf[p], plain=True)
        tq = tf["plain.questions"]
        if isinstance(tq, str):
            tlines = tq.split("\n")
            if len(tlines) != 3 or not all(line.strip() for line in tlines):
                err(tw, "plain.questions must hold exactly 3 questions separated by newlines")
    return d.get("code")


def load_packs():
    packs = {}
    files = sorted(glob.glob(os.path.join(HERE, "*.json")))
    names = {os.path.basename(f) for f in files}
    if names != EXPECTED_FILES:
        err("files", f"expected {sorted(EXPECTED_FILES)}, found {sorted(names)}")
    for path in files:
        name = os.path.basename(path)
        try:
            with open(path, encoding="utf-8") as fh:
                pack = json.load(fh)
        except (OSError, ValueError) as e:
            err(name, f"JSON does not parse: {e}")
            continue
        packs[name] = pack
    return packs


def check_pack(name, pack):
    code = pack.get("specialtyCode")
    if code not in SPECIALTIES:
        err(name, f"bad specialtyCode {code!r}")
        return
    ss = SPECIALTIES[code]
    if pack.get("packCode") != code:
        err(name, "packCode must equal specialtyCode")
    if name != f"{code}-{pack.get('version')}.json":
        err(name, "file name does not match packCode-version")
    if pack.get("sourceCode") not in SOURCES:
        err(name, f"pack sourceCode {pack.get('sourceCode')!r} not allowed")
    if not pack.get("title", "").endswith(IL):
        err(name, "pack title does not end with ' (illustrative)'")

    seen = set()
    cards = pack.get("cards") or []
    for c in cards:
        check_card(name, c, ss, seen)
    codes = [check_pathway(name, pw, code, ss, seen) for pw in pack.get("pathways") or []]

    n_cards, want_codes = EXPECTED_COUNTS[code]
    if len(cards) != n_cards:
        err(name, f"expected {n_cards} cards, found {len(cards)}")
    if codes != want_codes:
        err(name, f"expected pathways {want_codes}, found {codes}")

    early = [c for c in cards if c.get("reviewDue", "") < "2027-03-01" and c.get("reviewDue", "") >= "2027-01-01"]
    if not 2 <= len(early) <= 4:
        err(name, f"expected about 3 cards due for review in 2027-01..2027-02, found {len(early)}")
    if any(not c.get("reviewDue", "").startswith("2027-") for c in cards):
        err(name, "all reviewDue dates should fall in 2027")


def check_cardiology_diff(packs):
    a, b = packs.get("CARDIOLOGY-1.0.0.json"), packs.get("CARDIOLOGY-1.1.0.json")
    if not a or not b:
        return
    if b.get("version") != "1.1.0":
        err("CARDIOLOGY-1.1.0.json", "version must be 1.1.0")
    if a.get("cards") != b.get("cards"):
        err("CARDIOLOGY-1.1.0.json", "cards must be identical to 1.0.0")
    for k in a:
        if k not in ("version", "pathways") and a[k] != b.get(k):
            err("CARDIOLOGY-1.1.0.json", f"top-level {k!r} differs from 1.0.0")
    pa, pb = a.get("pathways", []), b.get("pathways", [])
    if len(pa) != len(pb):
        err("CARDIOLOGY-1.1.0.json", "pathway count differs from 1.0.0")
        return
    expected_changes = {
        ("HTN-ADULT", "diagnosis.evidence"): (
            "Confirm hypertension with ambulatory monitoring, or home monitoring if ambulatory monitoring is "
            "unsuitable, whenever clinic blood pressure is at or above the clinic threshold."),
        ("HTN-ADULT", "diagnosis.clinicSystolic"): "130",
    }
    seen_changes = set()
    for x, y in zip(pa, pb):
        dx, dy = x["definition"], y["definition"]
        if x["pathwayId"] != y["pathwayId"] or {k: v for k, v in dx.items() if k != "fields"} != \
                {k: v for k, v in dy.items() if k != "fields"} or len(dx["fields"]) != len(dy["fields"]):
            err("CARDIOLOGY-1.1.0.json", f"pathway {dx.get('code')} metadata differs from 1.0.0")
            continue
        for fx, fy in zip(dx["fields"], dy["fields"]):
            key = (dx["code"], fx["path"])
            if key in expected_changes:
                if fy["value"] != expected_changes[key]:
                    err("CARDIOLOGY-1.1.0.json", f"{key} has unexpected value {fy['value']!r}")
                if {k: v for k, v in fx.items() if k != "value"} != {k: v for k, v in fy.items() if k != "value"}:
                    err("CARDIOLOGY-1.1.0.json", f"{key} changed more than its value")
                seen_changes.add(key)
            elif fx != fy:
                err("CARDIOLOGY-1.1.0.json", f"unexpected change in {key}")
    if seen_changes != set(expected_changes):
        err("CARDIOLOGY-1.1.0.json", "expected HTN-ADULT changes not found")
    htn_a = next((f for p in pa if p["definition"]["code"] == "HTN-ADULT" for f in p["definition"]["fields"]
                  if f["path"] == "diagnosis.clinicSystolic"), None)
    if not htn_a or htn_a["value"] != "140":
        err("CARDIOLOGY-1.0.0.json", "HTN-ADULT diagnosis.clinicSystolic must be 140 in 1.0.0")


# ------------------------------------------------------------------ review log
def check_review_log(packs):
    path = os.path.join(HERE, "REVIEW-LOG.md")
    try:
        with open(path, encoding="utf-8") as fh:
            text = fh.read()
    except OSError as e:
        err("REVIEW-LOG.md", f"cannot read: {e}")
        return
    if "not clinically reviewed" not in text:
        err("REVIEW-LOG.md", "must state content is 'not clinically reviewed'")
    rows = set()
    for line in text.splitlines():
        if not line.startswith("|") or line.startswith("|---"):
            continue
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        if len(cells) != 8 or cells[0] == "Pack":
            continue
        pack, version, typ, rid, title, reviewer, date, _notes = cells
        rows.add((pack, version, typ, rid))
        if reviewer or date:
            err("REVIEW-LOG.md", f"Reviewer and Date must be empty in sandbox (row {rid})")
        if not title.endswith(IL):
            err("REVIEW-LOG.md", f"row {rid} title does not end with ' (illustrative)'")
    for name, pack in packs.items():
        if pack.get("version") != "1.0.0":
            continue
        code = pack.get("specialtyCode")
        for c in pack.get("cards", []):
            if (code, "1.0.0", "Card", c.get("cardId")) not in rows:
                err("REVIEW-LOG.md", f"missing row for card {code} {c.get('cardId')}")
        for p in pack.get("pathways", []):
            if (code, "1.0.0", "Pathway", p.get("pathwayId")) not in rows:
                err("REVIEW-LOG.md", f"missing row for pathway {code} {p.get('pathwayId')}")
    c11 = packs.get("CARDIOLOGY-1.1.0.json")
    if c11:
        htn = next((p for p in c11.get("pathways", []) if p["definition"]["code"] == "HTN-ADULT"), None)
        if not htn or ("CARDIOLOGY", "1.1.0", "Pathway", htn["pathwayId"]) not in rows:
            err("REVIEW-LOG.md", "missing row for CARDIOLOGY 1.1.0 HTN-ADULT change")


# ------------------------------------------------------------------ demo queries
def parse_queries():
    path = os.path.join(HERE, "DEMO-QUERIES.md")
    sections = {}
    h2 = h3 = None
    try:
        with open(path, encoding="utf-8") as fh:
            lines = fh.read().splitlines()
    except OSError as e:
        err("DEMO-QUERIES.md", f"cannot read: {e}")
        return sections
    for line in lines:
        if line.startswith("## "):
            h2, h3 = line[3:].strip(), None
        elif line.startswith("### "):
            h3 = line[4:].strip()
        else:
            m = re.match(r"^- `([^`]+)`\s*$", line)
            if m and h2:
                sections.setdefault((h2, h3), []).append(m.group(1))
    return sections


def check_queries(packs):
    q = parse_queries()
    latest = {}
    for pack in packs.values():
        latest.setdefault(pack.get("specialtyCode"), pack)  # cards are identical across versions
    all_cards = [c for p in packs.values() for c in p.get("cards", [])]
    all_text = [card_search_text(c) for c in all_cards]
    nothing_seen = set()
    for code in SPECIALTIES:
        must = q.get((code, "Must return"), [])
        never = q.get((code, "Must return nothing"), [])
        if len(must) != 5 or len(never) != 5:
            err("DEMO-QUERIES.md", f"{code} needs 5 'Must return' and 5 'Must return nothing' phrases")
        pack_text = [card_search_text(c) for c in latest.get(code, {}).get("cards", [])]
        for ph in must:
            if not 1 <= len(ph.split()) <= 3:
                err("DEMO-QUERIES.md", f"{code} phrase {ph!r} must be 1-3 words")
            if not any(ph.lower() in t for t in pack_text):
                err("DEMO-QUERIES.md", f"{code} 'Must return' phrase {ph!r} matches no card in its pack")
        for ph in never:
            if ph.lower() in nothing_seen:
                err("DEMO-QUERIES.md", f"'Must return nothing' phrase {ph!r} repeated")
            nothing_seen.add(ph.lower())
            if any(ph.lower() in t for t in all_text):
                err("DEMO-QUERIES.md", f"{code} 'Must return nothing' phrase {ph!r} matches a card")
    if len(nothing_seen) != 25:
        err("DEMO-QUERIES.md", f"expected 25 distinct 'Must return nothing' phrases, found {len(nothing_seen)}")
    for section, lang in (("Hindi", "hi"), ("Arabic", "ar")):
        phrases = q.get((section, None), [])
        if len(phrases) != 3:
            err("DEMO-QUERIES.md", f"{section} needs 3 phrases, found {len(phrases)}")
        titles = [t.get("title", "") for c in all_cards for t in c.get("translations", [])
                  if t.get("languageCode") == lang]
        for ph in phrases:
            if not any(ph in t for t in titles):
                err("DEMO-QUERIES.md", f"{section} phrase {ph!r} not found in any {lang} title")


def main():
    packs = load_packs()
    for name, pack in sorted(packs.items()):
        check_pack(name, pack)
    check_cardiology_diff(packs)
    check_review_log(packs)
    check_queries(packs)
    if errors:
        for e in errors:
            print("FAIL", e)
        print(f"{len(errors)} problem(s) found")
        return 1
    summary = ", ".join(f"{n}: {len(p['cards'])} cards/{len(p['pathways'])} pathways"
                        for n, p in sorted(packs.items()))
    print(summary)
    print("OK")
    return 0


if __name__ == "__main__":
    sys.exit(main())
