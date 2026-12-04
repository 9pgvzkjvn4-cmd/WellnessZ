"""Reports and exports: executive summary, findings CSV, restricted adjustment worklist, HTML report
and the JSON evidence pack with SHA-256 digests."""

import csv
import hashlib
import html
import io
import json
import re
from datetime import datetime, timezone

from . import __version__
from .engine import AREAS, FAMILIES

VALUE_TYPES = [("REVENUE", "Missed or under-billed revenue (gross)"), ("CASH", "Supplier cash recoverable"),
               ("STOCK", "Stock value at risk (cost)"), ("RISK", "Compliance risk")]
TOKEN = re.compile(r"\bE-[0-9A-F]{10}\b")


def summary(res, dq, mapping=None):
    fs = res["findings"]
    by_vt = []
    for vt, label in VALUE_TYPES:
        sub = [f for f in fs if f["value_type"] == vt]
        by_vt.append({"value_type": vt, "label": label, "findings": len(sub), "value": round(sum(f["value"] for f in sub), 2),
                      "recoverable": round(sum(f["recoverable"] for f in sub), 2)})
    fam = []
    for fname in FAMILIES:
        sub = [f for f in fs if f["family"] == fname]
        fam.append({"family": fname, "findings": len(sub), "value": round(sum(f["value"] for f in sub), 2),
                    "recoverable": round(sum(f["recoverable"] for f in sub), 2)})
    missed = [f for f in fs if f["value_type"] == "REVENUE"]
    rw = res.get("revenue_window") or {}
    top = sorted([f for f in fs if f["recoverable"] > 0], key=lambda f: -f["recoverable"])[:10]
    sev = {s: sum(1 for f in fs if f["severity"] == s) for s in ("critical", "high", "medium", "low")}
    return {
        "as_of": res["as_of"],
        "headline": {"findings": len(fs), "critical": sev["critical"], "severity": sev,
                     "value": round(sum(f["value"] for f in fs if f["value_type"] != "RISK"), 2),
                     "recoverable": round(sum(f["recoverable"] for f in fs), 2),
                     "open": sum(1 for f in fs if f["status"] == "Open")},
        "by_value_type": by_vt,
        "families": fam,
        "revenue": {"findings": len(missed), "gross": round(sum(f["value"] for f in missed), 2),
                    "inside_window_gross": round(rw.get("inside_gross", 0.0), 2),
                    "outside_window_gross": round(rw.get("outside_gross", 0.0), 2),
                    "outside_window_findings": rw.get("outside_count", 0),
                    "expected_net": round(rw.get("net", 0.0), 2)},
        "areas": res["areas"],
        "top10": [{k: f[k] for k in ("finding_id", "area", "title", "value", "recoverable", "action", "owner", "due", "severity")} for f in top],
        "data_quality": {"rows": dq["rows_total"], "severity": dq["severity"], "issues": dq["issues"], "tables": dq["tables"],
                         "tokens": dq.get("tokens", 0)},
        "mapping": mapping.stats() if mapping else None,
        "mapping_version": mapping.version if mapping else None,
        "steps": res.get("steps", []),
    }


def filter_findings(fs, area=None, severity=None, value_type=None, owner=None, q=None):
    out = fs
    if area:
        out = [f for f in out if f["area"] == area]
    if severity:
        out = [f for f in out if f["severity"] == severity]
    if value_type:
        out = [f for f in out if f["value_type"] == value_type]
    if owner:
        out = [f for f in out if f["owner"] == owner]
    if q:
        ql = q.lower()
        out = [f for f in out if ql in f["title"].lower() or ql in f["action"].lower()]
    return out


def _csv(rows, header):
    buf = io.StringIO()
    w = csv.writer(buf, lineterminator="\r\n")
    w.writerow(header)
    for r in rows:
        w.writerow([_cell(x) for x in r])
    return buf.getvalue()


def _cell(x):
    s = "" if x is None else str(x)
    if s[:1] in ("=", "+", "-", "@") and not re.match(r"^-?\d+(\.\d+)?$", s):  # spreadsheet formula injection guard
        s = "'" + s
    return s


def findings_csv(fs):
    header = ["finding_id", "area", "family", "severity", "confidence", "title", "value", "value_type", "recoverable", "owner", "due",
              "status", "action", "evidence"]
    return _csv([[f["finding_id"], f["area"], f["family"], f["severity"], f["confidence"], f["title"], f["value"], f["value_type"],
                  f["recoverable"], f["owner"], f["due"], f["status"], f["action"], json.dumps(f["evidence"], sort_keys=True, default=str)]
                 for f in fs], header)


def _record_ref(f, vault):
    e = f["evidence"]
    if "encounter" in e and f["area"].startswith("RC-"):
        return f"encounter {vault.reveal(e['encounter']) or e['encounter']}", e.get("charge_code"), e.get("qty_used", 0) - e.get("qty_charged", 0)
    if "invoice_no" in e:
        return f"invoice {e['invoice_no']} line {e.get('line_no')}", e.get("item"), e.get("qty")
    if "lot" in e:
        return f"lot {e.get('lot_no')} ({e.get('location')})", e.get("item"), e.get("surplus", e.get("qty_on_hand"))
    if f["area"] == "IN-DEAD":
        return f"{e.get('location')}", e.get("item"), e.get("qty_on_hand")
    if "txn" in e:
        return f"cabinet txn {e['txn']} ({e.get('cabinet')})", e.get("item"), e.get("unreconciled", e.get("qty"))
    return e.get("cabinet", ""), e.get("staff"), e.get("withdrawals")


def adjustments(fs):
    return sorted([f for f in fs if f["status"] == "Open"], key=lambda f: (f["owner"], f["due"], -f["recoverable"]))


def adjustments_csv(fs, vault):
    """RESTRICTED: re-identifies encounter numbers. Every export is logged."""
    rows = []
    for f in adjustments(fs):
        ref, code, qty = _record_ref(f, vault)
        if f["area"] == "RC-ACC" and f["kind"] == "under_priced":
            qty = f["evidence"].get("qty_charged")
        action = TOKEN.sub(lambda m: str(vault.reveal(m.group(0)) or m.group(0)), f["action"])
        amount = f["recoverable"] if f["recoverable"] else f["value"]
        rows.append(["RESTRICTED", f["owner"], f["finding_id"], f["area"], ref, code, qty, amount, f["due"], action])
    return _csv(rows, ["classification", "owning_team", "finding_id", "area", "record_reference", "code", "quantity", "amount",
                       "post_by", "suggested_adjustment"])


def _m(x):
    return f"{x:,.0f}"


def html_report(summ, fs, meta):
    e = html.escape
    h = summ["headline"]
    rows_area = "".join(
        f"<tr><td>{e(a['id'])}</td><td>{e(a['name'])}</td><td>{e(a['family'])}</td><td class=n>{a['findings']}</td>"
        f"<td class=n>{_m(a['value'])}</td><td class=n>{_m(a['recoverable'])}</td>"
        f"<td class=n>{'' if a['score'] is None else a['score']}</td><td>{e(a['status'])} {e(a.get('reason') or '')}</td></tr>"
        for a in summ["areas"] if a["selected"])
    rows_vt = "".join(f"<tr><td>{e(v['label'])}</td><td class=n>{v['findings']}</td><td class=n>{_m(v['value'])}</td>"
                      f"<td class=n>{_m(v['recoverable'])}</td></tr>" for v in summ["by_value_type"])
    rows_top = "".join(f"<tr><td>{e(t['finding_id'])}</td><td>{e(t['area'])}</td><td>{e(t['title'])}</td>"
                       f"<td class=n>{_m(t['recoverable'])}</td><td>{e(t['owner'])}</td><td>{e(t['due'])}</td></tr>" for t in summ["top10"])
    rows_f = "".join(f"<tr><td>{e(f['finding_id'])}</td><td>{e(f['area'])}</td><td>{e(f['severity'])}</td><td>{e(f['title'])}</td>"
                     f"<td class=n>{_m(f['value'])}</td><td>{e(f['value_type'])}</td><td class=n>{_m(f['recoverable'])}</td>"
                     f"<td>{e(f['action'])}</td><td>{e(f['owner'])}</td><td>{e(f['due'])}</td></tr>" for f in fs)
    dq = summ["data_quality"]
    rows_dq = "".join(f"<tr><td>{e(i['table'])}.{e(i['field'])}</td><td>{e(i['check'])}</td><td class=n>{i['count']}</td>"
                      f"<td>{e(i['severity'])}</td><td>{e(i['detail'])}</td></tr>" for i in dq["issues"]) or \
        "<tr><td colspan=5>No data quality issues found.</td></tr>"
    rv = summ["revenue"]
    return f"""<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>SmartAudit report {e(summ['as_of'])}</title>
<style>body{{font:14px/1.45 system-ui,Segoe UI,Roboto,sans-serif;color:#1f2933;margin:32px;max-width:1200px}}h1{{font-size:24px}}
h2{{font-size:18px;margin-top:28px;border-bottom:1px solid #d9dee3;padding-bottom:4px}}table{{border-collapse:collapse;width:100%;margin:8px 0}}
td,th{{border:1px solid #d9dee3;padding:4px 6px;vertical-align:top;text-align:left}}th{{background:#f3f5f7}}.n{{text-align:right;white-space:nowrap}}
.tiles{{display:flex;gap:12px;flex-wrap:wrap}}.tile{{border:1px solid #d9dee3;border-radius:6px;padding:10px 14px;min-width:170px}}
.tile b{{display:block;font-size:20px}}.muted{{color:#5f6b76;font-size:12px}}</style></head><body>
<h1>SmartAudit Desktop: audit report</h1>
<p class=muted>As of {e(summ['as_of'])} &middot; generated {e(meta.get('generated', ''))} &middot; user {e(meta.get('user', ''))} &middot;
connector {e(meta.get('connector', ''))} &middot; mapping v{e(str(summ.get('mapping_version')))} &middot; SmartAudit {__version__}.
Encounter and staff identifiers are pseudonymised tokens. Suggested adjustments are posted by the hospital's own teams.</p>
<div class=tiles><div class=tile>Findings<b>{h['findings']}</b>{h['critical']} critical</div>
<div class=tile>Value at stake<b>{_m(h['value'])}</b>excluding risk items</div>
<div class=tile>Expected recovery<b>{_m(h['recoverable'])}</b>net of realisation</div>
<div class=tile>Missed charges (gross)<b>{_m(rv['gross'])}</b>{_m(rv['inside_window_gross'])} inside filing windows</div></div>
<h2>Value by type</h2><table><tr><th>Type</th><th>Findings</th><th>Value</th><th>Recoverable</th></tr>{rows_vt}</table>
<h2>Scorecard by area</h2><table><tr><th>Area</th><th>Name</th><th>Family</th><th>Findings</th><th>Value</th><th>Recoverable</th><th>Score</th><th>Status</th></tr>{rows_area}</table>
<h2>Top 10 adjustments</h2><table><tr><th>ID</th><th>Area</th><th>Finding</th><th>Recoverable</th><th>Owner</th><th>Due</th></tr>{rows_top}</table>
<h2>Data quality</h2><p>{dq['rows']:,} canonical rows extracted.</p><table><tr><th>Field</th><th>Check</th><th>Count</th><th>Severity</th><th>Detail</th></tr>{rows_dq}</table>
<h2>All findings ({len(fs)})</h2><table><tr><th>ID</th><th>Area</th><th>Severity</th><th>Finding</th><th>Value</th><th>Type</th><th>Recoverable</th><th>Suggested adjustment</th><th>Owner</th><th>Due</th></tr>{rows_f}</table>
<p class=muted>Scores: 100 minus 10 points per 1% of the tested population's value at risk. All figures in the hospital's currency.</p>
</body></html>"""


def sha256(text):
    return hashlib.sha256(text.encode("utf-8") if isinstance(text, str) else text).hexdigest()


def evidence_pack(meta, scan_summary, mapping, dq, res, summ, activity, chain, export_hashes):
    body = {
        "pack": "SmartAudit Desktop evidence pack",
        "version": __version__,
        "generated": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "session": meta,
        "scan": scan_summary,
        "mapping": {"snapshot": mapping.snapshot(), "stats": mapping.stats(), "history": mapping.history},
        "data_quality": {"tables": dq["tables"], "issues": dq["issues"], "severity": dq["severity"]},
        "run": {"as_of": res["as_of"], "steps": res["steps"], "config": res["cfg"], "areas": res["areas"]},
        "summary": {k: summ[k] for k in ("headline", "by_value_type", "families", "revenue")},
        "findings": res["findings"],
        "activity_log": {"chain": chain, "entries": activity},
        "exports_sha256": export_hashes,
    }
    canon = json.dumps(body, sort_keys=True, separators=(",", ":"), default=str)
    return json.dumps({"sha256": sha256(canon), "body": body}, indent=1, sort_keys=True, default=str)
