"""Data dictionary scan: catalogue, row counts, bounded column profiles, privacy guard, join hints.

Privacy guard (applied before any value is read):
  * tables with two or more direct patient identifiers (name, birth date, address, phone, e-mail,
    national number, MRN) are excluded: their values are never selected;
  * patient-key columns in other tables (MRN, PAT_ID, PATNR ...) are dropped: never selected;
  * tax and bank columns are masked: profiled for type only, examples and extracted values masked.
"""

import re
import time
from datetime import datetime

from .canonical import FLAG_FALSE, FLAG_TRUE

DIRECT_IDENTIFIERS = [
    ("person name", re.compile(r"(^|_)(first|last|given|family|sur|middle)_?name|(^|_)(pat|pt|patient|person)_?name|name_full|^(nname|vname)$")),
    ("birth date", re.compile(r"birth|(^|_)dob($|_)|^gbdat$")),
    ("address", re.compile(r"address|(^|_)addr|street|^stras$|post_?code|zip_?code|add_line")),
    ("phone", re.compile(r"phone|^telf|mobile|(^|_)tel($|_)")),
    ("e-mail", re.compile(r"e_?mail")),
    ("national number", re.compile(r"(^|_)ssn($|_)|social_sec|national_id|nhs_?(no|num)")),
    ("MRN", re.compile(r"(^|_)mrn($|_)")),
]
PATIENT_KEY = re.compile(r"^(patnr|pat_id|patient_id|patient_nbr|patient_no|person_id|mrn|pat_mrn_id|pat_no)$")
MASKED = re.compile(r"tax|^stcd|vat_?(no|id|num)|(^|_)tin($|_)|num_1099|bank|iban|swift|acct_nbr|account_num")

ISO_DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
ISO_DT = re.compile(r"^\d{4}-\d{2}-\d{2}[ T](\d{2}):(\d{2})(:(\d{2}))?(\.\d+)?$")
COMPACT_DATE = re.compile(r"^(19|20)\d{2}(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])$")
COMPACT_DT = re.compile(r"^(19|20)\d{2}(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])([01]\d|2[0-3])[0-5]\d[0-5]\d$")
NUMERIC = re.compile(r"^-?\d+(\.\d+)?$")

MAX_VALUES = 3000


def norm(v):
    """Normalise a value for comparisons: strings stripped, integral floats as ints."""
    if v is None:
        return None
    if isinstance(v, float) and v.is_integer():
        return str(int(v))
    s = str(v).strip()
    return s if s != "" else None


def mask(v):
    s = "" if v is None else str(v)
    return "•••" + s[-2:] if len(s) > 2 else "•••"


def privacy_class(col):
    c = col.lower()
    hits = [label for label, rx in DIRECT_IDENTIFIERS if rx.search(c)]
    return hits


def profile_column(values, masked=False):
    n = len(values)
    nonnull = [v for v in values if norm(v) is not None]
    strs = [norm(v) for v in nonnull]
    m = len(strs)
    distinct = []
    seen = set()
    for s in strs:
        if s not in seen:
            seen.add(s)
            if len(distinct) < MAX_VALUES:
                distinct.append(s)
    d = len(seen)
    num = sum(1 for v in nonnull if isinstance(v, (int, float)) or NUMERIC.match(str(v).strip()))
    integer = sum(1 for v in nonnull if isinstance(v, int) or (isinstance(v, float) and v.is_integer())
                  or (isinstance(v, str) and re.match(r"^-?\d+$", v.strip())))
    date_n = dt_n = midnight = 0
    for s in strs:
        if ISO_DATE.match(s) or COMPACT_DATE.match(s):
            date_n += 1
            continue
        mo = ISO_DT.match(s)
        if mo:
            dt_n += 1
            if mo.group(1) == "00" and mo.group(2) == "00" and (mo.group(4) in (None, "00")):
                midnight += 1
            continue
        if COMPACT_DT.match(s):
            dt_n += 1
            if s.endswith("000000"):
                midnight += 1
    textlike = sum(1 for s in strs if re.search(r"[A-Za-z]", s) and len(s) >= 2)
    all_vals = {("" if norm(v) is None else norm(v)).upper() for v in values}
    flag_ok = 1 <= len(all_vals - {""}) <= 2 and all_vals <= (FLAG_TRUE | FLAG_FALSE) and len(all_vals) <= 2
    nums = [float(v) for v in nonnull if isinstance(v, (int, float))] or \
           [float(s) for s in strs if NUMERIC.match(s)][:MAX_VALUES]
    p = {
        "rows_sampled": n,
        "null_pct": round(100.0 * (n - m) / n, 1) if n else 100.0,
        "distinct": d,
        "unique_ratio": round(d / m, 4) if m else 0.0,
        "numeric_share": round(num / m, 3) if m else 0.0,
        "integer_share": round(integer / m, 3) if m else 0.0,
        "date_share": round((date_n + midnight) / m, 3) if m else 0.0,
        "datetime_share": round(dt_n / m, 3) if m else 0.0,
        "time_share": round((dt_n - midnight) / m, 3) if m else 0.0,
        "text_share": round(textlike / m, 3) if m else 0.0,
        "flag_like": bool(flag_ok),
        "avg_len": round(sum(len(s) for s in strs) / m, 1) if m else 0.0,
        "min": min(nums) if nums else None,
        "max": max(nums) if nums else None,
        "values": distinct,
    }
    p["kind"] = guess_kind(p)
    ex = distinct[:3]
    p["examples"] = [mask(x) for x in ex] if masked else ex
    if masked:
        p["min"] = p["max"] = None
    return p


def guess_kind(p):
    if p["flag_like"]:
        return "flag"
    if p["time_share"] > 0.5:
        return "datetime"
    if p["date_share"] > 0.8:
        return "date"
    if p["numeric_share"] > 0.95:
        if p["integer_share"] > 0.95:
            return "id" if p["unique_ratio"] > 0.95 and p["distinct"] > 20 else ("code" if p["distinct"] <= 12 else "integer")
        return "decimal"
    if p["distinct"] <= 30 and p["unique_ratio"] < 0.5:
        return "code"
    if p["unique_ratio"] > 0.95 and p["avg_len"] <= 20 and " " not in "".join(p["values"][:20]):
        return "id"
    return "text"


def scan(connector, sample_rows=4000, log=None):
    t0 = time.time()
    tables, excluded, dropped, masked_cols = [], [], [], []
    profiles = {}
    total_rows = total_cols = 0
    for t in connector.tables():
        cols = connector.columns(t)
        rows = connector.row_count(t)
        total_rows += rows
        total_cols += len(cols)
        ident = {}
        for c in cols:
            hits = privacy_class(c["name"])
            if hits:
                ident[c["name"]] = hits
        entry = {"name": t, "rows": rows, "columns": [], "status": "included", "reason": ""}
        if len(ident) >= 2:
            entry["status"] = "excluded"
            entry["reason"] = f"{len(ident)} direct patient identifiers ({', '.join(sorted({h for v in ident.values() for h in v}))}); values never read"
            entry["columns"] = [{"name": c["name"], "type": c["type"], "privacy": "excluded"} for c in cols]
            excluded.append(t)
            tables.append(entry)
            continue
        read_cols, col_entries = [], []
        for c in cols:
            ce = {"name": c["name"], "type": c["type"], "privacy": None}
            low = c["name"].lower()
            if PATIENT_KEY.match(low) or ident.get(c["name"]):
                ce["privacy"] = "dropped"
                ce["reason"] = "patient key: never selected"
                dropped.append(f"{t}.{c['name']}")
            elif MASKED.search(low):
                ce["privacy"] = "masked"
                masked_cols.append(f"{t}.{c['name']}")
                read_cols.append(c["name"])
            else:
                read_cols.append(c["name"])
            col_entries.append(ce)
        sample = connector.sample(t, read_cols, sample_rows) if read_cols and rows else []
        profiles[t] = {}
        for i, cname in enumerate(read_cols):
            ce = next(x for x in col_entries if x["name"] == cname)
            p = profile_column([r[i] for r in sample], masked=ce["privacy"] == "masked")
            profiles[t][cname] = p
            ce.update({k: v for k, v in p.items() if k != "values"})
        entry["columns"] = col_entries
        entry["sampled"] = len(sample)
        tables.append(entry)
    hints = join_hints(profiles)
    result = {
        "summary": {"tables": len(tables), "included": len(tables) - len(excluded), "rows": total_rows, "columns": total_cols,
                    "excluded_tables": len(excluded), "dropped_columns": len(dropped), "masked_columns": len(masked_cols),
                    "join_hints": len(hints), "sample_rows": sample_rows, "seconds": round(time.time() - t0, 2),
                    "scanned_at": datetime.now().isoformat(timespec="seconds")},
        "tables": tables,
        "join_hints": hints,
        "excluded": excluded,
        "dropped": dropped,
        "masked": masked_cols,
    }
    return result, profiles


def join_hints(profiles, limit=60):
    keys = []
    for t, cols in profiles.items():
        for c, p in cols.items():
            if p["unique_ratio"] >= 0.98 and p["distinct"] >= 20 and p["kind"] in ("id", "text", "integer") and p["date_share"] < 0.5:
                vals = set(p["values"])
                numeric_small = p["numeric_share"] > 0.9 and (p["min"] or 0) < 1000
                if not numeric_small:
                    keys.append((t, c, vals))
    hints = []
    for t, cols in profiles.items():
        for c, p in cols.items():
            if p["distinct"] < 5 or p["kind"] in ("decimal", "flag", "date", "datetime"):
                continue
            vals = set(p["values"])
            for kt, kc, kv in keys:
                if kt == t and kc == c:
                    continue
                ov = len(vals & kv) / len(vals)
                if ov >= 0.5:
                    hints.append({"from": f"{t}.{c}", "to": f"{kt}.{kc}", "overlap": round(ov, 2)})
    hints.sort(key=lambda h: -h["overlap"])
    return hints[:limit]


def public_view(result):
    """Scan result without internal value lists (already stripped) for the API."""
    return result
