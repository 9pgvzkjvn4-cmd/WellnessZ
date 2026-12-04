"""Hash-chained, append-only activity log (JSON lines).

Each entry carries the SHA-256 of the previous entry; verify() recomputes the whole chain, so any
edit, deletion or reordering of earlier lines is detected. Secrets are never written: callers pass
only non-sensitive detail and SECRET_KEYS are scrubbed defensively.
"""

import hashlib
import json
import os
import threading
from datetime import datetime, timezone

GENESIS = "0" * 64
SECRET_KEYS = {"password", "code", "otp", "csrf", "token", "session", "secret"}


def _scrub(d):
    if isinstance(d, dict):
        return {k: ("[redacted]" if k.lower() in SECRET_KEYS else _scrub(v)) for k, v in d.items()}
    if isinstance(d, list):
        return [_scrub(x) for x in d]
    return d


def _digest(entry):
    body = {k: entry[k] for k in ("seq", "ts", "user", "event", "detail", "prev")}
    return hashlib.sha256(json.dumps(body, sort_keys=True, separators=(",", ":"), default=str).encode()).hexdigest()


class _FileLock:
    """Exclusive OS lock on a side file, so several SmartAudit processes (or a restarted one) never
    interleave appends and fork the chain. fcntl on Linux/macOS, msvcrt on Windows."""

    def __init__(self, path):
        self.path = path

    def __enter__(self):
        self.fh = open(self.path, "a+b")
        if os.name == "nt":
            import msvcrt
            self.fh.seek(0)
            while True:
                try:
                    msvcrt.locking(self.fh.fileno(), msvcrt.LK_LOCK, 1)
                    break
                except OSError:  # LK_LOCK gives up after ~10 s; keep waiting
                    continue
        else:
            import fcntl
            fcntl.flock(self.fh.fileno(), fcntl.LOCK_EX)
        return self

    def __exit__(self, *exc):
        try:
            if os.name == "nt":
                import msvcrt
                self.fh.seek(0)
                msvcrt.locking(self.fh.fileno(), msvcrt.LK_UNLCK, 1)
            else:
                import fcntl
                fcntl.flock(self.fh.fileno(), fcntl.LOCK_UN)
        finally:
            self.fh.close()


def _last_entry(path):
    """The last complete entry in the file (read from the end), or None."""
    if not os.path.exists(path):
        return None
    with open(path, "rb") as fh:
        fh.seek(0, os.SEEK_END)
        size = fh.tell()
        chunk = 65536
        while True:
            start = max(0, size - chunk)
            fh.seek(start)
            lines = [l for l in fh.read().split(b"\n") if l.strip()]
            for line in reversed(lines if start == 0 else lines[1:]):
                try:
                    return json.loads(line)
                except ValueError:
                    continue  # torn line from a crash: verify() reports it; chain on from the last good entry
            if start == 0:
                return None
            chunk *= 4


class AuditLog:
    def __init__(self, path):
        self.path = path
        os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
        self._lock = threading.Lock()
        self._flock = _FileLock(path + ".lock")

    def append(self, user, event, detail=None):
        with self._lock, self._flock:
            last = _last_entry(self.path)  # re-read under the lock: another process may have appended
            seq, prev = (last["seq"], last["hash"]) if last else (0, GENESIS)
            entry = {"seq": seq + 1, "ts": datetime.now(timezone.utc).isoformat(timespec="milliseconds"),
                     "user": user or "-", "event": event, "detail": _scrub(detail or {}), "prev": prev}
            entry["hash"] = _digest(entry)
            torn = False
            if os.path.exists(self.path) and os.path.getsize(self.path):
                with open(self.path, "rb") as rf:
                    rf.seek(-1, os.SEEK_END)
                    torn = rf.read(1) != b"\n"
            with open(self.path, "a", encoding="utf-8") as fh:
                fh.write(("\n" if torn else "") + json.dumps(entry, sort_keys=True, default=str) + "\n")
                fh.flush()
                os.fsync(fh.fileno())
            return entry

    def entries(self):
        if not os.path.exists(self.path):
            return []
        with open(self.path, encoding="utf-8") as fh:
            return [json.loads(l) for l in fh if l.strip()]

    def verify(self):
        prev = GENESIS
        n = 0
        for e in self.entries():
            n += 1
            if e.get("prev") != prev or _digest(e) != e.get("hash"):
                return {"ok": False, "entries": n, "broken_at": e.get("seq")}
            prev = e["hash"]
        return {"ok": True, "entries": n, "broken_at": None, "head": prev}

    def tail(self, user=None, n=300):
        es = [e for e in self.entries() if user is None or e["user"] == user]
        return es[-n:]
