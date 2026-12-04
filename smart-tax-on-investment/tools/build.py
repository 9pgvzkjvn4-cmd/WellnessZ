"""Inline src/ into one self-contained HTML file: release/SmartTaxOnInvestment.html.

Usage: python3 tools/build.py
"""
import pathlib, re

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC, OUT = ROOT / "src", ROOT / "release"

def main():
    html = (SRC / "index.html").read_text(encoding="utf-8")
    css = (SRC / "styles.css").read_text(encoding="utf-8")
    html = html.replace('<link rel="stylesheet" href="styles.css">', "<style>\n" + css + "\n</style>")
    def inline(m):
        js = (SRC / m.group(1)).read_text(encoding="utf-8").replace("</script", "<\\/script")
        return "<script>\n" + js + "\n</script>"
    html = re.sub(r'<script src="([\w\-.]+\.js)"></script>', inline, html)
    OUT.mkdir(exist_ok=True)
    out = OUT / "SmartTaxOnInvestment.html"
    out.write_text(html, encoding="utf-8")
    print(f"wrote {out} ({out.stat().st_size // 1024} KB)")

if __name__ == "__main__":
    main()
