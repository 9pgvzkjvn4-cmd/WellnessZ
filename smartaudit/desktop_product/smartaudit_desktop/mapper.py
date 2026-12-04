"""Canonical mapping: propose, review and lock a mapping from source schema to canonical model v3.

1. Score each source table for each canonical table: 0.35 x table-name evidence + 0.65 x the average
   confidence of its required fields. Tables are taken in dependency order so that keys are known
   before foreign keys are tested.
2. Score each column for each field: 0.5 x name evidence + 0.5 x value evidence. A template match
   sets name evidence to 1.0 (confidence = 0.6 + 0.4 x value evidence). Without a template, tokens
   are expanded through an abbreviation lexicon and compared with field synonyms.
3. Value evidence comes from the profile: date / datetime share, numeric and integer share,
   flag-like values, distinct count, text length. For foreign keys it is the share of sampled values
   found in the parent key already mapped (the join test).
4. Assign greedily, strongest evidence first, one column per field. auto >= 0.80, review 0.55 to
   0.80, unmapped below. With a template, any column the template did not predict is forced to
   review as a likely site customisation.
5. Code lists: template code maps first, otherwise value synonyms. complete_codes() reads the full
   distinct list of each coded column. The mapping cannot be locked while any code is unresolved.
"""

import copy
import re

from . import canonical
from .canonical import TABLES, VOCAB, ORDER
from .scanner import norm

AUTO, REVIEW = 0.80, 0.55

LEXICON = {
    "itm": "item", "mst": "master", "mstr": "master", "mast": "master", "cd": "code", "desc": "description", "dsc": "description",
    "descr": "description", "cat": "category", "uom": "unit of measure", "std": "standard", "cst": "cost", "chg": "charge",
    "chrg": "charge", "flg": "flag", "fl": "flag", "yn": "flag", "ctrl": "controlled", "narc": "narcotic", "no": "number",
    "nbr": "number", "num": "number", "nr": "number", "loc": "location", "nm": "name", "typ": "type", "vnd": "vendor",
    "vend": "vendor", "ven": "vendor", "sup": "supplier", "acct": "account", "prc": "price", "eff": "effective", "dt": "date",
    "dte": "date", "stk": "stock", "exp": "expiry", "qoh": "quantity on hand", "qty": "quantity", "mov": "movement",
    "mvt": "movement", "frm": "from", "fr": "from", "vld": "valid", "ctr": "contract", "cntr": "contract", "inv": "invoice",
    "ln": "line", "adm": "admit", "admsn": "admission", "dsch": "discharge", "disch": "discharge", "cls": "class",
    "pt": "patient", "pat": "patient", "use": "usage", "usg": "usage", "cab": "cabinet", "txn": "transaction",
    "trx": "transaction", "trans": "transaction", "tx": "transaction", "ts": "timestamp", "tstmp": "timestamp",
    "dttm": "date time", "tm": "time", "wit": "witness", "dtl": "detail", "pd": "paid", "enc": "encounter",
    "encntr": "encounter", "csn": "encounter", "fin": "financial", "amt": "amount", "svc": "service", "proc": "procedure",
    "dep": "department", "dept": "department", "sply": "supply", "splys": "supplies", "lvl": "level", "grp": "group",
    "po": "purchase order", "upd": "update", "usr": "user", "emp": "employee", "prsnl": "personnel", "seq": "sequence",
    "ent": "entered", "chrg": "charge", "eap": "procedure master", "hsp": "hospital", "pct": "percent",
    # SAP technical names
    "matnr": "material", "maktx": "material description", "mtart": "material type", "meins": "base unit",
    "stprs": "standard price", "ean11": "ean", "lifnr": "vendor", "name1": "name", "stcd1": "tax number", "lgort": "storage location",
    "lgobe": "location name", "versart": "insurance type", "falnr": "case number", "charg": "batch", "licha": "vendor batch",
    "vfdat": "expiry date", "clabs": "unrestricted stock", "bwart": "movement type", "menge": "quantity",
    "budat": "posting date", "kbetr": "condition amount", "datab": "valid from", "datbi": "valid to", "bldat": "document date",
    "netpr": "net price", "xblnr": "invoice number", "buzei": "line number", "talst": "charge code", "preis": "price",
    "begdt": "begin date", "enddt": "end date", "ktxt": "short text", "ernam": "user id", "erdat": "date", "lnrls": "line id",
    "imeng": "quantity", "ibgdt": "service date", "orgpf": "department", "zeuge": "witness", "txtyp": "transaction type",
    "userid": "user id", "txnid": "transaction id", "vname": "name", "mblnr": "document number",
}
ID_TOKENS = {"id", "number", "code", "key"}
STOP = {"zz", "z", "the", "of", "1", "2", "3", "c"}


def tokens(name):
    s = re.sub(r"([a-z])([A-Z])", r"\1_\2", name)
    s = s.lower()
    if s.startswith("zz") and len(s) > 4:
        s = s[2:]
    parts = [p for p in re.split(r"[^a-z0-9]+|(?<=[a-z])(?=\d)|(?<=\d)(?=[a-z])", s) if p]
    out = []
    for p in parts:
        if p in STOP:
            continue
        exp = LEXICON.get(p, p)
        out.extend(exp.split())
    return out


def _tok_sim(a, b):
    if a == b:
        return 1.0
    if a in ID_TOKENS and b in ID_TOKENS:
        return 0.7
    if len(a) >= 4 and len(b) >= 4 and (a.startswith(b) or b.startswith(a)):
        return 0.7
    return 0.0


def phrase_sim(ctoks, stoks):
    """Soft Dice coefficient between two token lists."""
    if not ctoks or not stoks:
        return 0.0
    used = set()
    total = 0.0
    for s in stoks:
        best, bi = 0.0, None
        for i, c in enumerate(ctoks):
            if i in used:
                continue
            v = _tok_sim(s, c)
            if v > best:
                best, bi = v, i
        if bi is not None:
            used.add(bi)
            total += best
    return min(1.0, 2 * total / (len(ctoks) + len(stoks)))


def name_evidence(col, f):
    ct = tokens(col)
    best = 0.0
    for syn in f["synonyms"] + [f["name"].replace("_", " ")]:
        best = max(best, phrase_sim(ct, syn.split()))
    return round(best, 3)


def table_name_evidence(src, ctable):
    ct = tokens(src)
    best = 0.0
    for syn in TABLES[ctable]["synonyms"] + [ctable.replace("_", " ")]:
        best = max(best, phrase_sim(ct, syn.split()))
    return round(best, 3)


def value_evidence(p, f, table, parent_keys):
    """0..1 how well a column profile fits the field type; returns (score, short reason)."""
    if p is None or p["rows_sampled"] == 0:
        return 0.0, "no sample"
    t = f["type"]
    nonnull = 1 - p["null_pct"] / 100.0
    if t == "key":
        u = p["unique_ratio"]
        ev = (u if u >= 0.95 else u * 0.4) * nonnull
        if p["kind"] in ("date", "datetime", "flag", "decimal"):
            ev *= 0.2
        return round(ev, 3), f"{u:.0%} unique"
    if t == "fk":
        ref = f["ref"]
        parent = parent_keys.get(ref)
        if parent is None:
            ev = 0.3 if p["kind"] in ("id", "integer", "text", "code") else 0.0
            return ev, f"parent {ref} not mapped"
        vals = p["values"]
        if not vals:
            return 0.0, "no values"
        hit = sum(1 for v in vals if v in parent)
        ov = hit / len(vals)
        return round(ov, 3), f"{ov:.0%} found in {ref}"
    if t == "text":
        if p["text_share"] > 0.5:
            return round(p["text_share"] * (0.7 + 0.3 * min(1.0, p["avg_len"] / 8)), 3), f"text {p['text_share']:.0%}"
        if p["kind"] in ("id", "integer"):
            return round(0.6 * p["integer_share"], 3), "numeric identifiers"
        return 0.0, "not text"
    if t == "code":
        d = p["distinct"]
        if p["flag_like"]:
            return 0.2, "flag-like"
        base = 0.7 if 2 <= d <= 40 else (0.3 if d <= 100 else 0.0)
        key = f"{table}.{f['name']}"
        res = sum(1 for v in p["values"] if canonical.code_synonym(key, v)) / max(1, len(p["values"]))
        return round(min(1.0, base + 0.3 * res), 3), f"{d} distinct values"
    if t == "flag":
        return (1.0, "flag values") if p["flag_like"] else (0.0, "not flag-like")
    if t == "date":
        ev = p["date_share"]
        return round(ev * nonnull if ev > 0.5 else ev * 0.5, 3), f"dates {ev:.0%}"
    if t == "datetime":
        ev = p["datetime_share"] if p["time_share"] > 0.3 else p["datetime_share"] * 0.4
        return round(ev, 3), f"timestamps {p['datetime_share']:.0%}"
    if t in ("num", "int"):
        ev = p["numeric_share"] * (1 - max(p["date_share"], p["datetime_share"]))
        if p["flag_like"]:
            ev *= 0.4
        if t == "int":
            ev *= p["integer_share"]
        return round(ev, 3), f"numeric {p['numeric_share']:.0%}"
    return 0.0, ""


def status_of(conf, forced_review=False):
    if conf < REVIEW:
        return "unmapped"
    if forced_review or conf < AUTO:
        return "review"
    return "auto"


def _ci_lookup(names, wanted):
    if wanted is None:
        return None
    for n in names:
        if n.lower() == wanted.lower():
            return n
    return None


class Mapping:
    """Holds the proposed / edited mapping for one session."""

    def __init__(self, scan_result, profiles, vendor_id=None, template=None):
        self.scan = scan_result
        self.profiles = profiles
        self.vendor_id = vendor_id
        self.template = template
        self.version = 0
        self.locked = False
        self.tables = {}          # canonical -> dict(source, score, name_ev, status, reason, fields{})
        self.parent_keys = {}     # "table.field" -> set of normalised key values
        self.codes = {}           # key -> {"column": "src.col", "values": {raw: {"canonical", "status", "source"}}}
        self.history = []

    # -- helpers -----------------------------------------------------------------------------
    def sources(self):
        return [t["name"] for t in self.scan["tables"] if t["status"] == "included"]

    def columns_of(self, src):
        return [c for c, _ in self.profiles.get(src, {}).items()]

    def _tpl_table(self, ctable):
        if not self.template:
            return None, {}
        spec = self.template["tables"].get(ctable)
        if not spec:
            return None, {}
        return spec["table"], spec["fields"]

    # -- scoring -----------------------------------------------------------------------------
    def assign_fields(self, ctable, src, use_template):
        tpl_src, tpl_fields = self._tpl_table(ctable)
        tpl_on = use_template and tpl_src is not None and tpl_src.lower() == src.lower()
        cols = self.columns_of(src)
        prof = self.profiles.get(src, {})
        fields = {}
        used = set()
        fdefs = TABLES[ctable]["fields"]
        if tpl_on:
            for f in fdefs:
                col = _ci_lookup(cols, tpl_fields.get(f["name"]))
                if col and col not in used:
                    ve, vr = value_evidence(prof[col], f, ctable, self.parent_keys)
                    conf = round(0.6 + 0.4 * ve, 3)
                    fields[f["name"]] = {"column": col, "confidence": conf, "name_ev": 1.0, "value_ev": ve,
                                         "status": status_of(conf), "reason": f"template {tpl_src}.{tpl_fields[f['name']]}; {vr}",
                                         "source": "template"}
                    used.add(col)
        cands = []
        for f in fdefs:
            if f["name"] in fields:
                continue
            for col in cols:
                if col in used:
                    continue
                ne = name_evidence(col, f)
                ve, vr = value_evidence(prof[col], f, ctable, self.parent_keys)
                conf = round(0.5 * ne + 0.5 * ve, 3)
                cands.append((conf, ne, f["name"], col, ve, vr))
        cands.sort(key=lambda x: (-x[0], -x[1]))
        for conf, ne, fname, col, ve, vr in cands:
            if fname in fields or col in used or conf < REVIEW:
                continue
            forced = bool(tpl_on)
            reason = f"name '{col}' ~ {fname.replace('_', ' ')} ({ne:.2f}); {vr}"
            if forced:
                reason = f"not predicted by the template (expected {tpl_fields.get(fname, '-')}): likely site customisation; " + reason
            fields[fname] = {"column": col, "confidence": conf, "name_ev": ne, "value_ev": ve,
                             "status": status_of(conf, forced), "reason": reason, "source": "heuristic"}
            used.add(col)
        for f in fdefs:
            if f["name"] not in fields:
                fields[f["name"]] = {"column": None, "confidence": 0.0, "name_ev": 0.0, "value_ev": 0.0, "status": "unmapped",
                                     "reason": "no column with enough evidence", "source": None}
        req = [fields[f["name"]]["confidence"] if fields[f["name"]]["column"] else 0.0 for f in fdefs if f["required"]]
        avg = sum(req) / len(req) if req else 0.0
        ne_t = 1.0 if tpl_on else table_name_evidence(src, ctable)
        score = round(0.35 * ne_t + 0.65 * avg, 3)
        return {"source": src, "score": score, "name_ev": ne_t, "fields": fields, "template": bool(tpl_on)}

    def _load_parent_keys(self, ctable, connector):
        entry = self.tables.get(ctable)
        for f in TABLES[ctable]["fields"]:
            if f["type"] != "key":
                continue
            k = f"{ctable}.{f['name']}"
            col = entry["fields"][f["name"]]["column"] if entry and entry["source"] else None
            if not col:
                self.parent_keys.pop(k, None)
                continue
            vals = None
            if connector is not None:
                try:
                    vals = connector.distinct(entry["source"], col, limit=500000)
                except Exception:
                    vals = None
            if vals is None:
                vals = self.profiles[entry["source"]][col]["values"]
            self.parent_keys[k] = {norm(v) for v in vals if norm(v) is not None}

    def propose(self, connector=None):
        self.tables = {}
        self.parent_keys = {}
        taken = set()
        for ctable in ORDER:
            tpl_src, _ = self._tpl_table(ctable)
            present = _ci_lookup([s for s in self.sources() if s not in taken], tpl_src)
            if present:
                best = self.assign_fields(ctable, present, True)
                best["reason"] = f"template table {tpl_src}"
            else:
                best = None
                for src in self.sources():
                    if src in taken:
                        continue
                    cand = self.assign_fields(ctable, src, False)
                    if best is None or cand["score"] > best["score"]:
                        best = cand
                if best is not None:
                    best["reason"] = f"table name evidence {best['name_ev']:.2f}; required fields {best['score']:.2f}"
                    if tpl_src:
                        best["reason"] = f"template table {tpl_src} not found; " + best["reason"]
            if best is None or best["score"] < 0.45:
                self.tables[ctable] = {"source": None, "score": best["score"] if best else 0.0, "name_ev": 0.0, "template": False,
                                       "fields": {f["name"]: {"column": None, "confidence": 0.0, "name_ev": 0.0, "value_ev": 0.0,
                                                              "status": "unmapped", "reason": "no source table", "source": None}
                                                  for f in TABLES[ctable]["fields"]},
                                       "status": "unmapped", "reason": "no source table with enough evidence"}
            else:
                best["status"] = status_of(best["score"])
                self.tables[ctable] = best
                taken.add(best["source"])
            self._load_parent_keys(ctable, connector)
        self.build_codes()
        self.version = 1
        self.locked = False
        return self

    # -- codes -------------------------------------------------------------------------------
    def build_codes(self, keep_user=True):
        old = self.codes
        self.codes = {}
        tpl_codes = (self.template or {}).get("codes", {})
        for key in canonical.CODED_FIELDS:
            t, fname = key.split(".")
            entry = self.tables.get(t)
            col = entry["fields"][fname]["column"] if entry and entry["source"] else None
            if not col:
                continue
            raws = list(self.profiles[entry["source"]][col]["values"])
            prev = old.get(key, {})
            if prev.get("column") == f"{entry['source']}.{col}":
                raws += [r for r in prev["values"] if r not in raws]
            vals = {}
            for raw in raws:
                vals[raw] = self._resolve(key, raw, tpl_codes, entry.get("template"))
                pv = prev.get("values", {}).get(raw) if prev.get("column") == f"{entry['source']}.{col}" else None
                if keep_user and pv and pv["source"] == "user":
                    vals[raw] = dict(pv)
            self.codes[key] = {"column": f"{entry['source']}.{col}", "values": vals, "complete": prev.get("complete", False)}

    def _resolve(self, key, raw, tpl_codes, template_table):
        m = tpl_codes.get(key, {}) if template_table else {}
        if str(raw) in m:
            return {"canonical": m[str(raw)], "status": "resolved", "source": "template"}
        syn = canonical.code_synonym(key, raw)
        if syn:
            return {"canonical": syn, "status": "resolved", "source": "synonym"}
        return {"canonical": None, "status": "unresolved", "source": None}

    def complete_codes(self, connector):
        """Read the full distinct list of each coded column so rare codes are not missed by sampling."""
        tpl_codes = (self.template or {}).get("codes", {})
        added = 0
        for key, c in self.codes.items():
            src, col = c["column"].split(".", 1)
            t = key.split(".")[0]
            for v in connector.distinct(src, col, limit=500):
                raw = norm(v)
                if raw is None or raw in c["values"]:
                    continue
                c["values"][raw] = self._resolve(key, raw, tpl_codes, self.tables[t].get("template"))
                added += 1
            c["complete"] = True
        return added

    def unresolved(self):
        return [(k, raw) for k, c in self.codes.items() for raw, v in c["values"].items() if v["status"] != "resolved"]

    # -- user edits --------------------------------------------------------------------------
    def _bump(self, what):
        self.version += 1
        self.history.append({"version": self.version, "change": what})

    def set_field(self, ctable, fname, column, connector=None):
        if self.locked:
            raise ValueError("mapping is locked")
        if ctable not in TABLES:
            raise ValueError("unknown canonical table")
        canonical.field(ctable, fname)
        entry = self.tables[ctable]
        if not entry["source"]:
            raise ValueError("choose a source table first")
        if column:
            if column not in self.columns_of(entry["source"]):
                raise ValueError("unknown column")
            for other, fv in entry["fields"].items():
                if other != fname and fv["column"] == column:
                    raise ValueError(f"column already mapped to {other}")
        f = canonical.field(ctable, fname)
        ve = value_evidence(self.profiles[entry["source"]][column], f, ctable, self.parent_keys)[0] if column else 0.0
        entry["fields"][fname] = {"column": column, "confidence": round(ve, 3), "name_ev": 0.0, "value_ev": ve,
                                  "status": "accepted" if column else "unmapped", "reason": "set by user", "source": "user"}
        self._load_parent_keys(ctable, connector)
        if f"{ctable}.{fname}" in canonical.CODED_FIELDS:
            self.build_codes()
            if connector is not None:
                self.complete_codes(connector)
        self._bump(f"{ctable}.{fname} -> {column}")

    def set_table(self, ctable, source, connector=None):
        if self.locked:
            raise ValueError("mapping is locked")
        if ctable not in TABLES:
            raise ValueError("unknown canonical table")
        if source:
            if source not in self.sources():
                raise ValueError("unknown or excluded source table")
            for other, e in self.tables.items():
                if other != ctable and e["source"] == source:
                    raise ValueError(f"source table already mapped to {other}")
            entry = self.assign_fields(ctable, source, True)
            entry["status"] = "accepted"
            entry["reason"] = "table set by user"
        else:
            entry = {"source": None, "score": 0.0, "name_ev": 0.0, "template": False, "status": "unmapped", "reason": "cleared by user",
                     "fields": {f["name"]: {"column": None, "confidence": 0.0, "name_ev": 0.0, "value_ev": 0.0, "status": "unmapped",
                                            "reason": "no source table", "source": None} for f in TABLES[ctable]["fields"]}}
        self.tables[ctable] = entry
        self._load_parent_keys(ctable, connector)
        self.build_codes()
        if connector is not None:
            self.complete_codes(connector)
        self._bump(f"{ctable} table -> {source}")

    def set_code(self, key, raw, canon):
        if self.locked:
            raise ValueError("mapping is locked")
        if key not in self.codes:
            raise ValueError("unknown coded field")
        if raw not in self.codes[key]["values"]:
            raise ValueError("unknown source value")
        if canon not in VOCAB[key]:
            raise ValueError(f"canonical value must be one of {sorted(VOCAB[key])}")
        self.codes[key]["values"][raw] = {"canonical": canon, "status": "resolved", "source": "user"}
        self._bump(f"code {key} {raw} -> {canon}")

    def accept_all(self):
        un = self.unresolved()
        if un:
            raise ValueError(f"{len(un)} code value(s) unresolved, e.g. {un[0][0]} = {un[0][1]!r}")
        for e in self.tables.values():
            for fv in e["fields"].values():
                if fv["status"] in ("auto", "review"):
                    fv["status"] = "accepted" if fv["status"] == "review" else fv["status"]
        self.locked = True
        self._bump("mapping locked")

    # -- views -------------------------------------------------------------------------------
    def stats(self):
        s = {"auto": 0, "review": 0, "unmapped": 0, "accepted": 0, "fields": 0}
        for e in self.tables.values():
            for fv in e["fields"].values():
                s["fields"] += 1
                s[fv["status"]] = s.get(fv["status"], 0) + 1
        s["unresolved_codes"] = len(self.unresolved())
        s["tables_mapped"] = sum(1 for e in self.tables.values() if e["source"])
        return s

    def resolved_codes(self):
        return {k: {raw: v["canonical"] for raw, v in c["values"].items() if v["status"] == "resolved"} for k, c in self.codes.items()}

    def readiness(self, areas):
        out = []
        for a in areas:
            missing = []
            for t, fields in a["needs"].items():
                e = self.tables.get(t)
                if not e or not e["source"]:
                    missing.append(f"table {t}")
                    continue
                for f in fields:
                    if not e["fields"][f]["column"]:
                        missing.append(f"{t}.{f}")
            out.append({"area": a["id"], "name": a["name"], "ready": not missing, "missing": missing})
        return out

    def view(self, areas=None):
        tables = []
        for ctable in ORDER:
            e = self.tables[ctable]
            spec = TABLES[ctable]
            tables.append({
                "canonical": ctable, "label": spec["label"], "source": e["source"], "score": e["score"], "status": e["status"],
                "reason": e.get("reason", ""), "template": e.get("template", False),
                "columns": self.columns_of(e["source"]) if e["source"] else [],
                "fields": [dict(name=f["name"], type=f["type"], required=f["required"], ref=f["ref"], **e["fields"][f["name"]])
                           for f in spec["fields"]],
            })
        codes = [{"key": k, "column": c["column"], "complete": c.get("complete", False), "vocabulary": sorted(VOCAB[k]),
                  "values": [dict(raw=raw, **v) for raw, v in sorted(c["values"].items())]} for k, c in self.codes.items()]
        return {"version": self.version, "locked": self.locked, "vendor": self.vendor_id, "template": bool(self.template),
                "tables": tables, "codes": codes, "stats": self.stats(), "sources": self.sources(),
                "readiness": self.readiness(areas) if areas else [], "history": self.history[-20:]}

    def snapshot(self):
        """Plain mapping for extraction and the evidence pack."""
        return {
            "version": self.version,
            "tables": {t: {"source": e["source"], "fields": {f: v["column"] for f, v in e["fields"].items() if v["column"]}}
                       for t, e in self.tables.items() if e["source"]},
            "codes": copy.deepcopy(self.resolved_codes()),
        }


def propose(scan_result, profiles, vendor_id, template, connector=None):
    m = Mapping(scan_result, profiles, vendor_id, template)
    m.propose(connector)
    if connector is not None:
        m.complete_codes(connector)
    return m
