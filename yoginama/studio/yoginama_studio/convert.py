"""Converts the pilot's short-named script.json / timeline.json into the Appendix D target format.

The pilot files use shorter field names. This converter accepts either form, so a script from the
pilot pack and a script written to the specification both render the same way.
"""
from __future__ import annotations

import json
import sys

SCRIPT_KEYS = {"t": "title", "title": "title", "s": "sanskrit", "sk": "sanskrit", "sanskrit": "sanskrit",
               "p": "pose", "pose": "pose", "key": "pose", "l": "lines", "lines": "lines", "n": "lines",
               "d": "durationSec", "dur": "durationSec", "durationSec": "durationSec", "kind": "kind"}
LINE_KEYS = {"say": "say", "text": "say", "t": "say", "pause": "pause", "p": "pause", "wait": "pause"}
TIMELINE_KEYS = {"i": "index", "index": "index", "t": "title", "title": "title", "s": "sanskrit", "sanskrit": "sanskrit",
                 "start": "startSec", "a": "startSec", "startSec": "startSec", "end": "endSec", "b": "endSec", "endSec": "endSec",
                 "p": "pose", "pose": "pose"}


def _line(x):
    if isinstance(x, list):
        return {"say": str(x[0]), "pause": float(x[1]) if len(x) > 1 else 1.5}
    if isinstance(x, str):
        return {"say": x, "pause": 1.5}
    return {LINE_KEYS.get(k, k): v for k, v in x.items()}


def normalise_script(raw: dict) -> dict:
    out = {"slug": raw.get("slug"), "package": raw.get("package") or raw.get("pkg"), "number": raw.get("number") or raw.get("ep"),
           "title": raw.get("title") or raw.get("t"), "chapters": []}
    for ch in raw.get("chapters") or raw.get("ch") or []:
        c = {SCRIPT_KEYS.get(k, k): v for k, v in ch.items()}
        c["lines"] = [_line(x) for x in c.get("lines", [])]
        out["chapters"].append(c)
    missing = [k for k in ("slug", "package", "number", "title") if not out.get(k)]
    if missing:
        raise SystemExit(f"script is missing: {', '.join(missing)}")
    return out


def normalise_timeline(raw: dict) -> dict:
    chapters = [{TIMELINE_KEYS.get(k, k): v for k, v in c.items()} for c in raw.get("chapters") or raw.get("ch") or []]
    for i, c in enumerate(chapters):
        c.setdefault("index", i)
    caps = [{"startSec": c.get("startSec", c.get("start", c.get("a"))), "endSec": c.get("endSec", c.get("end", c.get("b"))),
             "text": c.get("text", c.get("t"))} for c in raw.get("captions") or raw.get("cap") or []]
    return {"slug": raw.get("slug"), "durationSec": raw.get("durationSec") or raw.get("duration") or raw.get("dur"),
            "chapters": chapters, "captions": caps}


if __name__ == "__main__":
    if len(sys.argv) != 4 or sys.argv[1] not in ("script", "timeline"):
        raise SystemExit("usage: python3 -m yoginama_studio.convert script|timeline <in.json> <out.json>")
    data = json.load(open(sys.argv[2], encoding="utf-8"))
    res = normalise_script(data) if sys.argv[1] == "script" else normalise_timeline(data)
    json.dump(res, open(sys.argv[3], "w", encoding="utf-8"), ensure_ascii=False, indent=2)
    print("wrote", sys.argv[3])
