#!/usr/bin/env python3
"""Activity log: chain stays intact with several processes appending at once; any edit, deletion or
torn line is detected; secrets are redacted.   Usage: python tests/test_auditlog.py"""

import json
import multiprocessing as mp
import os
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from smartaudit_desktop.auditlog import AuditLog  # noqa: E402


def _writer(path, i, n):
    lg = AuditLog(path)
    for k in range(n):
        lg.append(f"user{i}@example", "evt", {"k": k, "password": "hunter2", "code": "123456"})


def main():
    fails = []
    ok = lambda name, cond: (print(("  ok   " if cond else "  FAIL ") + name), None if cond else fails.append(name))
    d = tempfile.mkdtemp(prefix="sa_log_")
    p = os.path.join(d, "activity.jsonl")
    ps = [mp.Process(target=_writer, args=(p, i, 150)) for i in range(4)]
    [x.start() for x in ps]
    [x.join() for x in ps]
    v = AuditLog(p).verify()
    ok("4 processes x 150 appends: chain intact, 600 entries", v["ok"] and v["entries"] == 600)
    raw = open(p).read()
    ok("secrets redacted", "hunter2" not in raw and "123456" not in raw)
    lines = raw.splitlines()
    e = json.loads(lines[10]); e["detail"]["k"] = 999; lines[10] = json.dumps(e, sort_keys=True)
    open(p, "w").write("\n".join(lines) + "\n")
    ok("edited entry detected", AuditLog(p).verify()["broken_at"] == 11)
    lines = raw.splitlines(); del lines[20]
    open(p, "w").write("\n".join(lines) + "\n")
    ok("deleted entry detected", not AuditLog(p).verify()["ok"])
    open(p, "w").write(raw + '{"seq": 601, "torn')
    lg = AuditLog(p); lg.append("x", "after_crash")
    ok("append after a torn line chains on from the last good entry", json.loads(open(p).read().splitlines()[-1])["seq"] == 601)
    print(f"\n{5 - len(fails)} passed, {len(fails)} failed")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
