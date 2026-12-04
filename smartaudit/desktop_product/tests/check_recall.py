#!/usr/bin/env python3
"""Recall check: compare engine findings with the planted faults in sandbox_data/_answer_key.csv.

The answer key uses base identifiers; synth.generate_hospital.fmt() turns them into the identifiers
each schema writes. Pseudonymised identifiers in findings are re-identified with the session vault.
"""

import csv
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, ROOT)

from smartaudit_desktop.scanner import norm  # noqa: E402
from synth.generate_hospital import fmt  # noqa: E402


def load_answer_key(path=None):
    path = path or os.path.join(ROOT, "sandbox_data", "_answer_key.csv")
    with open(path, newline="") as fh:
        return list(csv.DictReader(fh))


def _s(v):
    return norm(v)


def answer_signature(flavour, a):
    k = a["kind"]
    if a["area"].startswith("RC-"):
        return (a["area"], k, _s(fmt(flavour, "encounter", int(a["encounter"]))), a["charge_code"])
    if a["area"].startswith("PP-"):
        return (a["area"], k, a["invoice_no"], _s(a["line_no"]))
    if a["area"] == "IN-EXP":
        return (a["area"], k, _s(fmt(flavour, "lot", int(a["lot"]))))
    if a["area"] == "IN-DEAD":
        return (a["area"], k, _s(fmt(flavour, "item", int(a["item"]))), _s(fmt(flavour, "location", a["location"])))
    if k == "withdrawal_outlier":
        return (a["area"], k, _s(fmt(flavour, "staff", a["staff"])), _s(fmt(flavour, "location", a["location"])))
    return (a["area"], k, _s(fmt(flavour, "txn", int(a["txn"]))))


def finding_signature(f, vault):
    ref = f.get("ref", {})
    reveal = (lambda t: _s(vault.reveal(t)) if vault and t and vault.reveal(t) is not None else _s(t))
    a, k = f["area"], f["kind"]
    if a.startswith("RC-"):
        return (a, k, reveal(ref.get("encounter")), ref.get("charge_code"))
    if a.startswith("PP-"):
        return (a, k, ref.get("invoice_no"), _s(ref.get("line_no")))
    if a == "IN-EXP":
        return (a, k, _s(ref.get("lot")))
    if a == "IN-DEAD":
        return (a, k, _s(ref.get("item")), _s(ref.get("location")))
    if k == "withdrawal_outlier":
        return (a, k, reveal(ref.get("staff")), _s(ref.get("location")))
    return (a, k, _s(ref.get("txn")))


def check(flavour, findings, vault, answer=None):
    answer = answer if answer is not None else load_answer_key()
    planted = {answer_signature(flavour, a): a for a in answer}
    found = {finding_signature(f, vault): f for f in findings}
    hit = [s for s in planted if s in found]
    missed = [planted[s] for s in planted if s not in found]
    extra = [found[s] for s in found if s not in planted]
    by_area = {}
    for s, a in planted.items():
        e = by_area.setdefault(a["area"], {"planted": 0, "found": 0})
        e["planted"] += 1
        e["found"] += 1 if s in found else 0
    return {"planted": len(planted), "found": len(hit), "findings": len(findings), "missed": missed, "extra": extra,
            "by_area": by_area, "recall": len(hit) / len(planted) if planted else 1.0}


if __name__ == "__main__":
    print("check_recall is used by tests/run_all_flavours.py")
