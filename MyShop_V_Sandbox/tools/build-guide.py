#!/usr/bin/env python3
"""Builds docs/MyShop-Sandbox-Deployment-and-Demo-Guide.pdf (reportlab + Pillow, DejaVu fonts).

Usage: python3 tools/build-guide.py [output.pdf]
Screenshots come from docs/screenshots (made by tests/e2e/walkthrough.cjs) and are downscaled to JPEG.
"""
import json
import os
import sys
import tempfile
from datetime import date

from PIL import Image
from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import cm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (Image as RLImage, KeepTogether, PageBreak, Paragraph, Preformatted,
                                SimpleDocTemplate, Spacer, Table, TableStyle)
from reportlab.platypus.tableofcontents import TableOfContents

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, "docs", "MyShop-Sandbox-Deployment-and-Demo-Guide.pdf")
SHOTS = os.path.join(ROOT, "docs", "screenshots")
FONT_DIR = "/usr/share/fonts/truetype/dejavu"

pdfmetrics.registerFont(TTFont("Sans", os.path.join(FONT_DIR, "DejaVuSans.ttf")))
pdfmetrics.registerFont(TTFont("Sans-Bold", os.path.join(FONT_DIR, "DejaVuSans-Bold.ttf")))
pdfmetrics.registerFont(TTFont("Mono", os.path.join(FONT_DIR, "DejaVuSansMono.ttf")))
pdfmetrics.registerFontFamily("Sans", normal="Sans", bold="Sans-Bold", italic="Sans", boldItalic="Sans-Bold")

BRAND = colors.HexColor("#0f766e")
INK = colors.HexColor("#1f2933")
MUTED = colors.HexColor("#5f6b7a")

S = {
    "title": ParagraphStyle("title", fontName="Sans-Bold", fontSize=26, leading=32, textColor=BRAND, spaceAfter=12),
    "sub": ParagraphStyle("sub", fontName="Sans", fontSize=13, leading=18, textColor=MUTED, spaceAfter=6),
    "h1": ParagraphStyle("h1", fontName="Sans-Bold", fontSize=17, leading=22, textColor=BRAND, spaceBefore=6, spaceAfter=8),
    "h2": ParagraphStyle("h2", fontName="Sans-Bold", fontSize=12.5, leading=16, textColor=INK, spaceBefore=10, spaceAfter=4),
    "body": ParagraphStyle("body", fontName="Sans", fontSize=9.5, leading=13.5, textColor=INK, spaceAfter=5),
    "small": ParagraphStyle("small", fontName="Sans", fontSize=8, leading=11, textColor=MUTED),
    "cell": ParagraphStyle("cell", fontName="Sans", fontSize=8.3, leading=11, textColor=INK),
    "cellb": ParagraphStyle("cellb", fontName="Sans-Bold", fontSize=8.3, leading=11, textColor=colors.white),
    "step": ParagraphStyle("step", fontName="Sans", fontSize=9.5, leading=13.5, textColor=INK, leftIndent=16, bulletIndent=0, spaceAfter=3),
    "code": ParagraphStyle("code", fontName="Mono", fontSize=7.8, leading=10.2, textColor=INK, backColor=colors.HexColor("#f2f4f7"),
                           borderPadding=5, leftIndent=4, rightIndent=4, spaceBefore=3, spaceAfter=8),
    "warn": ParagraphStyle("warn", fontName="Sans", fontSize=9, leading=12.5, textColor=colors.HexColor("#7a4b00"),
                           backColor=colors.HexColor("#fff4d6"), borderPadding=6, spaceBefore=4, spaceAfter=8),
    "caption": ParagraphStyle("caption", fontName="Sans", fontSize=8.3, leading=11, textColor=MUTED, alignment=TA_CENTER, spaceAfter=10),
    "toc1": ParagraphStyle("toc1", fontName="Sans", fontSize=10, leading=15, leftIndent=10),
}


def P(text, style="body"):
    return Paragraph(text, S[style])


def code(text):
    long = [l for l in text.strip("\n").splitlines() if len(l) > 100]
    if long:
        raise SystemExit(f"code line too long for the page (max 100 characters): {long[0]}")
    return Preformatted(text.strip("\n"), S["code"])


def steps(items):
    return [Paragraph(t, S["step"], bulletText=f"{i}.") for i, t in enumerate(items, 1)]


def bullets(items):
    return [Paragraph(t, S["step"], bulletText="•") for t in items]


def table(rows, widths, head=True):
    data = [[Paragraph(str(c), S["cellb" if head and r == 0 else "cell"]) for c in row] for r, row in enumerate(rows)]
    t = Table(data, colWidths=[w * cm for w in widths], repeatRows=1 if head else 0)
    style = [("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#d5dae1")),
             ("VALIGN", (0, 0), (-1, -1), "TOP"),
             ("TOPPADDING", (0, 0), (-1, -1), 3), ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
             ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f7f9fb")])]
    if head:
        style.append(("BACKGROUND", (0, 0), (-1, 0), BRAND))
    t.setStyle(TableStyle(style))
    return t


def warn(text):
    return Paragraph(text, S["warn"])


class Doc(SimpleDocTemplate):
    def afterFlowable(self, f):
        if isinstance(f, Paragraph) and f.style.name in ("h1",):
            self.notify("TOCEntry", (0, f.getPlainText(), self.page))


def on_page(canvas, doc):
    canvas.saveState()
    canvas.setFillColor(colors.HexColor("#ffd400"))
    canvas.rect(0, A4[1] - 0.45 * cm, A4[0], 0.45 * cm, stroke=0, fill=1)
    canvas.setFillColor(INK)
    canvas.setFont("Sans", 7)
    canvas.drawString(1.8 * cm, A4[1] - 0.32 * cm, "SANDBOX · test data only")
    canvas.setFillColor(MUTED)
    canvas.drawString(1.8 * cm, 1.1 * cm, "MyShop sandbox · deployment and demo guide")
    canvas.drawRightString(A4[0] - 1.8 * cm, 1.1 * cm, f"{doc.page}")
    canvas.restoreState()


tmp = tempfile.mkdtemp(prefix="guide-")


def shot(name, caption, width_cm=16.5):
    src = os.path.join(SHOTS, name)
    if not os.path.exists(src):
        return [P(f"(screenshot {name} missing: run tests/e2e/walkthrough.cjs)", "small")]
    im = Image.open(src).convert("RGB")
    im.thumbnail((1600, 1600))
    dst = os.path.join(tmp, name.replace(".png", ".jpg"))
    im.save(dst, "JPEG", quality=78, optimize=True)
    w = width_cm * cm
    h = w * im.size[1] / im.size[0]
    if h > 11 * cm:
        h = 11 * cm
        w = h * im.size[0] / im.size[1]
    img = RLImage(dst, width=w, height=h)
    img.hAlign = "CENTER"
    return [KeepTogether([img, Spacer(1, 3), P(caption, "caption")])]


notes = {}
steps_file = os.path.join(SHOTS, "steps.json")
if os.path.exists(steps_file):
    notes = {s["file"]: s["note"] for s in json.load(open(steps_file))}


def demo_shot(name):
    return shot(name, notes.get(name, name))


story = []

# ---------------------------------------------------------------- cover
story += [Spacer(1, 4 * cm), P("MyShop sandbox", "title"),
          P("Step-by-step configuration and deployment, and how to run demos for several clients", "sub"),
          Spacer(1, 0.6 * cm),
          P(f"Version 1.0.0-sandbox · {date.today():%d %B %Y}", "sub"),
          Spacer(1, 1.2 * cm),
          warn("<b>Everything in the sandbox is test data.</b> Payments use test cards, every SMS and e-mail goes to the "
               "Demo Inbox, deliveries and picking are simulated, and the shoppers are synthetic. "
               "Never enter real personal data or real card numbers."),
          Spacer(1, 0.6 * cm),
          P("Who this is for: the person who installs the sandbox (sections 2–6) and the people who present it to "
            "prospective clients (sections 7–10). Section 11 lists what has and has not been verified."),
          PageBreak()]

toc = TableOfContents()
toc.levelStyles = [S["toc1"]]
story += [P("Contents", "h1"), toc, PageBreak()]

# ---------------------------------------------------------------- 1 package
story += [P("1. What is in the package", "h1"),
          P("The zip file contains the full source code, a prebuilt release for Windows/IIS, the database migrations, "
            "the tests and this guide."),
          table([["Folder", "Contents"],
                 ["src/", "The .NET 10 application: Domain, Application, Infrastructure, Api, DbMigrator"],
                 ["database/migrations/", "23 forward-only SQL scripts (schema, row-level security, audit chain, views)"],
                 ["web/", "React + TypeScript single-page app: storefront, back office, partner portal, platform console"],
                 ["sandbox/docker-compose.yml, sandbox/.env.example", "Docker deployment: SQL Server 2022 with full-text search, migrator, API, optional Caddy TLS"],
                 ["sandbox/windows/install-sandbox.ps1", "Windows Server + IIS installer"],
                 ["sandbox/seed/", "MyShop.Seed command-line tool: create default shops, reset, create invite links"],
                 ["release/app/{api,migrator,seed}", "Prebuilt, framework-dependent binaries for the Windows install (web app included)"],
                 ["tests/", "xUnit tests, HTTP smoke test (Python), Playwright walkthrough that produced the screenshots"],
                 ["docs/", "This guide, the blueprint, ADRs, runbook, demo notes, dependency pins, screenshots"],
                 ["Dockerfile", "Multi-stage build: web app → .NET publish → runtime image"]],
                [5.4, 11.6]),
          P("The application is one modular monolith: one web process serves the API and the web app on one port. "
            "SQL Server holds all data; uploaded pictures (logos, delivery proof photos) are stored on disk."),
          P("Data model in one paragraph", "h2"),
          P("Every shop is a <i>tenant</i>. All tenant data is in one database, and SQL Server row-level security "
            "filters every query to the tenant in the session context, so one shop cannot read another shop's rows "
            "even if application code were wrong. Platform tables (the tenant list, demo-client registry, audit log) "
            "are read only by platform staff. The audit log and loyalty ledger are append-only and hash-chained.")]

# ---------------------------------------------------------------- 2 prerequisites
story += [P("2. Prerequisites", "h1"),
          P("Choose one of two ways to deploy. Docker is the tested path and the quickest.", "body"),
          table([["", "Option A: Docker (recommended)", "Option B: Windows Server + IIS"],
                 ["Server", "Linux or Windows host with Docker Engine 24+ and Docker Compose v2", "Windows Server 2022 or 2025"],
                 ["Size", "4 vCPU, 8 GB RAM, 40 GB disk", "4 vCPU, 16 GB RAM (SQL Server on the same VM), 60 GB disk"],
                 ["Database", "Included (SQL Server 2022 Developer container with full-text search)",
                  "SQL Server 2022 Developer or Express with Advanced Services (full-text search feature installed)"],
                 ["Runtime", "Included in the image", ".NET 10 Hosting Bundle (the script installs it)"],
                 ["Network", "Ports 8080 (HTTP) or 80/443 (TLS profile)", "Port 80/443 in IIS"],
                 ["First start", "≈ 5 minutes to build, ≈ 30 s to start and seed five shops", "≈ 15 minutes including IIS features"]],
                [2.6, 7.2, 7.2]),
          warn("SQL Server Developer edition is licensed for development, test and demonstration only. That is how the "
               "sandbox uses it (ADR-013). Do not run real trading on it."),
          P("For a public address you also need a DNS name pointing at the server (for example demo.yourcompany.com) "
            "so clients can open invite links and you can get a TLS certificate.")]

# ---------------------------------------------------------------- 3 docker
story += [PageBreak(), P("3. Deploy with Docker, step by step", "h1"),
          P("Step 1 · Unpack and enter the folder", "h2"),
          code("unzip MyShop_V_Sandbox.zip\ncd MyShop_V_Sandbox"),
          P("Step 2 · Create the configuration file", "h2"),
          code("cp sandbox/.env.example sandbox/.env"),
          P("Edit <b>sandbox/.env</b> and replace every CHANGE_ME value:"),
          table([["Setting", "What to put", "How to make one"],
                 ["SQL_SA_PASSWORD", "SQL Server administrator password (8+ chars, upper, lower, digit, symbol)", "Choose one; store it in your password manager"],
                 ["JWT_KEY", "Key that signs sign-in cookies, 32+ random characters", "openssl rand -base64 48"],
                 ["PLATFORM_TOTP_SECRET", "Authenticator secret for the platform staff accounts (Base32)",
                  "python3 -c \"import base64,os;print(base64.b32encode(os.urandom(20)).decode())\""],
                 ["PLATFORM_PASSWORD", "Password for operator@, trust@ and analyst@platform.myshop.test", "Choose one, 12+ characters"],
                 ["PUBLIC_BASE_URL", "Address clients will type; invite links are built from it", "http://<server>:8080 or https://<dns name>"],
                 ["PLATFORM_ALLOWED_CIDRS", "Networks allowed to open the platform console", "Your office / VPN ranges, comma-separated"],
                 ["HTTP_PORT, SQL_PORT", "Host ports (SQL is bound to 127.0.0.1 only)", "Defaults 8080 and 1433"]],
                [4.0, 6.6, 6.4]),
          P("Add the PLATFORM_TOTP_SECRET to an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password …) "
            "as a manual entry named “MyShop platform”. You need its 6-digit code to sign in to the platform console."),
          P("Step 3 · Build and start", "h2"),
          code("docker compose -f sandbox/docker-compose.yml --env-file sandbox/.env up -d --build"),
          P("What happens, in order:"),
          *steps(["<b>sqlserver</b> starts (an image with SQL Server 2022 and the full-text search package) and waits until it answers.",
                  "<b>migrator</b> creates the MyShop database and applies all migrations, then exits with code 0.",
                  "<b>api</b> starts, creates the three platform staff accounts, and seeds the five default demo shops "
                  "(demo-paris, demo-berlin, demo-austin, demo-dubai, demo-pune). /health/ready answers 503 “seeding” "
                  "until that is finished (about 20–30 seconds)."]),
          P("Step 4 · Check it is healthy", "h2"),
          code("docker compose -f sandbox/docker-compose.yml --env-file sandbox/.env ps\ncurl -fsS http://localhost:8080/health/ready"),
          P("All three services should show <i>healthy</i> (the migrator shows <i>exited (0)</i>), and the curl prints "
            "{\"status\":\"ready\", …}. In testing, a start from empty volumes was healthy after 26 seconds once the images were built."),
          P("Step 5 · Sign in to the platform console", "h2"),
          *steps(["Open <b>http://&lt;server&gt;:8080/platform</b>.",
                  "E-mail <b>operator@platform.myshop.test</b>, password = PLATFORM_PASSWORD.",
                  "Enter the 6-digit code from your authenticator.",
                  "You see the client list with the five default shops (screenshot in section 7)."]),
          P("Step 6 · Optional: run the smoke test", "h2"),
          P("From any machine with Python 3 (no extra packages needed). It checks 50 things across sign-in, catalogue, "
            "ordering, payments, loyalty, Pulse, sourcing, isolation and reset."),
          code("python3 tests/smoke/smoke.py http://<server>:8080 \\\n  operator@platform.myshop.test '<PLATFORM_PASSWORD>' <PLATFORM_TOTP_SECRET>"),
          P("Stop, start, update", "h2"),
          code("# stop (keeps data)\ndocker compose -f sandbox/docker-compose.yml --env-file sandbox/.env stop\n"
               "# start again\ndocker compose -f sandbox/docker-compose.yml --env-file sandbox/.env up -d\n"
               "# remove everything including the database (cannot be undone)\n"
               "docker compose -f sandbox/docker-compose.yml --env-file sandbox/.env down -v"),
          ]

# ---------------------------------------------------------------- 4 TLS
story += [P("4. Public address and HTTPS (Docker)", "h1"),
          P("For demos to external clients use HTTPS. The compose file has an optional Caddy profile that gets and "
            "renews a Let's Encrypt certificate automatically."),
          *steps(["Create a DNS A record, e.g. <b>demo.yourcompany.com</b>, pointing at the server's public IP.",
                  "Open ports 80 and 443 to the internet (Let's Encrypt validates on port 80). Keep 8080 and 1433 closed.",
                  "In sandbox/.env set PUBLIC_HOST=demo.yourcompany.com, PUBLIC_BASE_URL=https://demo.yourcompany.com and "
                  "TRUST_FORWARDED_HEADERS=true.",
                  "Start with the TLS profile:"]),
          code("docker compose -f sandbox/docker-compose.yml --env-file sandbox/.env --profile tls up -d"),
          Paragraph("Open https://demo.yourcompany.com/health/ready, then /platform.", S["step"], bulletText="5."),
          warn("<b>Platform console access.</b> /platform only answers to addresses in PLATFORM_ALLOWED_CIDRS. "
               "Requests made from the Docker host itself arrive from the Docker gateway (inside 172.16.0.0/12), which is why "
               "that range is in the default list. With the TLS profile and TRUST_FORWARDED_HEADERS=true the real client "
               "address is used, so list only your office or VPN ranges. Clients never need the platform console: they use "
               "invite links, which work from anywhere.")]

# ---------------------------------------------------------------- 5 windows
story += [PageBreak(), P("5. Deploy on Windows Server + IIS, step by step", "h1"),
          warn("<b>Not yet run on Windows.</b> The PowerShell installer was written and reviewed but could not be "
               "executed in the build environment (Linux). Rehearse it on a test VM before a client-facing deployment. "
               "The same binaries were run and tested on Linux."),
          P("Step 1 · Install SQL Server", "h2"),
          *steps(["Install SQL Server 2022 Developer (or Express with Advanced Services). In <i>Feature Selection</i> tick "
                  "<b>Database Engine Services</b> and <b>Full-Text and Semantic Extractions for Search</b>.",
                  "Use Mixed Mode or Windows authentication. Note the connection string, for example "
                  "<font name='Mono'>Server=localhost;Database=MyShop;Trusted_Connection=True;TrustServerCertificate=True</font>.",
                  "If the app pool identity will connect with Windows authentication, grant "
                  "<font name='Mono'>IIS APPPOOL\\MyShopSandbox</font> the db_owner role after step 3."]),
          P("Step 2 · Copy the package", "h2"),
          P("Copy the unzipped folder to the server, e.g. C:\\Install\\MyShop_V_Sandbox. The installer uses release\\app."),
          P("Step 3 · Run the installer (PowerShell as Administrator)", "h2"),
          code("cd C:\\Install\\MyShop_V_Sandbox\\sandbox\\windows\n"
               "Set-ExecutionPolicy -Scope Process Bypass\n"
               "$cs = 'Server=localhost;Database=MyShop;Trusted_Connection=True;TrustServerCertificate=True'\n"
               ".\\install-sandbox.ps1 `\n"
               "  -SqlConnectionString $cs `\n"
               "  -PublicBaseUrl 'https://demo.yourcompany.com' `\n"
               "  -HostName 'demo.yourcompany.com' `\n"
               "  -PlatformAllowedCidrs '203.0.113.0/24,10.0.0.0/8'"),
          P("It asks for the platform password, then:"),
          *steps(["Enables the IIS features it needs (static content, compression, request filtering, application initialization).",
                  "Downloads the .NET 10 Hosting Bundle, checks its signature and installs it (skip with -SkipHostingBundle).",
                  "Connects to SQL Server and checks the version and that full-text search is installed.",
                  "Copies api, migrator and seed to C:\\MyShop, generates a JWT key and a platform TOTP secret into "
                  "C:\\MyShop\\secrets.json (readable by administrators only) and writes web.config.",
                  "Runs the migrator.",
                  "Creates the IIS site and an app pool that is always running (no idle shutdown, preload on), so the "
                  "background simulators keep working.",
                  "Waits for /health/ready and prints the address, the platform e-mail and the TOTP secret to add to your authenticator."]),
          P("Step 4 · HTTPS in IIS", "h2"),
          *steps(["Import your certificate (PFX) into <i>Local Computer › Personal</i>, or use win-acme for Let's Encrypt.",
                  "IIS Manager › Sites › MyShopSandbox › Bindings › Add › https, port 443, host name, select the certificate.",
                  "Remove the http binding or keep it only for redirects. Close RDP to the internet; use a VPN or a jump host."]),
          P("Step 5 · Check", "h2"),
          P("Open https://demo.yourcompany.com/health/ready, then /platform, and run the smoke test from section 3 step 6.")]

# ---------------------------------------------------------------- 6 config
story += [P("6. Configuration reference", "h1"),
          P("Settings come from appsettings.json and can be overridden with environment variables (double underscore "
            "for nesting, e.g. Sandbox__InviteDays). Docker passes them from .env; IIS from web.config."),
          table([["Setting", "Default", "Meaning"],
                 ["Sandbox__Enabled", "true in the package", "Turns on demo features (persona switcher, Demo Inbox, test cards, reset). "
                  "The API refuses to start with it on in the Production environment."],
                 ["Sandbox__PublicBaseUrl", "http://localhost:8080", "Used to build invite links"],
                 ["Sandbox__PlatformAllowedCidrs", "private ranges", "Networks that may open /platform"],
                 ["Sandbox__InviteDays", "14", "Default lifetime of an invite link"],
                 ["Sandbox__DeleteAfterSuspendDays", "30", "Expired demos are suspended, then deleted after this many days"],
                 ["Sandbox__SeedDefaultTenants", "true", "Create the five default shops on first start"],
                 ["Sandbox__SyntheticShoppers", "2000", "Synthetic shoppers per shop"],
                 ["Sandbox__PickSimulatorSeconds / CourierSimulatorSeconds", "25 / 30", "How fast the pick and courier simulators move orders"],
                 ["Sandbox__PlatformPassword", "(required)", "Password of the three platform accounts, applied at start"],
                 ["Auth__PlatformTotpSecret", "(required)", "Base32 authenticator secret of the platform accounts"],
                 ["Jwt__Key", "(required)", "Signing key for sign-in cookies, 32+ characters"],
                 ["ConnectionStrings__MyShop", "(required)", "SQL Server connection string"],
                 ["Storage__Root", "/data/files", "Folder for uploaded logos and proof photos"],
                 ["Proxy__TrustForwardedHeaders", "false", "Set true only behind your own reverse proxy (Caddy, IIS ARR)"]],
                [5.6, 3.2, 8.2])]

# ---------------------------------------------------------------- 7 multiple clients
story += [PageBreak(), P("7. Managing demos for several clients", "h1"),
          P("Each prospective client gets <b>their own shop</b> (tenant): own name, colour, logo, market, language, "
            "currency, catalogue prices, shoppers, orders, staff passwords and invite links. Shops cannot see each other's data "
            "(row-level security in the database; tested). You manage all of them from the platform console."),
          *shot("01-platform-clients.png", notes.get("01-platform-clients.png", "")),
          P("7.1 Create a demo shop for a new client (under a minute)", "h2"),
          *steps(["Platform console › <b>New demo client</b>.",
                  "Code (lower case, e.g. <i>acme-lyon</i>; used in the address /t/acme-lyon), display name, market template "
                  "(parapharmacy France or Germany, wellness US, beauty UAE, general retail India), brand colour, optional logo, "
                  "expiry date.",
                  "Create. The shop is seeded in a few seconds with products, stores, 2,000 synthetic shoppers, 90 days of orders, "
                  "Pulse campaigns, sourcing rounds and partners.",
                  "An <b>invite link</b> is shown once. Copy it and send it to your client contact."]),
          *shot("03-platform-new-client.png", notes.get("03-platform-new-client.png", "")),
          P("7.2 Invite links", "h2"),
          *bullets(["An invite link signs the viewer in to <b>that shop only</b> as a presenter who can switch personas. "
                    "It does not give access to the platform console or any other shop.",
                    "Each link has a label, a start persona (e.g. owner or everyday buyer) and an expiry (default 14 days). "
                    "Create several links per shop, e.g. one per person, and revoke one without affecting the others.",
                    "From the command line: <font name='Mono'>MyShop.Seed invite acme-lyon owner 7</font>."]),
          *shot("02-platform-invite.png", notes.get("02-platform-invite.png", "")),
          P("7.3 Lifecycle actions (client's Manage panel)", "h2"),
          table([["Action", "Effect", "Notes"],
                 ["Reset demo data", "Restores the shop to its seeded state", "3–4 seconds; other shops are not touched (tested)"],
                 ["Suspend / Resume", "Shop answers 423 “suspended” to everyone but platform staff", "Use between meetings"],
                 ["Extend expiry", "Pushes the expiry date out", "Expired shops are suspended automatically"],
                 ["Delete", "Removes the shop and all its data", "Needs an authenticator step-up; cannot be undone"],
                 ["Persona shortcuts", "Opens the shop as any persona in a new tab", "For your own preparation"],
                 ["Credentials", "Staff password and authenticator secret for that shop", "Only needed to sign in by hand"]],
                [3.6, 6.6, 6.8]),
          P("7.4 Running several demos at the same time", "h2"),
          *bullets(["Give every client their own shop. Do not reuse one shop for two clients: they would see each other's experiments.",
                    "Two presenters can use the same shop at once; each has their own session and persona.",
                    "Before each meeting: reset the shop, check the ribbon shows the right name, create a fresh invite.",
                    "After the engagement: revoke the invite links and suspend or delete the shop.",
                    "The five default shops are yours for internal rehearsals and for showing other markets (e.g. the Arabic RTL shop)."]),
          P("7.5 Usage and audit", "h2"),
          P("Platform console › <b>Usage</b> shows which pages each client's viewers opened and when; <b>Audit</b> shows "
            "every change (hash-chained, verifiable); <b>Trust</b> shows fraud flags and suppressed votes.")]

# ---------------------------------------------------------------- 8 demo script
story += [PageBreak(), P("8. The 25-minute demo, step by step", "h1"),
          P("This script follows the same path as the automated walkthrough (tests/e2e/walkthrough.cjs), which ran green "
            "and produced the screenshots below. Reset the shop before you start."),
          table([["Min", "Persona", "Show"],
                 ["0–2", "Operator", "Client list; create an invite"],
                 ["2–4", "Client via invite", "Welcome page, credentials, Start the demo, yellow ribbon"],
                 ["4–9", "Everyday buyer", "Home, search with facets, product page, cart, checkout with 3-D Secure, order tracking"],
                 ["9–11", "Everyday buyer", "Pulse vote, rewards"],
                 ["11–14", "Owner", "KPIs; configuration publish with step-up"],
                 ["14–18", "Category manager", "Pulse board; sealed-bid sourcing, ranking, award"],
                 ["18–20", "Warehouse / store", "Pick and pack; click and collect"],
                 ["20–22", "Supplier, rider, brand", "Sealed bid; proof-of-delivery; aggregated brand insights"],
                 ["22–24", "Second shop", "Dubai in Arabic, right-to-left, AED"],
                 ["24–25", "Presenter", "Demo Inbox; reset"]],
                [1.6, 4.2, 11.2]),
          P("How to switch persona", "h2"),
          P("Use the <b>persona</b> drop-down in the yellow ribbon at the top of every page. It opens the right app "
            "(storefront, back office or partner portal) for that persona. The language drop-down sits next to it."),
          ]

script = [
    ("04-invite.png", "Open the invite link (or a persona shortcut). Explain the ribbon: everything is test data. Click <b>Start the demo</b>."),
    ("05-store-home.png", "Everyday buyer, storefront in the shop's language. Point out reorder reminders, the Pulse card and the “Sponsored” labels."),
    ("06-store-search.png", "Search “cream”. Use the brand / price facets. Sponsored results are always labelled."),
    ("07-store-product.png", "Open a product: stock in each store, ratings by element (texture, scent …), marketplace offers, group buy."),
    ("08-store-checkout.png", "Add to cart, check out. Choose delivery or click and collect. Card <b>4000 0000 0000 3220</b> triggers 3-D Secure."),
    ("09-store-3ds.png", "Approve the simulated 3-D Secure challenge."),
    ("10-store-order.png", "Order page: the timeline moves on its own as the pick and courier simulators work (every few seconds)."),
    ("11-store-pulse.png", "Pulse: “Would you buy this at this price?” One vote per shopper, fraud rules apply."),
    ("12-store-rewards.png", "Rewards: points, tier progress, brand-funded bonus, the append-only ledger."),
    ("13-admin-kpis.png", "Switch to <b>Owner</b>. Dashboard KPIs over the 90 days of seeded orders."),
    ("14-admin-stepup.png", "Configuration › edit › Publish asks for an authenticator code (step-up). Click <b>Fill demo code</b>."),
    ("15-admin-pulse-board.png", "Switch to <b>Category manager</b>. Pulse board: committed buyers per district; five combinations pass the 500 threshold."),
    ("16-admin-sourcing.png", "Sourcing: sealed bids are hidden until the round closes; ranking explains each score; award creates a purchase order."),
    ("17-admin-picks.png", "Switch to <b>Warehouse</b>: pick list on a tablet layout; Picked → Packed → Ready. Store staff hand over click-and-collect orders with the code."),
    ("18-partner-supplier.png", "Switch to <b>Supplier</b>: submit a sealed bid; the supplier never sees competitors' bids."),
    ("19-partner-rider.png", "Switch to <b>Delivery rider</b>: picked up → out for delivery → delivered with a proof photo."),
    ("20-partner-brand.png", "Switch to <b>Brand advertiser</b>: campaign results are aggregated; groups under 20 are suppressed."),
    ("21-inbox.png", "Demo Inbox: every SMS and e-mail the shop sent (order confirmations, one-time codes)."),
    ("22-store-dubai-rtl.png", "Open demo-dubai: Arabic, right-to-left, AED prices — a separate shop with separate data. Finish with <b>Reset demo</b> in the ribbon."),
]
for i, (f, txt) in enumerate(script, 1):
    story += [P(f"Step {i}", "h2"), P(txt)] + demo_shot(f)

# ---------------------------------------------------------------- 9 personas
story += [PageBreak(), P("9. Personas, test cards and what is simulated", "h1"),
          P("Personas", "h2"),
          table([["Persona", "Group", "Role", "Opens"],
                 ["Everyday buyer", "Shopper", "shopper", "Storefront"],
                 ["Loyal member (Gold)", "Shopper", "shopper", "Storefront"],
                 ["Parent or caregiver", "Shopper", "shopper (family profile)", "Storefront"],
                 ["Guest", "Shopper", "anonymous", "Storefront"],
                 ["Community reviewer", "Shopper", "shopper (reviewer badge)", "Storefront"],
                 ["Owner", "Shop team", "tenant.owner", "Back office"],
                 ["Super admin", "Shop team", "tenant.admin", "Back office"],
                 ["Category manager", "Shop team", "tenant.category", "Back office"],
                 ["Store and pickup staff", "Shop team", "tenant.store", "Back office (tablet)"],
                 ["Warehouse staff", "Shop team", "tenant.warehouse", "Back office (tablet)"],
                 ["Customer care", "Shop team", "tenant.care", "Back office"],
                 ["Finance", "Shop team", "tenant.finance", "Back office"],
                 ["Supplier", "Partner", "partner.supplier", "Partner portal"],
                 ["Brand advertiser", "Partner", "partner.brand", "Partner portal"],
                 ["Delivery rider", "Partner", "partner.rider", "Partner portal (mobile)"],
                 ["In-store beauty advisor", "Partner", "partner.advisor", "Partner portal"],
                 ["Platform operator", "Platform", "platform.superadmin", "Platform console"],
                 ["Trust and compliance officer", "Platform", "platform.trust", "Platform console"],
                 ["Data analyst", "Platform", "platform.analyst", "Platform console"]],
                [4.6, 2.8, 4.8, 4.8]),
          P("Platform personas sign in at /platform with the platform password and authenticator. Shop personas are reached "
            "through the persona switcher after an invite, or by signing in by hand with the staff e-mail, the shop's staff "
            "password and its authenticator code (shown on the invite page and in the client's Credentials panel). "
            "Shoppers can also sign in with a one-time code; in the sandbox the code is shown on screen and in the Demo Inbox."),
          P("Test cards (FakePsp)", "h2"),
          table([["Card number", "Result"],
                 ["4242 4242 4242 4242", "Approved"],
                 ["4000 0000 0000 3220", "3-D Secure challenge, then approved or declined by your choice"],
                 ["4000 0000 0000 0002", "Declined"],
                 ["4000 0000 0000 9995", "Insufficient funds"],
                 ["Any other valid (Luhn) number", "Approved"]],
                [6, 11]),
          P("Any future expiry date and any 3-digit CVC. Wallet payments always approve; buy-now-pay-later declines above "
            "1,000 in the shop currency; cash on delivery and pay at pickup need no card."),
          P("Real or simulated", "h2"),
          table([["Real (runs exactly as in production code)", "Simulated in the sandbox"],
                 ["Database, row-level security, audit chain, loyalty ledger", "Card payments (FakePsp test cards)"],
                 ["Pricing, promotions, loyalty rules and tiers, returns policy", "SMS and e-mail (Demo Inbox)"],
                 ["Search (SQL Server full-text), facets, sponsored labelling", "Picking progress and couriers (timed simulators)"],
                 ["Pulse fraud rules and thresholds, sealed-bid sourcing and ranking", "AI suggestions (rules-based, labelled “simulated”)"],
                 ["Sign-in, roles, step-up authentication, CSRF and security headers", "Shoppers, orders and reviews (synthetic seed data)"]],
                [8.5, 8.5]),
          P("Products: 351 real cosmetics from Open Beauty Facts (ODbL; attribution shown in the footer) plus synthetic "
            "products to fill the catalogue. Shopper names, phone numbers (+999…) and e-mails (*.test) are invented.")]

# ---------------------------------------------------------------- 10 operations
story += [PageBreak(), P("10. Everyday operations", "h1"),
          P("Reset every shop at once", "h2"),
          code("docker exec myshop-sandbox-api-1 dotnet /app/seed/MyShop.Seed.dll reset all"),
          P("On Windows: <font name='Mono'>$env:ConnectionStrings__MyShop='&lt;cs&gt;'; dotnet C:\\MyShop\\seed\\MyShop.Seed.dll reset all</font>"),
          P("Other seed tool commands", "h2"),
          code("MyShop.Seed list                          # shops with status and expiry\n"
               "MyShop.Seed tenants                       # create the default shops if missing\n"
               "MyShop.Seed reset demo-paris              # reset one shop\n"
               "MyShop.Seed invite demo-paris owner 7     # new 7-day invite starting as owner"),
          P("Back up and restore", "h2"),
          code("docker exec myshop-sandbox-sqlserver-1 /opt/mssql-tools18/bin/sqlcmd -C -S localhost \\\n"
               "  -U sa -P \"$SQL_SA_PASSWORD\" \\\n"
               "  -Q \"BACKUP DATABASE MyShop TO DISK='/var/opt/mssql/data/MyShop.bak' WITH INIT, COMPRESSION\"\n"
               "docker cp myshop-sandbox-sqlserver-1:/var/opt/mssql/data/MyShop.bak ./backups/"),
          P("Restore: stop the api service, copy the file back, run RESTORE DATABASE MyShop FROM DISK=… WITH REPLACE, start "
            "the api. Back up the <i>files</i> volume too (logos and photos). The full runbook is docs/sandbox/runbook.md."),
          P("Troubleshooting", "h2"),
          table([["Symptom", "Cause and fix"],
                 ["/health/ready returns 503 “seeding”", "First start is still seeding the five shops; wait 30 seconds"],
                 ["api keeps restarting", "docker compose logs api — usually a missing JWT_KEY, PLATFORM_PASSWORD or TOTP secret"],
                 ["migrator exited with a non-zero code", "SQL password does not meet the complexity rules, or SQL not healthy yet; fix .env and run up -d again"],
                 ["“Access denied” on /platform", "Your address is not in PLATFORM_ALLOWED_CIDRS"],
                 ["Authenticator code refused", "Server or phone clock is off; both must be within 30 seconds"],
                 ["A shop shows “suspended” (423)", "Expired or suspended: Platform › Manage › Resume or Extend"],
                 ["Invite link says expired or used", "Create a new one in Manage › Invites"],
                 ["Orders do not move", "Background simulators stopped: restart the api (IIS: app pool must be AlwaysRunning)"],
                 ["Search finds nothing", "Full-text search not installed in SQL Server (Windows); install the feature and rerun the migrator"],
                 ["Data messed up after experiments", "Reset the shop (3–4 seconds)"]],
                [5.6, 11.4])]

# ---------------------------------------------------------------- 11 verification
story += [PageBreak(), P("11. What was verified, and known gaps", "h1"),
          P("Tests run while building this package", "h2"),
          table([["Check", "Result"],
                 ["dotnet build (warnings are errors)", "0 warnings, 0 errors"],
                 ["xUnit tests (domain + database with MYSHOP_TEST_DB)", "44 of 44 passed"],
                 ["HTTP smoke test (50 checks)", "50 of 50 passed, several runs, against Paris, Berlin and Austin"],
                 ["Playwright walkthrough (the demo script)", "Passed: 22 screens, no server errors, no page errors"],
                 ["Docker compose from empty volumes", "Healthy in 26 s after image build; smoke 50/50; full-text search on"],
                 ["Reset one shop", "3–4 seconds; another shop's data checked unchanged (test)"],
                 ["Row-level security", "Tested on all 45 tenant tables; cross-tenant insert blocked; sealed bids hidden; audit and ledger append-only"],
                 ["Seed shape", "5 Pulse combinations ≥ 500 per shop; tier mix ≈ 1,060 Member / 110–135 Silver / 33–46 Gold"]],
                [7, 10]),
          P("Blueprint acceptance checklist (Appendix D)", "h2"),
          table([["Item", "Status"],
                 ["All phases S0–S14 merged, gates G1–G9 recorded", "Partly: functionality present in one package; gates not formally recorded"],
                 [".NET 10 LTS, no banned packages, dependency audit clean", "Yes: .NET 10; banned list enforced in the build; NuGet audit on"],
                 ["Five default tenants; new client in under 5 minutes", "Yes: seconds"],
                 ["Per-tenant reset under 60 s, isolation proven by test", "Yes: 3–4 s; ResetTests"],
                 ["All 19 personas sign in; role matrix 100 %", "Personas switchable and smoke-tested; full role matrix not automated"],
                 ["RLS tests cover every tenant-owned table", "Yes, with 7 listed exceptions (platform/identity tables, reasons in tests)"],
                 ["ZAP baseline 0 high; secrets scan clean", "Not run"],
                 ["k6 50 users / 10 tenants / 20 min, p95 < 300 ms", "Not run"],
                 ["Storefront LCP < 1 s; axe 0 serious; Arabic RTL", "RTL verified (screenshot 22); LCP and axe not measured"],
                 ["Sandbox ribbon and simulated labels; no real personal data", "Yes"],
                 ["Windows VM installed by script; backup/restore tested; RDP closed", "Not done: script untested on Windows; backup steps documented, not tested"],
                 ["Demo script rehearsed twice end to end", "Automated walkthrough passed repeatedly; human rehearsal still to do"],
                 ["Licensing ADRs (SQL Server edition, open data)", "Yes: ADR-012, ADR-013"]],
                [8.3, 8.7]),
          P("Deliberate simplifications (ADR-014)", "h2"),
          *bullets(["The R1 repository was not available, so its baseline was recreated as migrations S01–S04.",
                    "Sign-in uses the app's own signed cookies (HS256) instead of OpenIddict; no passkeys.",
                    "One web app for all four areas; shops are addressed by path (/t/&lt;code&gt;) rather than sub-domain.",
                    "AI features are rules-based and labelled as simulated.",
                    "Back office and partner portal are in English; the storefront has five languages.",
                    "Security scan, load test, accessibility scan and test coverage were not run or measured.",
                    "The Dockerfile's web build stage could not be run here (registry rate limit); the same steps ran outside Docker "
                    "and the resulting image was built and tested."]),
          P("Before showing it to an external client", "h2"),
          *steps(["Rehearse the Windows install (if you use IIS) on a test VM.",
                  "Run an OWASP ZAP baseline scan and fix any high findings.",
                  "Rehearse the 25-minute script twice yourselves.",
                  "Replace every default secret; restrict PLATFORM_ALLOWED_CIDRS; close RDP/SSH to the internet.",
                  "Test a backup and a restore."])]


doc = Doc(OUT, pagesize=A4, leftMargin=1.8 * cm, rightMargin=1.8 * cm, topMargin=1.6 * cm, bottomMargin=1.8 * cm,
          title="MyShop sandbox: deployment and demo guide", author="MyShop sandbox team")
doc.multiBuild(story, onFirstPage=on_page, onLaterPages=on_page)
print("wrote", OUT, os.path.getsize(OUT) // 1024, "KB")
