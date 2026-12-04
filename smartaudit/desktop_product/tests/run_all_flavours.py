#!/usr/bin/env python3
"""Full pipeline on all five sandbox schemas: connect read-only, scan, map, extract, audit, recall.

For each schema it checks: the write probe is refused; the patient table is excluded; every one of
the 72 canonical fields is mapped to the column in _mapping_key.json; codes resolve (an unresolved
code the CTO would map on screen is mapped here from the key); all nine areas run; every planted
fault is found. Exit code 0 only if every check passes.

Usage:  python tests/run_all_flavours.py [flavour ...] [--quiet]
"""

import json
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, ROOT)
sys.path.insert(0, HERE)

from smartaudit_desktop import connectors, engine, extract, mapper, reports, scanner, vendors  # noqa: E402
import check_recall  # noqa: E402

AS_OF = "2026-11-30"
FLAVOURS = ["sap_s4hana", "oracle_health", "epic_clarity", "infor_cloudsuite", "homegrown_his"]


def ensure_data():
    d = os.path.join(ROOT, "sandbox_data")
    if not all(os.path.exists(os.path.join(d, f + ".sqlite")) for f in FLAVOURS):
        from synth import generate_hospital
        generate_hospital.main([])


def run_flavour(flavour, key, answer, connector=None, quiet=False):
    t0 = time.time()
    k = key[flavour]
    problems = []
    con = connector or connectors.SandboxSQLiteConnector(os.path.join(ROOT, "sandbox_data", flavour + ".sqlite"))
    probe = con.prove_read_only()
    if not probe["ok"]:
        problems.append("write probe did not fail")
    scan, prof = scanner.scan(con)
    if len(scan["excluded"]) != 1:
        problems.append(f"expected 1 excluded patient table, got {scan['excluded']}")
    tpl = vendors.TEMPLATES.get(k["vendor"])
    m = mapper.propose(scan, prof, k["vendor"], tpl, con)
    correct, wrong = 0, []
    status = {}
    for fkey, (src, col) in k["fields"].items():
        t, f = fkey.split(".")
        e = m.tables[t]
        fv = e["fields"][f]
        status[fv["status"]] = status.get(fv["status"], 0) + 1
        if e["source"] and e["source"].lower() == src.lower() and fv["column"] and fv["column"].lower() == col.lower():
            correct += 1
        else:
            wrong.append(f"{fkey}: expected {src}.{col}, got {e['source']}.{fv['column']}")
    if correct != 72:
        problems.append(f"mapping {correct}/72: " + "; ".join(wrong[:5]))
    review = [f"{t}.{f}" for t, e in m.tables.items() for f, v in e["fields"].items() if v["status"] == "review"]
    unresolved = m.unresolved()
    for ck, raw in unresolved:  # what the CTO does on screen
        canon = k["codes"].get(ck, {}).get(raw) or k["codes"].get(ck, {}).get(str(raw))
        if canon is None:
            problems.append(f"unresolved code {ck}={raw!r} not in key")
            continue
        m.set_code(ck, raw, canon)
    for ck, vals in m.resolved_codes().items():
        for raw, canon in vals.items():
            exp = k["codes"].get(ck, {}).get(raw)
            if exp is not None and exp != canon:
                problems.append(f"code {ck} {raw!r} -> {canon}, expected {exp}")
    m.accept_all()
    vault = extract.Vault()
    store, dq, steps = extract.extract(con, m.snapshot(), scan, vault)
    areas = [a["id"] for a in engine.AREAS]
    res = engine.run(store, areas, AS_OF, None, m.readiness(engine.AREAS))
    skipped = [a["id"] for a in res["areas"] if a["status"] != "run"]
    if skipped:
        problems.append(f"areas skipped: {skipped}")
    rc = check_recall.check(flavour, res["findings"], vault, answer)
    if rc["found"] != rc["planted"]:
        problems.append(f"recall {rc['found']}/{rc['planted']}; missed e.g. {rc['missed'][:3]}")
    summ = reports.summary(res, dq, m)
    high_dq = [i for i in dq["issues"] if i["severity"] == "high"]
    if high_dq:
        problems.append(f"high data-quality issues: {high_dq[:3]}")
    secs = time.time() - t0
    out = {
        "flavour": flavour, "mapping_correct": correct, "status": status, "review_items": review, "unresolved_codes": len(unresolved),
        "rows_extracted": dq["rows_total"], "planted": rc["planted"], "found": rc["found"], "findings": rc["findings"],
        "extra_findings": [(f["area"], f["kind"], f["title"]) for f in rc["extra"]],
        "critical": sum(1 for f in res["findings"] if f["severity"] == "critical"),
        "expected_recovery": summ["headline"]["recoverable"], "seconds": round(secs, 1), "problems": problems,
        "by_area": rc["by_area"], "summary": summ,
    }
    if not quiet:
        print(f"{flavour:18s} mapping {correct}/72 (review {len(review)}, codes mapped by user {len(unresolved)})  "
              f"rows {dq['rows_total']:,}  planted {rc['planted']} found {rc['found']}  findings {rc['findings']}  "
              f"critical {out['critical']}  recovery {summ['headline']['recoverable']:,.0f}  {secs:.1f}s  "
              f"{'OK' if not problems else 'FAIL'}")
        for p in problems:
            print("    !", p)
        for e in out["extra_findings"]:
            print("    + extra finding:", e)
    con.close()
    return out


def main(argv):
    quiet = "--quiet" in argv
    names = [a for a in argv if not a.startswith("--")] or FLAVOURS
    ensure_data()
    key = json.load(open(os.path.join(ROOT, "sandbox_data", "_mapping_key.json")))
    answer = check_recall.load_answer_key()
    results = [run_flavour(fl, key, answer, quiet=quiet) for fl in names]
    failed = [r for r in results if r["problems"]]
    if not quiet:
        r0 = results[0]
        print()
        print("Area results (first schema):")
        for a, v in sorted(r0["by_area"].items()):
            print(f"  {a:8s} planted {v['planted']:3d}  found {v['found']:3d}")
        print(f"\n{len(results) - len(failed)}/{len(results)} schemas passed")
    out = os.path.join(ROOT, "tests", "last_run.json")
    with open(out, "w") as fh:
        json.dump([{k: v for k, v in r.items() if k != "summary"} for r in results], fh, indent=1, default=str)
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
