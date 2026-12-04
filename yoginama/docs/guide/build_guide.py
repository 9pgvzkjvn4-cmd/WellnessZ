"""Builds docs/guide/Yoginama-Sandbox-Deployment-and-Demo-Guide.pdf.

Run:  python3 docs/guide/build_guide.py   (needs: pip install reportlab pillow)
Screenshots in docs/guide/img were captured from the running sandbox with Playwright.
"""
from __future__ import annotations

import os
from datetime import date

from PIL import Image as PILImage
from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (
    BaseDocTemplate, CondPageBreak, Frame, Image, KeepTogether, NextPageTemplate, PageBreak,
    PageTemplate, Paragraph, Preformatted, Spacer, Table, TableStyle,
)
from reportlab.platypus.tableofcontents import TableOfContents

HERE = os.path.dirname(os.path.abspath(__file__))
IMG = os.path.join(HERE, "img")
OUT = os.path.join(HERE, "Yoginama-Sandbox-Deployment-and-Demo-Guide.pdf")
VERSION = "1.0"
TODAY = date(2026, 12, 4)

# ---------------------------------------------------------------- fonts and colours
F = os.path.join(HERE, "fonts")
for name in ["Mukta-Regular", "Mukta-SemiBold", "Mukta-Bold", "Cormorant-SemiBold", "Cormorant-Italic", "Cormorant-Bold"]:
    pdfmetrics.registerFont(TTFont(name, os.path.join(F, name + ".ttf")))
MONO = "Courier"
for p in ["/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf"]:
    if os.path.exists(p):
        pdfmetrics.registerFont(TTFont("Mono", p))
        MONO = "Mono"
pdfmetrics.registerFontFamily("Mukta", normal="Mukta-Regular", bold="Mukta-Bold", italic="Mukta-Regular", boldItalic="Mukta-Bold")

MAROON = colors.HexColor("#6e2b22")
SAFFRON = colors.HexColor("#9e5215")
INK = colors.HexColor("#2e1d14")
MUTED = colors.HexColor("#7a5e4c")
CREAM = colors.HexColor("#fbf5ec")
LINE = colors.HexColor("#e6d6c3")
OKBG = colors.HexColor("#e7f2ea")
WARNBG = colors.HexColor("#fdf0dc")
CODEBG = colors.HexColor("#f6efe6")

ss = {
    "body": ParagraphStyle("body", fontName="Mukta-Regular", fontSize=10, leading=14.5, textColor=INK, spaceAfter=5),
    "small": ParagraphStyle("small", fontName="Mukta-Regular", fontSize=8.5, leading=11.5, textColor=MUTED),
    "cell": ParagraphStyle("cell", fontName="Mukta-Regular", fontSize=8.8, leading=11.6, textColor=INK),
    "cellb": ParagraphStyle("cellb", fontName="Mukta-SemiBold", fontSize=8.8, leading=11.6, textColor=INK),
    "cellh": ParagraphStyle("cellh", fontName="Mukta-SemiBold", fontSize=8.8, leading=11.6, textColor=colors.white),
    "h1": ParagraphStyle("h1", fontName="Cormorant-Bold", fontSize=25, leading=29, textColor=MAROON, spaceBefore=4, spaceAfter=10),
    "h2": ParagraphStyle("h2", fontName="Cormorant-Bold", fontSize=17, leading=21, textColor=MAROON, spaceBefore=12, spaceAfter=5),
    "h3": ParagraphStyle("h3", fontName="Mukta-SemiBold", fontSize=11, leading=14, textColor=SAFFRON, spaceBefore=8, spaceAfter=3),
    "step": ParagraphStyle("step", fontName="Mukta-Regular", fontSize=10, leading=14.5, textColor=INK, leftIndent=16, firstLineIndent=-16, spaceAfter=4),
    "bullet": ParagraphStyle("bullet", fontName="Mukta-Regular", fontSize=10, leading=14.5, textColor=INK, leftIndent=12, firstLineIndent=-9, spaceAfter=2.5),
    "caption": ParagraphStyle("caption", fontName="Mukta-Regular", fontSize=8.5, leading=11, textColor=MUTED, alignment=TA_CENTER, spaceBefore=3, spaceAfter=9),
    "code": ParagraphStyle("code", fontName=MONO, fontSize=8.4, leading=11.2, textColor=INK, backColor=CODEBG, borderPadding=(5, 6, 5, 6), spaceBefore=3, spaceAfter=8, leftIndent=6, rightIndent=6),
    "toc1": ParagraphStyle("toc1", fontName="Mukta-SemiBold", fontSize=10.5, leading=16, textColor=INK, leftIndent=0),
    "toc2": ParagraphStyle("toc2", fontName="Mukta-Regular", fontSize=9.5, leading=13, textColor=MUTED, leftIndent=14),
}

for k in ("h1", "h2", "h3"):
    ss[k].keepWithNext = 1

CONTENT_W = A4[0] - 36 * mm


# ---------------------------------------------------------------- helpers
def P(text, style="body"):
    return Paragraph(text, ss[style])


def H1(text):
    p = Paragraph(text, ss["h1"])
    p.toc_level = 0
    return p


def H2(text):
    p = Paragraph(text, ss["h2"])
    p.toc_level = 1
    return p


def H3(text):
    return Paragraph(text, ss["h3"])


def bullets(items):
    return [Paragraph("•&nbsp;&nbsp;" + t, ss["bullet"]) for t in items]


def steps(items, start=1):
    return [Paragraph(f"<font name='Mukta-Bold' color='#9e5215'>{i}.</font>&nbsp;&nbsp;{t}", ss["step"]) for i, t in enumerate(items, start)]


def code(text):
    return Preformatted(text.strip("\n"), ss["code"])


def table(rows, widths, header=True, zebra=True):
    data = []
    for r, row in enumerate(rows):
        st = "cellh" if header and r == 0 else "cell"
        data.append([c if not isinstance(c, str) else Paragraph(c, ss[st]) for c in row])
    t = Table(data, colWidths=[w * CONTENT_W for w in widths], repeatRows=1 if header else 0)
    style = [
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("TOPPADDING", (0, 0), (-1, -1), 4), ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
        ("LEFTPADDING", (0, 0), (-1, -1), 5), ("RIGHTPADDING", (0, 0), (-1, -1), 5),
        ("LINEBELOW", (0, 0), (-1, -1), 0.4, LINE),
        ("BOX", (0, 0), (-1, -1), 0.6, LINE),
    ]
    if header:
        style.append(("BACKGROUND", (0, 0), (-1, 0), MAROON))
    if zebra:
        for r in range(1 if header else 0, len(rows)):
            if r % 2 == 0:
                style.append(("BACKGROUND", (0, r), (-1, r), CREAM))
    t.setStyle(TableStyle(style))
    return t


def note(text, kind="info"):
    bg = {"info": CREAM, "ok": OKBG, "warn": WARNBG}[kind]
    bar = {"info": SAFFRON, "ok": colors.HexColor("#2f7a4d"), "warn": colors.HexColor("#b26a00")}[kind]
    t = Table([[Paragraph(text, ss["body"])]], colWidths=[CONTENT_W])
    t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), bg), ("LINEBEFORE", (0, 0), (0, -1), 3, bar),
        ("LEFTPADDING", (0, 0), (-1, -1), 9), ("RIGHTPADDING", (0, 0), (-1, -1), 9),
        ("TOPPADDING", (0, 0), (-1, -1), 6), ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
    ]))
    return KeepTogether([t, Spacer(1, 7)])


def shot(name, caption, width=1.0, max_h=None):
    path = os.path.join(IMG, name)
    w, h = PILImage.open(path).size
    dw = CONTENT_W * width
    dh = dw * h / w
    if max_h and dh > max_h:
        dh = max_h
        dw = dh * w / h
    img = Image(path, width=dw, height=dh)
    frame = Table([[img]], colWidths=[dw + 2])
    frame.setStyle(TableStyle([("BOX", (0, 0), (-1, -1), 0.6, LINE), ("LEFTPADDING", (0, 0), (-1, -1), 0),
                               ("RIGHTPADDING", (0, 0), (-1, -1), 0), ("TOPPADDING", (0, 0), (-1, -1), 0), ("BOTTOMPADDING", (0, 0), (-1, -1), 0)]))
    return KeepTogether([frame, P(caption, "caption")])


def two_shots(a, b, caption, height=95 * mm):
    cells = []
    for name in (a, b):
        w, h = PILImage.open(os.path.join(IMG, name)).size
        cells.append(Image(os.path.join(IMG, name), width=height * w / h, height=height))
    t = Table([cells], colWidths=[CONTENT_W / 2] * 2)
    t.setStyle(TableStyle([("ALIGN", (0, 0), (-1, -1), "CENTER"), ("VALIGN", (0, 0), (-1, -1), "MIDDLE")]))
    return KeepTogether([t, P(caption, "caption")])


# ---------------------------------------------------------------- document
class Doc(BaseDocTemplate):
    def __init__(self, path):
        super().__init__(path, pagesize=A4, leftMargin=18 * mm, rightMargin=18 * mm, topMargin=20 * mm, bottomMargin=18 * mm,
                         title="Yoginama Sandbox - Deployment and Demo Guide", author="Yoginama", subject="Sandbox configuration, deployment and multi-client demos")
        frame = Frame(self.leftMargin, self.bottomMargin, self.width, self.height, id="f")
        self.addPageTemplates([PageTemplate(id="cover", frames=[frame], onPage=self.cover),
                               PageTemplate(id="body", frames=[frame], onPage=self.chrome)])

    def afterFlowable(self, flowable):
        lvl = getattr(flowable, "toc_level", None)
        if lvl is not None:
            text = flowable.getPlainText()
            key = f"h{lvl}-{self.seq.nextf('toc')}"
            self.canv.bookmarkPage(key)
            self.canv.addOutlineEntry(text, key, level=lvl, closed=lvl > 0)
            self.notify("TOCEntry", (lvl, text, self.page, key))

    @staticmethod
    def cover(c, d):
        W, H = A4
        c.saveState()
        c.setFillColor(CREAM)
        c.rect(0, 0, W, H, stroke=0, fill=1)
        hero = os.path.join(os.path.dirname(HERE), "..", "media", "brand", "hero.png")
        if os.path.exists(hero):
            iw, ih = PILImage.open(hero).size
            h = 120 * mm
            c.drawImage(hero, W - h * iw / ih - 6 * mm, 40 * mm, width=h * iw / ih, height=h, mask="auto")
        c.setFillColor(MAROON)
        c.rect(0, H - 14 * mm, W, 14 * mm, stroke=0, fill=1)
        c.setFillColor(colors.white)
        c.setFont("Mukta-SemiBold", 9.5)
        c.drawCentredString(W / 2, H - 9 * mm, "Demo environment · sample data only · no real payments · resets after each demo")
        c.setFillColor(SAFFRON)
        c.setFont("Mukta-SemiBold", 12)
        c.drawString(20 * mm, H - 48 * mm, "YOGINAMA SANDBOX")
        c.setFillColor(MAROON)
        c.setFont("Cormorant-Bold", 40)
        c.drawString(20 * mm, H - 68 * mm, "Deployment and")
        c.drawString(20 * mm, H - 84 * mm, "Demo Guide")
        c.setFillColor(INK)
        c.setFont("Cormorant-Italic", 17)
        c.drawString(20 * mm, H - 98 * mm, "Configure the sandbox, deploy it, and run")
        c.drawString(20 * mm, H - 106 * mm, "ten-minute demos for many clients")
        c.setFont("Mukta-Regular", 10)
        c.setFillColor(MUTED)
        y = H - 126 * mm
        for line in [f"Version {VERSION} · {TODAY.strftime('%d %B %Y')}",
                     "Built from the Yoginama Sandbox build specification (steps 0 to 15)",
                     "Next.js · SQLite · Docker Compose · content studio"]:
            c.drawString(20 * mm, y, line)
            y -= 6 * mm
        c.setFont("Mukta-Regular", 8.5)
        c.drawString(20 * mm, 18 * mm, "Yoga supports health alongside medical care. This is general wellness content, not medical advice.")
        c.restoreState()

    @staticmethod
    def chrome(c, d):
        W, H = A4
        c.saveState()
        c.setStrokeColor(LINE)
        c.setLineWidth(0.6)
        c.line(18 * mm, H - 13 * mm, W - 18 * mm, H - 13 * mm)
        c.setFont("Mukta-SemiBold", 8.5)
        c.setFillColor(MAROON)
        c.drawString(18 * mm, H - 11 * mm, "Yoginama Sandbox")
        c.setFont("Mukta-Regular", 8.5)
        c.setFillColor(MUTED)
        c.drawRightString(W - 18 * mm, H - 11 * mm, "Deployment and Demo Guide · demo product, not medical advice")
        c.line(18 * mm, 12 * mm, W - 18 * mm, 12 * mm)
        c.drawString(18 * mm, 8 * mm, f"Version {VERSION} · {TODAY.strftime('%d %b %Y')}")
        c.drawRightString(W - 18 * mm, 8 * mm, f"Page {d.page}")
        c.restoreState()


def build():
    s = []
    s += [NextPageTemplate("body"), PageBreak()]

    # ------------------------------------------------ contents
    s.append(Paragraph("Contents", ss["h1"]))
    toc = TableOfContents()
    toc.levelStyles = [ss["toc1"], ss["toc2"]]
    s += [toc, PageBreak()]

    # ------------------------------------------------ 1 overview
    s.append(H1("1. What you have"))
    s.append(P("The Yoginama Sandbox is a complete, self-contained demo of the Yoginama product that you run on your own "
               "machine or a small server. One running copy serves many prospective clients at once: each client gets a "
               "<b>workspace</b> with their own name, colours, packages and private demo links. You run a ten-minute demo, "
               "the client leaves feedback, and you reset the workspace for the next call."))
    s.append(H2("1.1 Contents of the delivery zip"))
    s.append(table([
        ["Path", "What it is"],
        ["<b>Yoginama-Sandbox-Deployment-and-Demo-Guide.pdf</b>", "This guide"],
        ["<b>yoginama/</b>", "The full source: app, database schema, seed content, media, studio, tests, Docker files"],
        ["yoginama/src/", "Next.js application: pages, API routes, Pathway Advisor rules, player"],
        ["yoginama/prisma/", "Database schema (SQLite) and the idempotent seed script"],
        ["yoginama/seed/", "All content from the specification appendices as JSON: 10 packages, 92 episodes, 17 conditions, 19 safety flags, 36 poses, 35 practices with 69 free videos, 3 demo workspaces"],
        ["yoginama/media/", "36 pose illustrations, brand images and the 5 produced demo episodes (MP4, captions, chapters, poster, timeline)"],
        ["yoginama/studio/", "Content studio that renders new episodes (narration, illustrated plates, tanpura drone)"],
        ["yoginama/tests/", "Unit tests and the Playwright demo journey (desktop and phone)"],
        ["yoginama/Dockerfile, docker-compose.yml, Makefile", "Deployment: one command, <font name='Mono'>make demo</font>"],
        ["yoginama/docs/demo-runbook.md", "The one-page runbook (start, create workspace, demo, feedback, reset)"],
        ["yoginama/CLAUDE.md, README.md", "Product rules and developer quick start"],
    ], [0.38, 0.62]))
    s.append(H2("1.2 What was built"))
    s.append(P("Every build step in the specification is implemented. The table lists each step with how it was checked."))
    s.append(table([
        ["Step", "Scope", "Checked by"],
        ["0–1", "Project, database schema, seed of all appendix content", "Seed prints counts 10 / 92 / 17 / 19 / 36 / 35 / 69 / 3; unit test"],
        ["2", "App shell, Demo banner, disclaimer, sign-in, demo links", "Playwright: banner and disclaimer on every visited page"],
        ["3–4", "Catalogue, package pages, player with chapters, captions, speed, pose card", "Playwright: chapter jump to Supine twist and Child's pose"],
        ["5", "Progress, continue watching, streak", "Playwright: progress saved and shown on home"],
        ["6", "Pathway Advisor (rules from Appendix C, runs in the browser)", "21 unit tests incl. the 12 Appendix C cases; Playwright Keep / Modify / Skip / stop"],
        ["7–8", "Pose library (36) and condition pages", "Playwright: 36 poses"],
        ["9", "Free video library (69 videos, search, availability check)", "Playwright: 69 videos and search"],
        ["10", "Mock checkout, bundle of three at 30% off, no card fields", "Playwright: unlock, no card inputs"],
        ["11", "Workspace admin: engagement, members, invites, packages, branding", "Playwright: admin view shows no health data"],
        ["12", "Owner console: create workspace, links, expiry, reset, feedback, activity", "Playwright and manual run of the runbook"],
        ["13", "Content studio and 5 demo episodes", "All five render with chapters, captions, poster, timeline"],
        ["14", "Copy lint, accessibility, rate limit, headers, error and expired pages", "Copy lint; axe: no serious issues; Lighthouse 86 / 100 / 96"],
        ["15", "Docker Compose, health check, runbook", "Clean image build; container healthy; e2e passes against it"],
    ], [0.09, 0.50, 0.41]))
    s.append(H2("1.3 Verification results"))
    s.append(table([
        ["Check", "Result"],
        ["Type check (tsc)", "Pass"],
        ["Copy lint (no cure, treat, heal or reverse claims outside the disclaimer)", "Pass"],
        ["Unit tests (advisor, privacy, seed counts, copy lint, colour contrast, media ranges, redirects)", "38 of 38 pass"],
        ["Playwright demo journey, desktop 1366×900 and phone (Pixel 7)", "6 of 6 pass, locally and against the Docker container"],
        ["Automated accessibility (axe, WCAG 2 A and AA) on journey pages", "No serious or critical issues"],
        ["Lighthouse, member home page (mobile, throttled)", "Performance 86, accessibility 100, best practices 96"],
        ["Docker: build, start, seed, health check, make reset, make import", "Pass; container reports healthy"],
    ], [0.70, 0.30]))
    s.append(PageBreak())

    # ------------------------------------------------ 2 requirements
    s.append(H1("2. Requirements"))
    s.append(table([
        ["Item", "Needed for", "Minimum"],
        ["Docker Engine 24+ with Compose v2 (Docker Desktop on Mac or Windows)", "Running the sandbox (recommended)", "2 CPU, 2 GB RAM free, 3 GB disk"],
        ["make (GNU make)", "The one-line commands", "Any; on Windows use WSL 2, or run the docker compose commands directly"],
        ["A modern browser", "Presenting the demo", "Chrome, Edge, Safari or Firefox; phones work too"],
        ["Node.js 22 and npm", "Only for local development without Docker", "-"],
        ["Python 3.11+, ffmpeg", "Only for rendering new episodes in the studio", "-"],
        ["Internet access", "Building the image (downloads Node packages); the free video library thumbnails", "Running demos needs no other external service"],
    ], [0.42, 0.32, 0.26]))
    s.append(note("<b>Ports.</b> The sandbox listens on port 3000. Change it with <font name='Mono'>PORT=3100 make demo</font>.", "info"))

    # ------------------------------------------------ 3 configure
    s.append(H1("3. Configure the sandbox, step by step"))
    s += steps([
        "Unzip the delivery and open a terminal in the <font name='Mono'>yoginama</font> folder.",
        "Create your settings file from the template: <font name='Mono'>cp .env.example .env</font>",
        "Open <font name='Mono'>.env</font> in a text editor and set at least <b>SESSION_SECRET</b> and <b>OWNER_PASSWORD</b> "
        "(the table below explains every setting). Generate a secret with <font name='Mono'>openssl rand -hex 32</font>.",
        "If the sandbox will be reached from other machines, set <b>PUBLIC_BASE_URL</b> to the address clients will use, "
        "for example <font name='Mono'>https://demo.example.com</font>, so copied demo links are correct.",
        "If it is served over HTTPS, set <b>COOKIE_SECURE</b> to <font name='Mono'>\"true\"</font>.",
    ])
    s.append(code("""
# .env  (excerpt)
SESSION_SECRET="9f0c...64 hex characters..."
OWNER_EMAIL="owner@yoginama.demo"
OWNER_PASSWORD="choose-a-strong-password"
DEMO_PASSWORD="yoginama-demo"
PUBLIC_BASE_URL="http://localhost:3000"
COOKIE_SECURE="false"
DEMO_LINK_DAYS="14"
"""))
    s.append(table([
        ["Setting", "Default", "Meaning"],
        ["SESSION_SECRET", "placeholder", "Signs session cookies. <b>Change it.</b> At least 32 characters."],
        ["OWNER_EMAIL / OWNER_PASSWORD", "owner@yoginama.demo / yoginama-owner", "Your owner (super admin) sign-in for the owner console."],
        ["DEMO_PASSWORD", "yoginama-demo", "Password for every seeded sample account (admins and members)."],
        ["PUBLIC_BASE_URL", "http://localhost:3000", "Address used when the owner console shows demo links."],
        ["COOKIE_SECURE", "false", "Set to true when served over HTTPS."],
        ["DEMO_LINK_DAYS", "14", "How long new demo links stay valid."],
        ["PRODUCT_NAME", "Yoginama", "Product name shown in the app."],
        ["DATABASE_URL, MEDIA_DIR, SEED_DIR", "set for you", "Paths. Docker overrides them; leave as they are."],
    ], [0.30, 0.30, 0.40]))
    s.append(note("The owner account and sample accounts are created at first start from <font name='Mono'>.env</font>. "
                  "If you change OWNER_PASSWORD later, restart the app (<font name='Mono'>make demo</font>); the seed updates the owner.", "info"))
    s.append(PageBreak())

    # ------------------------------------------------ 4 deploy
    s.append(H1("4. Deploy"))
    s.append(H2("4.1 Option A: Docker on your machine (recommended)"))
    s += steps([
        "Start Docker Desktop (or the Docker service on Linux).",
        "In the <font name='Mono'>yoginama</font> folder run <font name='Mono'>make demo</font>. The first build takes a few minutes.",
        "Wait for the line <font name='Mono'>Yoginama Sandbox is running at http://localhost:3000</font>.",
        "Open <font name='Mono'>http://localhost:3000/d/prana-studio-demo</font> to see a client's view, "
        "and <font name='Mono'>http://localhost:3000/owner</font> for your console.",
    ])
    s.append(code("""
cd yoginama
cp .env.example .env          # then edit SESSION_SECRET and OWNER_PASSWORD
make demo
# ...
# {"status":"ok","packages":10,"episodes":92,"readyEpisodes":5}
# Yoginama Sandbox is running at http://localhost:3000
"""))
    s.append(P("What happens on start: the container creates the SQLite database on the <font name='Mono'>yoginama-data</font> volume, "
               "imports all content, creates the owner and the three demo workspaces (only if missing), marks the five produced "
               "episodes as Ready, and serves the app. Restarting never wipes data; use reset for that."))
    s.append(H3("Without make"))
    s.append(code("""
docker compose up -d --build
curl http://localhost:3000/api/health
docker compose logs -f app        # watch the logs
docker compose down               # stop (data is kept)
"""))
    s.append(H3("If Docker Hub limits downloads"))
    s.append(P("Docker Hub sometimes answers <i>429 Too Many Requests</i>. Build from Google's public mirror of the same image:"))
    s.append(code("NODE_IMAGE=mirror.gcr.io/library/node:22-bookworm-slim make demo"))
    s.append(H3("Behind a corporate proxy that inspects HTTPS"))
    s.append(P("If the build fails with <i>self-signed certificate in certificate chain</i>, your network re-signs HTTPS. "
               "Make a small base image that trusts your company's CA and build from it:"))
    s.append(code("""
# proxybase/Dockerfile   (put your CA file next to it as proxy-ca.crt)
FROM node:22-bookworm-slim
COPY proxy-ca.crt /usr/local/share/ca-certificates/proxy-ca.crt
ENV NODE_EXTRA_CA_CERTS=/usr/local/share/ca-certificates/proxy-ca.crt
RUN sed -i 's|http://deb.debian.org|https://deb.debian.org|g' \\
      /etc/apt/sources.list.d/debian.sources \\
 && echo 'Acquire::https::CAInfo "/usr/local/share/ca-certificates/proxy-ca.crt";' \\
      > /etc/apt/apt.conf.d/99proxy-ca

docker build -t yoginama-proxybase proxybase
docker build --network host --build-arg NODE_IMAGE=yoginama-proxybase \\
  --build-arg HTTPS_PROXY=$HTTPS_PROXY --build-arg https_proxy=$HTTPS_PROXY \\
  -t yoginama-sandbox:latest .
docker compose up -d --no-build
"""))
    s.append(CondPageBreak(60 * mm))
    s.append(H2("4.2 Option B: a small cloud server with HTTPS (for remote clients)"))
    s.append(P("Any Linux VM with 2 vCPU and 2–4 GB RAM is enough (for example a basic droplet, Lightsail or e2-small). "
               "The steps below use Caddy, which obtains an HTTPS certificate automatically."))
    s += steps([
        "Point a DNS name at the server, for example <font name='Mono'>demo.example.com</font>.",
        "Install Docker: <font name='Mono'>curl -fsSL https://get.docker.com | sh</font>",
        "Copy the <font name='Mono'>yoginama</font> folder to the server (scp or git) and create <font name='Mono'>.env</font> as in section 3, with "
        "<font name='Mono'>PUBLIC_BASE_URL=\"https://demo.example.com\"</font> and <font name='Mono'>COOKIE_SECURE=\"true\"</font>.",
        "Start the app bound to localhost only: <font name='Mono'>PORT=127.0.0.1:3000 docker compose up -d --build</font>",
        "Install Caddy and use the two-line Caddyfile below, then <font name='Mono'>systemctl reload caddy</font>.",
        "Open <font name='Mono'>https://demo.example.com/api/health</font> and check it returns <font name='Mono'>\"status\":\"ok\"</font>.",
        "Allow only ports 80 and 443 in the firewall.",
    ])
    s.append(code("""
# /etc/caddy/Caddyfile
demo.example.com {
    reverse_proxy 127.0.0.1:3000
}
"""))
    s.append(note("The app reads the <font name='Mono'>X-Forwarded-Host</font> and <font name='Mono'>X-Forwarded-Proto</font> headers that Caddy and nginx send, "
                  "so demo links and sign-in redirects use your public address.", "info"))
    s.append(H2("4.3 Option C: local development without Docker"))
    s.append(code("""
cd yoginama
make setup        # npm ci, create the database, seed
make dev          # http://localhost:3000 with live reload
make test         # type check, copy lint, unit tests, Playwright journey
"""))
    s.append(H2("4.4 Verify the deployment"))
    s.append(table([
        ["Check", "How", "Expected"],
        ["Health", "<font name='Mono'>curl http://localhost:3000/api/health</font>", "<font name='Mono'>{\"status\":\"ok\",\"packages\":10,\"episodes\":92,\"readyEpisodes\":5}</font>"],
        ["Container", "<font name='Mono'>docker compose ps</font>", "yoginama-sandbox … (healthy)"],
        ["Client view", "Open <font name='Mono'>/d/prana-studio-demo</font>", "Purple Prana Studio branding, Demo banner, disclaimer"],
        ["Owner console", "Sign in at <font name='Mono'>/login</font> with OWNER_EMAIL", "Three workspaces listed"],
        ["Full test suite", "<font name='Mono'>make test</font> (needs Node locally)", "All unit and Playwright tests pass"],
    ], [0.18, 0.40, 0.42]))
    s.append(PageBreak())

    # ------------------------------------------------ 5 accounts
    s.append(H1("5. Accounts, links and what each client sees"))
    s.append(table([
        ["Workspace", "Colour", "Packages offered (free ones in bold)", "Member link", "Admin link"],
        ["Prana Studio (yoga studio)", "purple", "<b>Healthy Back</b>, Calm Mind, Deep Sleep, <b>Foundations</b>", "/d/prana-studio-demo", "/d/prana-studio-admin"],
        ["Sanjeevani Clinic (clinic)", "green", "<b>Healthy Back</b>, Deep Sleep, Heart and Pressure Balance, Sugar Balance, Joint Ease, <b>Foundations</b>", "/d/sanjeevani-clinic-demo", "/d/sanjeevani-clinic-admin"],
        ["Acme Wellbeing (corporate)", "blue", "<b>Healthy Back</b>, Calm Mind, Deep Sleep, Happy Gut, <b>Foundations</b>", "/d/acme-wellbeing-demo", "/d/acme-wellbeing-admin"],
    ], [0.20, 0.08, 0.36, 0.18, 0.18]))
    s.append(Spacer(1, 6))
    s.append(table([
        ["Account", "Email", "Password"],
        ["Owner (you)", "owner@yoginama.demo (OWNER_EMAIL)", "OWNER_PASSWORD (default yoginama-owner)"],
        ["Prana Studio admin / members", "admin@prana.demo; ravi@, meera@, kabir@prana.demo", "DEMO_PASSWORD (default yoginama-demo)"],
        ["Sanjeevani Clinic admin / members", "admin@sanjeevani.demo; lakshmi@, arjun@, fatima@sanjeevani.demo", "DEMO_PASSWORD"],
        ["Acme Wellbeing admin / members", "admin@acme.demo; sam@, neha@, tom@acme.demo", "DEMO_PASSWORD"],
    ], [0.28, 0.44, 0.28]))
    s.append(Spacer(1, 6))
    s += bullets([
        "<b>Demo links</b> (<font name='Mono'>/d/…</font>) sign a visitor straight in. Each visitor becomes their own guest account, "
        "so several people can open the same link at once without seeing each other's progress.",
        "Member links open the client experience; admin links open the workspace admin console.",
        "Links last 14 days (DEMO_LINK_DAYS) and can be extended from the owner console. An expired link shows a friendly page.",
        "A visitor of one workspace can never open another workspace; they get a Not found page.",
        "Prices are a sample ₹1,499 per package (shown as INR 1,499 in this guide), 30% off any bundle of three, and always labelled \"sample price\".",
    ])
    s.append(PageBreak())

    # ------------------------------------------------ 6 multi-client
    s.append(H1("6. Demo to multiple clients"))
    s.append(P("The model is simple: <b>one workspace per prospective client</b>. You create it a few minutes before the call, "
               "send or open its link during the call, read the feedback afterwards and reset it. All workspaces live in the same "
               "running sandbox and are fully separate."))
    s.append(H2("6.1 The lifecycle of one client"))
    s.append(table([
        ["When", "You do", "Where"],
        ["Before the call (2 min)", "Create the client's workspace: name, kind, colour, packages", "Owner console › Create a workspace for a client"],
        ["Before the call", "Copy the member link (and the admin link if they manage a team)", "Owner console › workspace card › Copy link"],
        ["During the call (10 min)", "Share your screen and follow the demo script, or send them the link", "Client's member link"],
        ["During the call", "Ask them to press Feedback before they leave", "Feedback button on every page"],
        ["After the call", "Read their feedback and activity", "Owner console › Feedback inbox, Activity"],
        ["After the call", "Reset their workspace (feedback and links are kept)", "Owner console › Reset workspace"],
        ["Later", "Extend the link if they want to keep trying it", "Owner console › Extend by"],
    ], [0.22, 0.45, 0.33]))
    s.append(H2("6.2 Create a workspace for a new client"))
    s += steps([
        "Sign in at <font name='Mono'>/login</font> with the owner account and open <font name='Mono'>/owner</font>.",
        "Under <b>Create a workspace for a client</b>, type the client name (for example <i>Lotus Physio</i>).",
        "Choose the <b>Kind</b>: Yoga studio, Clinic, Corporate wellness or Individual. It sets the welcome text and three sample members.",
        "Pick the <b>Brand colour</b> from their logo. If white text on it would be hard to read, the app darkens it automatically.",
        "Tick the <b>packages</b> to offer. The first ticked package and Foundations are free for every member.",
        "Press <b>Create workspace</b>. Two links appear: <b>Client demo</b> and <b>Client admin</b>. Copy them.",
    ])
    s.append(shot("10-owner-created.jpg", "The create form and the two links for a new client, Lotus Physio.", 0.8))
    s.append(two_shots("17-phone-new-client.jpg", "18-phone-home.jpg",
                       "The new client's link on a phone: their name and colour, the disclaimer, then their home page.", 100 * mm))
    s.append(PageBreak())

    s.append(H2("6.3 The ten-minute demo script"))
    s.append(P("This is the script from the specification. It is also the automated Playwright test, so it is known to work."))
    s.append(table([
        ["Minute", "You do", "The client sees"],
        ["0 – 1", "Open their demo link", "Their name and colours, the Demo banner, the disclaimer"],
        ["1 – 3", "Pathway Advisor: tick <i>Chronic low back pain</i> and <i>High blood pressure</i>", "Healthy Back, then Heart and Pressure Balance; a timed sequence with every step marked Keep"],
        ["3 – 4", "Tick <i>Pregnant</i>, then <i>Chest pain</i>", "Steps change to Modify or Skip with reasons; then the plan hides behind \"see a doctor first\". Untick both"],
        ["4 – 7", "Open Healthy Back, play Episode 2, jump to <i>Supine twist</i>, then <i>Child's pose</i>", "The teacher, soft narration, captions, chapters, the pose card"],
        ["7 – 8", "Go home", "Continue watching, progress bar, saved pathway"],
        ["8 – 9", "Open Poses and Free library", "36 poses; 69 free videos with search"],
        ["9 – 10", "Mock-buy Calm Mind; then open the admin link", "Package unlocks; engagement summary with no health data"],
    ], [0.11, 0.42, 0.47]))
    s.append(note("<b>Sanjeevani Clinic</b> does not offer Calm Mind: at minute 9 mock-buy Heart and Pressure Balance instead. "
                  "For a new workspace, mock-buy any package that is not free.", "warn"))
    s.append(H3("Lines worth saying out loud"))
    s += bullets([
        "\"Your answers never leave this device. Only the list of recommended packages is saved, and only if you press Save.\"",
        "\"A safety answer such as chest pain hides the plan until a doctor has cleared you.\"",
        "\"Checkout is a mock: there are no card fields and no payment is taken.\"",
        "\"Five episodes are fully produced; the others show an In production badge with their outline.\"",
        "\"Your admin view shows engagement only, never anyone's health information.\"",
    ])
    s.append(PageBreak())

    s.append(H3("Minute 0 – 1: the client's own space"))
    s.append(shot("01-welcome.jpg", "The demo link opens the client's branded welcome page with the Demo banner and the wellness disclaimer.", 0.9))
    s.append(shot("02-home-new.jpg", "After agreeing, the client lands on their home page.", 0.9))
    s.append(PageBreak())
    s.append(H3("Minute 1 – 4: the Pathway Advisor"))
    s.append(shot("03-advisor-keep.jpg", "Back pain plus high blood pressure: recommended packages, a phased plan and a timed sequence where every step is Keep.", 0.78))
    s.append(two_shots("04-advisor-modify.jpg", "05-advisor-stop.jpg",
                       "Left: ticking Pregnant turns steps into Modify or Skip, each with a reason. Right: Chest pain hides the plan behind \"see a doctor first\".", 58 * mm))
    s.append(PageBreak())
    s.append(H3("Minute 4 – 7: an episode"))
    s.append(shot("06-player-disclaimer.jpg", "Every episode starts with the disclaimer card.", 0.86))
    s.append(shot("07-player-chapter.jpg", "Chapter list with jump-to, captions on, and the pose card for the current chapter (Supine twist).", 0.86))
    s.append(PageBreak())
    s.append(H3("Minute 7 – 9: home, poses and the free library"))
    s.append(shot("08-home-continue.jpg", "Continue watching with a progress bar, and the saved pathway.", 0.86))
    s.append(two_shots("11-poses.jpg", "12-library.jpg", "Left: the 36-pose library. Right: the free video library with search and groups.", 58 * mm))
    s.append(PageBreak())
    s.append(H3("Minute 9 – 10: mock purchase and the admin view"))
    s.append(two_shots("13-checkout.jpg", "14-checkout-done.jpg", "Mock checkout with the sample price and the \"No payment is taken\" note; the package unlocks at once.", 58 * mm))
    s.append(shot("16-admin.jpg", "The workspace admin console: engagement, most played chapters and members. No health data.", 0.8))
    s.append(PageBreak())

    s.append(H2("6.4 After the call: feedback and reset"))
    s.append(two_shots("15-feedback.jpg", "19-owner-feedback.jpg",
                       "Left: the client's Feedback button (rating and comment). Right: the owner console's Feedback inbox.", 58 * mm))
    s += steps([
        "Open the owner console. The <b>Feedback inbox</b> shows each rating, comment, page and workspace.",
        "The <b>Activity</b> list (filter by workspace) shows joins, pages viewed, plays, completions and mock purchases.",
        "Press <b>Reset workspace</b> on the client's card. Sample members, progress, purchases and branding go back to the seed. "
        "Feedback and demo links are kept, so you can still read what they said and they can keep using their link.",
        "To reset everything at once: <b>Reset all workspaces</b>, or <font name='Mono'>make reset</font> in the terminal.",
    ])
    s.append(H2("6.5 Running many clients"))
    s += bullets([
        "<b>Back-to-back calls:</b> create each client's workspace in advance; they never see each other.",
        "<b>Same link, several people:</b> forward one member link to a client's whole team. Each person gets their own guest account.",
        "<b>Client admins:</b> send the admin link to the person who would run Yoginama for them. They can invite members, choose packages and set branding.",
        "<b>Leave-behind trials:</b> use <b>Extend by</b> to keep a link open for a week or two after the call; watch their Activity.",
        "<b>Clean slate:</b> reset after each call so the next viewer sees the seeded state; feedback history stays.",
        "<b>Before an important demo:</b> run <font name='Mono'>make test</font> (or at least open the health URL) and walk the script once.",
    ])
    s.append(shot("09-owner-console.jpg", "The owner console: every workspace with its links, members, packages, feedback count, expiry and actions.", 0.86))
    s.append(PageBreak())

    # ------------------------------------------------ 7 operations
    s.append(H1("7. Operating the sandbox"))
    s.append(table([
        ["Task", "Command"],
        ["Start or update after changes", "<font name='Mono'>make demo</font>"],
        ["Stop (data kept)", "<font name='Mono'>make demo-down</font>"],
        ["Logs", "<font name='Mono'>docker compose logs -f app</font>"],
        ["Reset every workspace", "<font name='Mono'>make reset</font>"],
        ["Back up the database", "<font name='Mono'>docker compose cp app:/app/data/yoginama.db ./backup-$(date +%F).db</font>"],
        ["Restore a backup", "<font name='Mono'>docker compose cp ./backup.db app:/app/data/yoginama.db &amp;&amp; docker compose restart app</font>"],
        ["Start completely fresh (deletes all data)", "<font name='Mono'>docker compose down -v &amp;&amp; make demo</font>"],
        ["Render a new episode", "<font name='Mono'>make voice-models</font> (once), then <font name='Mono'>make episode SLUG=calm-mind-05</font>"],
        ["Import episodes already in media/", "<font name='Mono'>make import</font>"],
    ], [0.36, 0.64]))
    s.append(H2("7.1 Adding episodes with the content studio"))
    s.append(P("Each episode is a short JSON script in <font name='Mono'>studio/scripts/</font>: chapters with a pose, a title, the Sanskrit "
               "name and the narration. The studio synthesises the narration (Kokoro voice <i>hf_alpha</i> at 0.82 speed), draws the "
               "illustrated plates from the pose art, adds a soft tanpura drone, and writes the video with chapter markers, captions, "
               "chapters, a poster and a timeline. <font name='Mono'>make episode SLUG=…</font> renders and imports it; the episode then shows as Ready."))
    s.append(shot("20-episode-frames.jpg", "Frames from three produced episodes: chapter title card with the Sanskrit name over the pose illustration.", 0.3))
    s.append(note("A person should watch every new episode end to end and confirm each pose is drawn correctly before it is shown to a client.", "warn"))
    s.append(PageBreak())

    # ------------------------------------------------ 8 rules
    s.append(H1("8. Product rules, privacy and security"))
    s.append(table([
        ["Rule", "How the sandbox enforces it"],
        ["Copy never says cure, treat, heal or reverse (outside the disclaimer)", "Copy lint runs in <font name='Mono'>make test</font> and in CI over pages, content, scripts, captions and docs"],
        ["Disclaimer before first use and at the start of every episode", "Consent page per workspace; disclaimer card in the player and the episode's welcome chapter"],
        ["Stop flags hide the plan until a doctor has cleared the person", "Advisor rules (unit tested); Playwright checks the plan is hidden"],
        ["Health answers stay in the browser", "The advisor runs client-side; every API accepts only strict schemas (unknown keys rejected); a unit test scans all API routes"],
        ["Demo banner on every page; no card or payment fields", "Banner in the root layout; mock checkout; Playwright checks for card inputs"],
        ["Workspaces are isolated", "Every member query is scoped by workspace; non-members get Not found"],
        ["Media only for signed-in, entitled users", "Videos served via /api/media with a session and entitlement check, with HTTP Range"],
    ], [0.42, 0.58]))
    s.append(Spacer(1, 6))
    s += bullets([
        "<b>Stored on the server:</b> names and emails of sample and guest accounts, consent time, progress, saved package lists (package ids only), mock purchases, feedback, page and play events.",
        "<b>Never stored:</b> conditions, safety answers or any card details.",
        "<b>Security:</b> passwords hashed with Argon2; signed HTTP-only session cookies; sign-in rate limiting; Content-Security-Policy, frame, referrer and permissions headers; pages marked noindex.",
        "<b>Before exposing it to the internet:</b> change SESSION_SECRET and OWNER_PASSWORD, use HTTPS with COOKIE_SECURE=true, and keep links short-lived.",
    ])

    # ------------------------------------------------ 9 limits
    s.append(H1("9. Known limitations and items for human review"))
    s += bullets([
        "<b>Five of 92 episodes are produced</b> (Healthy Back 2 and 3, Calm Mind 3 and 4, Deep Sleep 6). The rest show an <i>In production</i> badge with their outline.",
        "<b>Episodes are an illustrated edition:</b> still pose illustrations with a slow breathing zoom and narration, not frame-by-frame animation.",
        "<b>The narration voice</b> is the open-source Kokoro voice. Listen to the pilot and approve the tone, or swap in a recorded teacher (the voice sits behind one interface).",
        "<b>Pose art:</b> 35 illustrations come from the specification; the camel pose (Ustrasana) was drawn for this build and should be checked.",
        "<b>Evidence ratings</b> on the condition pages are approximate and should be reviewed by a qualified expert before any real use.",
        "<b>Free library thumbnails</b> come from YouTube; a video that has since been removed is marked \"May be unavailable\".",
        "<b>Email is simulated:</b> invitations appear in the owner console's Email outbox instead of being sent.",
        "<b>SQLite</b> is right for a sandbox with a handful of concurrent viewers, not for production scale.",
    ])

    # ------------------------------------------------ 10 troubleshooting
    s.append(CondPageBreak(70 * mm))
    s.append(H1("10. Troubleshooting"))
    s.append(table([
        ["Symptom", "Cause and fix"],
        ["<font name='Mono'>make demo</font> stops at \"Waiting for the app\"", "Read <font name='Mono'>docker compose logs app</font>. Most often .env is missing: <font name='Mono'>cp .env.example .env</font>."],
        ["Build fails: 429 Too Many Requests", "Docker Hub limit. Use <font name='Mono'>NODE_IMAGE=mirror.gcr.io/library/node:22-bookworm-slim make demo</font>."],
        ["Build fails: self-signed certificate", "A proxy inspects HTTPS. See section 4.1, \"Behind a corporate proxy\"."],
        ["Port 3000 already in use", "<font name='Mono'>PORT=3100 make demo</font> and open http://localhost:3100."],
        ["Demo link says it has expired", "Owner console: Extend by, or New member link."],
        ["Signed out straight after sign-in on HTTPS or HTTP", "COOKIE_SECURE must be true only when served over HTTPS."],
        ["Copied links show localhost", "Set PUBLIC_BASE_URL in .env and run <font name='Mono'>make demo</font> again."],
        ["Episode shows In production after rendering", "Run <font name='Mono'>make import</font>; it needs video.mp4 and timeline.json in media/episodes/&lt;slug&gt;/."],
        ["Need a clean start", "<font name='Mono'>docker compose down -v</font> deletes the database volume; then <font name='Mono'>make demo</font>."],
    ], [0.38, 0.62]))

    # ------------------------------------------------ appendix
    s.append(CondPageBreak(80 * mm))
    s.append(H1("Appendix: commands and routes"))
    s.append(table([
        ["Command", "What it does"],
        ["make setup", "Install, create the database, seed (local development)"],
        ["make dev", "Development server on port 3000"],
        ["make test", "Type check, copy lint, unit tests, Playwright demo journey (desktop and phone)"],
        ["make demo / make demo-down", "Start or stop with Docker Compose"],
        ["make reset", "Restore every workspace to its seeded state"],
        ["make episode SLUG=…", "Render one episode in the studio and import it"],
        ["make import", "Import produced episodes (marks them Ready)"],
        ["make voice-models", "Download the narration voice model (about 120 MB)"],
        ["make seed-json", "Regenerate seed/*.json from the specification appendices"],
    ], [0.32, 0.68]))
    s.append(Spacer(1, 6))
    s.append(table([
        ["Route", "Purpose"],
        ["/d/&lt;token&gt;", "Demo link: signs the visitor in to a workspace"],
        ["/w/&lt;slug&gt;", "Member home; also /advisor, /packages, /episodes/&lt;slug&gt;, /poses, /conditions, /library, /checkout/&lt;id&gt;"],
        ["/w/&lt;slug&gt;/admin", "Workspace admin console"],
        ["/owner", "Owner console (owner account only)"],
        ["/login, /expired, /legal", "Sign-in, expired link, disclaimer and privacy"],
        ["/api/health", "Health check used by Docker and monitoring"],
    ], [0.32, 0.68]))
    return s


def main():
    doc = Doc(OUT)
    doc.multiBuild(build())
    print("wrote", OUT)


if __name__ == "__main__":
    main()
