#!/usr/bin/env python3
"""Builds guide.html from guide.src.html: inserts screenshots from docs/sandbox/screens and the test
evidence summary from docs/sandbox/evidence/SUMMARY.md, then renders the PDF with render-pdf.js."""
import html, os, re, subprocess, sys
here = os.path.dirname(os.path.abspath(__file__))
screens = os.path.normpath(os.path.join(here, "..", "screens"))
evidence = os.path.normpath(os.path.join(here, "..", "evidence", "SUMMARY.md"))
src = open(os.path.join(here, "guide.src.html"), encoding="utf-8").read()
files = sorted(f for f in os.listdir(screens) if f.endswith(".png")) if os.path.isdir(screens) else []
used, missing = [], []

def fig(m):
    key, caption = m.group(1), m.group(2)
    match = next((f for f in files if key in f.lower() and f not in used), None)
    if not match:
        missing.append(key)
        return ""
    used.append(match)
    cls = ' class="phone"' if "phone" in match or "mobile" in match else ""
    return f'<figure{cls}><img src="../screens/{match}" alt="{html.escape(caption)}"><figcaption>{html.escape(caption)}</figcaption></figure>'

out = re.sub(r"\{\{FIG:([a-z0-9-]+)\|([^}]*)\}\}", fig, src)

def table_from_md(path):
    if not os.path.exists(path): return "<p>See docs/sandbox/evidence.</p>"
    rows = [l.strip() for l in open(path, encoding="utf-8") if l.strip().startswith("|")]
    rows = [r for r in rows if not re.match(r"^\|[\s:-]+\|", r.replace("-", "-"))  or "---" not in r]
    body = []
    for i, r in enumerate(rows):
        cells = [html.escape(c.strip()) for c in r.strip("|").split("|")]
        tag = "th" if i == 0 else "td"
        body.append("<tr>" + "".join(f"<{tag}>{c}</{tag}>" for c in cells) + "</tr>")
    return "<table>" + "".join(body) + "</table>"

out = out.replace("{{EVIDENCE}}", table_from_md(evidence))
open(os.path.join(here, "guide.html"), "w", encoding="utf-8").write(out)
print("screens used:", len(used), "missing figures:", missing or "none")
pdf = os.path.normpath(os.path.join(here, "..", "MediTwist-Sandbox-Guide.pdf"))
subprocess.run(["node", os.path.join(here, "render-pdf.js"), os.path.join(here, "guide.html"), pdf], check=True)
