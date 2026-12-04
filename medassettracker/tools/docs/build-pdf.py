#!/usr/bin/env python3
"""Render docs/DEPLOYMENT_GUIDE.md (with docs/DEV_USERS.md as Appendix A) to docs/MedAssetTracker_Deployment_Guide.pdf.

Needs: Python 3.10+ with markdown-it-py (pip install markdown-it-py), Node.js with the playwright package and its Chromium.
    python3 tools/docs/build-pdf.py            # from the source root
"""
import datetime
import html
import json
import os
import re
import subprocess
import sys
import tempfile

from markdown_it import MarkdownIt

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
DOCS = os.path.join(ROOT, "docs")
VERSION = os.environ.get("MAT_VERSION", "1.0.0")
OUT = os.path.join(DOCS, "MedAssetTracker_Deployment_Guide.pdf")


def read(name):
    with open(os.path.join(DOCS, name), encoding="utf-8") as f:
        return f.read()


def slug(text, seen):
    s = re.sub(r"[^a-z0-9]+", "-", re.sub(r"<[^>]+>", "", text).lower()).strip("-") or "section"
    base, n = s, 2
    while s in seen:
        s, n = f"{base}-{n}", n + 1
    seen.add(s)
    return s


guide = read("DEPLOYMENT_GUIDE.md")
users = read("DEV_USERS.md")

# The first H1 becomes the cover page; the sign-ins become Appendix A (headings demoted one level).
guide = re.sub(r"\A# .*\n", "", guide)
users = re.sub(r"\A# (.*)\n", r"## Appendix A: \1\n", users)
users = re.sub(r"^## (?!Appendix)", "### ", users, flags=re.M)
# Links to the other Markdown files point inside the PDF or to the file in the zip.
guide = guide.replace("[DEV_USERS.md](DEV_USERS.md)", "[Appendix A](#appendix-a-dev-and-sandbox-sign-ins)")
guide = guide.replace("[BACKLOG_COVERAGE.md](BACKLOG_COVERAGE.md)", "`docs/BACKLOG_COVERAGE.md` (in the zip)")
text = guide.rstrip() + "\n\n---\n\n" + users

md = MarkdownIt("commonmark", {"html": False, "typographer": False}).enable("table")
tokens = md.parse(text)

# Heading ids and table of contents (h2 + h3).
seen, toc = set(), []
for i, t in enumerate(tokens):
    if t.type == "heading_open" and t.tag in ("h2", "h3"):
        title = tokens[i + 1].content
        hid = slug(title, seen)
        t.attrSet("id", hid)
        toc.append((t.tag, title, hid))
    if t.type == "fence":
        t.info = t.info.strip() or "diagram"

body = md.renderer.render(tokens, md.options, {})
body = body.replace("<hr />", "")


def inline(s):
    return md.renderInline(s)


toc_html = "".join(
    f'<li class="{tag}"><a href="#{hid}">{inline(title)}</a></li>' for tag, title, hid in toc)
today = datetime.date.today().strftime("%d %B %Y")

page = f"""<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>MedAssetTracker {VERSION} - Deployment guide</title>
<style>
@page {{ size: A4; margin: 18mm 16mm 18mm 16mm; }}
html {{ font-family: "DejaVu Sans", "Liberation Sans", Arial, sans-serif; font-size: 9.6pt; color: #1d2430; line-height: 1.45; }}
body {{ margin: 0; }}
a {{ color: #0b5cad; text-decoration: none; }}
h2 {{ font-size: 15pt; color: #0b3d6e; border-bottom: 2px solid #0b5cad; padding-bottom: 3px; margin: 0 0 10px; break-before: page; }}
h3 {{ font-size: 11.5pt; color: #0b3d6e; margin: 16px 0 6px; break-after: avoid; }}
h4 {{ font-size: 10pt; margin: 12px 0 4px; }}
p {{ margin: 6px 0; }}
ul, ol {{ margin: 4px 0 6px; padding-left: 20px; }}
li {{ margin: 2px 0; }}
code {{ font-family: "DejaVu Sans Mono", "Liberation Mono", monospace; font-size: 8.4pt; background: #eef2f7; padding: 0 3px; border-radius: 3px; overflow-wrap: break-word; }}
pre {{ background: #f4f6fa; border: 1px solid #d5dce6; border-left: 3px solid #0b5cad; border-radius: 4px; padding: 7px 9px; margin: 6px 0 8px;
       white-space: pre-wrap; overflow-wrap: break-word; break-inside: avoid; }}
pre code {{ background: none; padding: 0; font-size: 8.1pt; }}
pre code.language-diagram {{ white-space: pre; font-size: 6.9pt; line-height: 1.25; overflow-wrap: normal; }}
table {{ border-collapse: collapse; width: 100%; margin: 6px 0 10px; font-size: 8.4pt; break-inside: auto; }}
th, td {{ border: 1px solid #ccd5e0; padding: 4px 6px; vertical-align: top; text-align: left; }}
th {{ background: #e3ebf5; color: #0b3d6e; }}
tr {{ break-inside: avoid; }}
tr:nth-child(even) td {{ background: #fafbfd; }}
blockquote {{ margin: 8px 0; padding: 6px 10px; background: #fff7e0; border-left: 4px solid #e0a800; }}
blockquote p {{ margin: 2px 0; }}
.cover {{ height: 250mm; display: flex; flex-direction: column; justify-content: center; }}
.cover .brand {{ font-size: 11pt; letter-spacing: 3px; color: #0b5cad; text-transform: uppercase; }}
.cover h1 {{ font-size: 30pt; color: #0b3d6e; margin: 8px 0 4px; line-height: 1.15; }}
.cover .sub {{ font-size: 14pt; color: #44505f; margin-bottom: 28px; }}
.cover .bar {{ width: 70mm; height: 4px; background: #0b5cad; margin-bottom: 24px; }}
.cover table {{ width: auto; font-size: 10pt; }}
.cover td {{ border: none; padding: 2px 14px 2px 0; background: none !important; }}
.cover td:first-child {{ color: #6a7584; }}
.toc h2 {{ break-before: page; }}
.toc ul {{ list-style: none; padding: 0; }}
.toc li.h2 {{ margin-top: 7px; font-weight: bold; }}
.toc li.h3 {{ padding-left: 18px; font-size: 9pt; }}
</style></head><body>
<section class="cover">
  <div class="brand">MedAssetTracker Universal Edition</div>
  <h1>Deployment guide</h1>
  <div class="sub">Database pack, application and environments</div>
  <div class="bar"></div>
  <table>
    <tr><td>Release</td><td>{html.escape(VERSION)}</td></tr>
    <tr><td>Date</td><td>{today}</td></tr>
    <tr><td>Application</td><td>Java 21 · Spring Boot 3.5 · Apache Tomcat 10.1 (WAR)</td></tr>
    <tr><td>Database</td><td>Percona Distribution for PostgreSQL 17 · pg_tde · pgaudit · RLS</td></tr>
    <tr><td>Environments</td><td>Dev (Docker, single developer) · Local · Sandbox · Pre-prod (Linux DB, Windows Server app)</td></tr>
  </table>
</section>
<section class="toc"><h2>Contents</h2><ul>{toc_html}</ul></section>
<h2 id="introduction">Introduction</h2>
{body}
</body></html>"""

with tempfile.TemporaryDirectory() as tmp:
    src = os.path.join(tmp, "guide.html")
    with open(src, "w", encoding="utf-8") as f:
        f.write(page)
    footer = ('<div style="font-size:7pt;color:#6a7584;width:100%;padding:0 16mm;display:flex;justify-content:space-between;'
              'font-family:DejaVu Sans,Arial,sans-serif">'
              f'<span>MedAssetTracker {html.escape(VERSION)} · Deployment guide</span>'
              '<span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span></div>')
    script = """
const { chromium } = require('playwright');
(async () => {
  const [src, out, footer] = process.argv.slice(1);
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto('file://' + src, { waitUntil: 'load' });
  await page.pdf({ path: out, format: 'A4', printBackground: true, displayHeaderFooter: true, outline: true, tagged: true,
                   headerTemplate: '<div></div>', footerTemplate: footer,
                   margin: { top: '16mm', bottom: '18mm', left: '16mm', right: '16mm' } });
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
"""
    subprocess.run(["node", "-e", script, src, OUT, footer], check=True)
    if "--html" in sys.argv:
        with open(OUT.replace(".pdf", ".html"), "w", encoding="utf-8") as f:
            f.write(page)
print(json.dumps({"pdf": OUT, "bytes": os.path.getsize(OUT), "sections": len(toc)}))
