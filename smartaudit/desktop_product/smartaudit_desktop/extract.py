"""Extraction into the in-memory canonical store, normalisation, pseudonymisation and data quality.

Only mapped columns are selected. Dates, flags, codes and numbers are normalised to canonical
form. Encounter and staff identifiers are replaced by keyed HMAC tokens with a per-session key; the
reverse map lives only in the session Vault and is used only for the restricted worklist export.
Tax and bank columns flagged by the scanner are masked. The store is an in-memory SQLite database
that disappears when the session ends.
"""

import hashlib
import hmac
import re
import secrets
import sqlite3
import time
from datetime import date, datetime

from .canonical import TABLES, ORDER, FLAG_TRUE, FLAG_FALSE
from .scanner import norm, mask

TOKEN_PREFIX = {"encounter_id": "E-", "staff_id": "S-", "witness_id": "S-"}


class Vault:
    """Per-session pseudonymisation key and reverse map (process memory only)."""

    def __init__(self):
        self._key = secrets.token_bytes(32)
        self._rev = {}

    def token(self, kind, value):
        if value is None:
            return None
        prefix = TOKEN_PREFIX.get(kind, "T-")
        n = 10 if prefix == "E-" else 8
        domain = "enc" if prefix == "E-" else "staff"
        tok = prefix + hmac.new(self._key, f"{domain}|{value}".encode(), hashlib.sha256).hexdigest()[:n].upper()
        self._rev[tok] = value
        return tok

    def reveal(self, tok):
        return self._rev.get(tok)

    def __len__(self):
        return len(self._rev)

    def clear(self):
        self._rev.clear()
        self._key = b"\0" * 32


_ISO_D = re.compile(r"^(\d{4})-(\d{2})-(\d{2})")
_COMPACT = re.compile(r"^(\d{4})(\d{2})(\d{2})(\d{2})?(\d{2})?(\d{2})?$")
_ISO_DT = re.compile(r"^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?")


def parse_date(v):
    if v is None:
        return None
    if isinstance(v, (date, datetime)):
        return v.strftime("%Y-%m-%d")
    s = str(v).strip()
    if isinstance(v, float) and v.is_integer():
        s = str(int(v))
    if not s:
        return None
    m = _ISO_D.match(s) or _COMPACT.match(s)
    if not m:
        raise ValueError
    y, mo, d = int(m.group(1)), int(m.group(2)), int(m.group(3))
    return date(y, mo, d).isoformat()


def parse_dt(v):
    if v is None:
        return None
    if isinstance(v, datetime):
        return v.strftime("%Y-%m-%d %H:%M:%S")
    s = str(v).strip()
    if isinstance(v, float) and v.is_integer():
        s = str(int(v))
    if not s:
        return None
    m = _ISO_DT.match(s)
    if m:
        return datetime(*(int(x or 0) for x in m.groups())).strftime("%Y-%m-%d %H:%M:%S")
    m = _COMPACT.match(s)
    if m:
        parts = [int(x) if x else 0 for x in m.groups()]
        return datetime(*parts).strftime("%Y-%m-%d %H:%M:%S")
    m = _ISO_D.match(s)
    if m:
        return f"{m.group(0)} 00:00:00"
    raise ValueError


def parse_num(v):
    if v is None:
        return None
    if isinstance(v, (int, float)):
        return float(v)
    s = str(v).strip().replace(",", "")
    if not s:
        return None
    return float(s)


def parse_flag(v):
    if v is None:
        return None
    s = str(v).strip().upper()
    if isinstance(v, float) and v.is_integer():
        s = str(int(v))
    if s in FLAG_TRUE:
        return 1
    if s in FLAG_FALSE:
        return 0
    raise ValueError


SQLTYPE = {"num": "REAL", "int": "INTEGER", "flag": "INTEGER"}

INDEXES = [
    ("case_usage", "encounter_id"), ("case_usage", "item_id"), ("charge_line", "encounter_id"), ("charge_line", "charge_code"),
    ("movement", "item_id, location_id, movement_type, movement_date"), ("stock_lot", "item_id, location_id"),
    ("invoice_line", "supplier_id, item_id"), ("contract_price", "supplier_id, item_id"), ("cd_transaction", "staff_id, item_id"),
    ("item", "item_id"), ("encounter", "encounter_id"), ("charge_master", "charge_code"),
]


def create_store():
    con = sqlite3.connect(":memory:", check_same_thread=False)
    for t in ORDER:
        cols = ", ".join(f'{f["name"]} {SQLTYPE.get(f["type"], "TEXT")}' for f in TABLES[t]["fields"])
        con.execute(f"CREATE TABLE {t} ({cols})")
    return con


def extract(connector, snapshot, scan_result, vault, log=None):
    """Extract mapped columns into a fresh canonical store. Returns (store, dq, run_log)."""
    store = create_store()
    masked = set(scan_result.get("masked", []))
    codes = snapshot["codes"]
    dq_tables, issues, steps = [], [], []
    for t in ORDER:
        m = snapshot["tables"].get(t)
        fdefs = TABLES[t]["fields"]
        if not m:
            dq_tables.append({"table": t, "source": None, "rows": 0, "fields_mapped": 0, "fields": len(fdefs)})
            continue
        t0 = time.time()
        src = m["source"]
        mapped = [(f, m["fields"][f["name"]]) for f in fdefs if f["name"] in m["fields"]]
        cols = [c for _, c in mapped]
        bad = {f["name"]: 0 for f, _ in mapped}
        bad_examples = {}
        nulls = {f["name"]: 0 for f in fdefs}
        out = []
        for row in connector.select(src, cols):
            rec = {}
            for (f, col), v in zip(mapped, row):
                name, ft = f["name"], f["type"]
                try:
                    if ft in ("key", "fk", "text"):
                        val = norm(v)
                        if f["pseudonymise"] and val is not None:
                            val = vault.token(name, val)
                        elif f"{src}.{col}" in masked and val is not None:
                            val = mask(val)
                    elif ft == "code":
                        raw = norm(v)
                        val = codes.get(f"{t}.{name}", {}).get(raw) if raw is not None else None
                        if raw is not None and val is None:
                            raise ValueError
                    elif ft == "date":
                        val = parse_date(v)
                    elif ft == "datetime":
                        val = parse_dt(v)
                    elif ft == "flag":
                        val = parse_flag(v)
                    elif ft in ("num", "int"):
                        val = parse_num(v)
                        if val is not None and t == "movement" and name == "qty":
                            val = abs(val)
                        if ft == "int" and val is not None:
                            val = int(val)
                    else:
                        val = v
                except (ValueError, TypeError, OverflowError):
                    bad[name] += 1
                    bad_examples.setdefault(name, "masked" if f"{src}.{col}" in masked else str(v)[:30])
                    val = None
                rec[name] = val
            for f in fdefs:
                if rec.get(f["name"]) is None:
                    nulls[f["name"]] += 1
            out.append(tuple(rec.get(f["name"]) for f in fdefs))
        store.executemany(f"INSERT INTO {t} VALUES ({','.join('?' * len(fdefs))})", out)
        n = len(out)
        dq_tables.append({"table": t, "source": src, "rows": n, "fields_mapped": len(mapped), "fields": len(fdefs),
                          "seconds": round(time.time() - t0, 3)})
        steps.append({"step": f"extract {t}", "detail": f"{n:,} rows from {src}", "seconds": round(time.time() - t0, 3)})
        for f in fdefs:
            nm = f["name"]
            if nm in bad and bad[nm]:
                issues.append({"table": t, "field": nm, "check": "unparseable", "count": bad[nm],
                               "severity": "high" if f["required"] else "medium",
                               "detail": f"{bad[nm]:,} value(s) could not be normalised (e.g. {bad_examples.get(nm)!r})"})
            if f["required"] and nm in m["fields"] and n and nulls[nm] - bad.get(nm, 0) > 0:
                k = nulls[nm] - bad.get(nm, 0)
                issues.append({"table": t, "field": nm, "check": "missing required value", "count": k,
                               "severity": "high" if k / n > 0.05 else "medium", "detail": f"{k:,} of {n:,} rows empty"})
    for idx_t, idx_c in INDEXES:
        store.execute(f"CREATE INDEX IF NOT EXISTS ix_{idx_t}_{abs(hash(idx_c)) % 10000} ON {idx_t} ({idx_c})")
    issues += quality_checks(store, snapshot)
    store.commit()
    sev = {"high": 0, "medium": 0, "low": 0}
    for i in issues:
        sev[i["severity"]] += 1
    dq = {"tables": dq_tables, "issues": issues, "severity": sev,
          "rows_total": sum(x["rows"] for x in dq_tables), "tokens": len(vault)}
    return store, dq, steps


def quality_checks(store, snapshot):
    issues = []
    mapped = snapshot["tables"]

    def has(t, f):
        return t in mapped and f in mapped[t]["fields"]

    for t in ORDER:
        if t not in mapped:
            continue
        for f in TABLES[t]["fields"]:
            if f["type"] == "key" and has(t, f["name"]):
                dup = store.execute(f"SELECT COUNT(*) FROM (SELECT {f['name']} FROM {t} WHERE {f['name']} IS NOT NULL "
                                    f"GROUP BY {f['name']} HAVING COUNT(*) > 1)").fetchone()[0]
                if dup:
                    issues.append({"table": t, "field": f["name"], "check": "duplicate key", "count": dup, "severity": "high",
                                   "detail": f"{dup:,} key value(s) appear more than once"})
            if f["type"] == "fk" and has(t, f["name"]):
                pt, pf = f["ref"].split(".")
                if not has(pt, pf):
                    continue
                orphan = store.execute(f"SELECT COUNT(*) FROM {t} c WHERE c.{f['name']} IS NOT NULL AND NOT EXISTS "
                                       f"(SELECT 1 FROM {pt} p WHERE p.{pf} = c.{f['name']})").fetchone()[0]
                if orphan:
                    total = store.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0]
                    issues.append({"table": t, "field": f["name"], "check": "orphan reference", "count": orphan,
                                   "severity": "high" if orphan / max(total, 1) > 0.05 else "low",
                                   "detail": f"{orphan:,} row(s) reference a {f['ref']} that does not exist"})
    for t in ("case_usage", "charge_line", "invoice_line", "cd_transaction"):
        if has(t, "qty"):
            n = store.execute(f"SELECT COUNT(*) FROM {t} WHERE qty <= 0").fetchone()[0]
            if n:
                issues.append({"table": t, "field": "qty", "check": "non-positive quantity", "count": n, "severity": "low",
                               "detail": f"{n:,} row(s) with quantity <= 0"})
    if has("encounter", "admit_date") and has("encounter", "discharge_date"):
        n = store.execute("SELECT COUNT(*) FROM encounter WHERE discharge_date < admit_date").fetchone()[0]
        if n:
            issues.append({"table": "encounter", "field": "discharge_date", "check": "discharge before admission", "count": n,
                           "severity": "medium", "detail": f"{n:,} encounter(s)"})
    if has("item", "chargeable") and has("item", "charge_code"):
        n = store.execute("SELECT COUNT(*) FROM item WHERE chargeable = 1 AND charge_code IS NULL").fetchone()[0]
        if n:
            issues.append({"table": "item", "field": "charge_code", "check": "chargeable item without charge code", "count": n,
                           "severity": "medium", "detail": f"{n:,} chargeable item(s) cannot be checked for capture"})
    return issues
