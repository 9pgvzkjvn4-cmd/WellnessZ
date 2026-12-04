# SmartTaxOnInvestment: demo pack

A persona-based investment tax calculator, portfolio manager and policy research tool built on the
**Global & Local Investor Policy Report (December 2026)**. It answers one question for any investor persona:

> **For every $1 I invest, and the year I exit, how much goes to tax, and what is it worth in today's money?**

![Calculator](docs/screenshots/01-calculator.png)

## Open the demo

Double-click `SmartTaxOnInvestment.html`. It is one self-contained file: no install, no server, no account.
It works offline; with a connection it also loads the Schibsted Grotesk web font.

## What the user picks

| Input | Options |
|---|---|
| Citizenship | 35 countries from the report plus a generic framework |
| Country of residence (tax home) | same list |
| Market to invest in | same list, with one-click *Home market* and *Citizenship market* |
| Residency status | derived automatically (report Part C.1): resident citizen, non-resident citizen / expat, foreign investor, foreign resident |
| Investor category | Individual, Joint / family, Retirement wrapper (tax-free or tax-deferred), Trust / company, Tax-exempt (Part C.4) |
| Income bracket | Lower / Middle / Top, for countries whose rates depend on income |
| Risk profile | Conservative / Moderate / Aggressive (Part C.2) |
| Asset class | the report's 10 asset classes (Part B) |
| Exit period | 1 to 30 years; horizon category is derived (Part C.3) |
| Treaty relief | on or off (W-8BEN / Tax Residency Certificate) |

## What it shows

| Tab | Purpose |
|---|---|
| **Calculator** | Headline "X¢ of every $1 goes to tax", a bar of where $1 ends up (kept in today's money, lost to inflation, home tax, source tax, other), eight indicators (tax per $1, effective rate on the gain, net value, real value, tax drag, money depreciation factor, currency drift, tax-efficiency grade A–E), the value-by-exit-year timeline, a line-by-line *contract note*, and feasibility flags. |
| **Timeline** | Tax as % of $1 and effective rate by exit year (shows when long-term rates start), money depreciation curve, year-by-year table. |
| **Compare options** | The same persona in all 36 markets, ranked by real value kept, least tax or lowest effective rate; then all asset classes in the chosen market. Click a row to switch. |
| **Portfolio manager** | Holdings across asset classes and markets with weights and an amount; one-click model allocation from the report's Part C.3 ranges; range check; save in the browser; copy CSV; download or import JSON. |
| **Research** | Search across all 36 country chapters; a persona playbook (rules, process, home tax, market access, capital controls, category, horizon, asset guide); full chapter cards; three-country side-by-side; asset guides; cross-border mechanics; investment process and fraud red flags. |
| **Assumptions** | Editable real returns, inflation and currency drift; a JSON editor for any country's tax table; the method; official sources. Everything persists in the browser. |

## Suggested 5-minute demo script

1. **Default persona** (Indian NRI living in Dubai, Indian shares, 10 years): India taxes the gain at source, the UAE adds nothing. Point at the bar and the contract note.
2. Drag **Exit after** to 1 year: short-term 20.8% applies; back to 2 years: long-term 13%.
3. **Example personas → US expat in London buying UK funds**: UK tax plus a US citizenship top-up and the PFIC warning: about 46¢ per $1.
4. **Compare options**: same persona across markets; note the verdict tags (ok / caution / blocked).
5. **Example personas → Mainland China resident buying Hong Kong shares**: capital-controls flag (USD 50,000 quota). Switch asset to Crypto: *Not permitted*.
6. **Portfolio manager → Apply model allocation**: blended tax per $1 for a whole plan and the Part C.3 range check.
7. **Research**: search "withholding", then read the playbook for the current persona.
8. **Assumptions**: change Türkiye inflation and watch real values move; open a country's tax table.

## How the numbers are made

1. $1 buys the asset in the market (less purchase tax, e.g. UK 0.5% stamp duty).
2. It earns the real return plus market inflation, split into income and price growth.
3. Income is taxed yearly: source withholding, then home tax with a foreign tax credit capped at home tax, then any citizenship top-up (US). Net income is reinvested.
4. Annual value taxes where the report describes them: Netherlands Box 3, Swiss wealth tax, Italy IVAFE, Sweden ISK, New Zealand FIF, Irish 8-year deemed disposal.
5. Currency drift follows relative purchasing-power parity by default (overridable), so inflation alone does not favour a market.
6. At exit: sale tax, source capital-gains tax (market's holding-period rule), home capital-gains tax (home rule, credit for source tax; Israel taxes the real gain only), citizenship top-up; wrappers follow their withdrawal rule.
7. Money depreciation divides by the home inflation index.

**Data provenance.** Country chapter text is extracted from the report by `source/tools/extract_chapters.py`.
Tax rates are in `source/src/tax-data.js`; every rate the report gives is used as stated. Where the report says
"taxed at marginal rates" or "verify", the field is listed in that country's `est` array, shown in the app as an
estimate and editable. Returns and inflation are assumptions, not report figures.

**Not modelled**: annual allowances (they do not scale to $1), loss offsets, very-high-income surcharges,
state/local taxes, estate taxes (flagged, not computed), specific treaty matrices (one typical treaty rate per market).

## Folder contents

```
SmartTaxOnInvestment.html     the single-page demo (everything inlined)
README.md                     this guide
PRODUCT-BRIEF.md              product scope, data model and refinement backlog
screenshots/                  seven screens, desktop and phone
source/
  src/index.html, styles.css, app.js     UI
  src/engine.js                          pure calculation engine (browser + Node)
  src/tax-data.js                        tax parameter table per country
  src/chapters.js                        generated country chapters (Part D)
  src/guides.js                          Parts A–C condensed
  tools/extract_chapters.py              regenerate chapters.js from the report text
  tools/build.py                         inline src/ into the single HTML file
  tests/engine.test.js                   16 Node tests (rules + 207,360-combination sweep)
  package.json                           npm test / npm run build
```

## Refining it with Claude Code or Cowork

Open the `source/` folder and ask for changes in plain words, for example "add a treaty matrix for India",
"model the UK 4-year FIG regime", or "update to the 2027 edition of the report". To refresh the report data:

```bash
pdftotext -layout Global_Investor_Policy_Report.pdf report.txt
```

```bash
python3 tools/extract_chapters.py report.txt src/chapters.js
```

```bash
npm test && npm run build
```

---
Educational use only. Not investment, tax or legal advice. Rates change often; confirm with the official
source and a licensed professional. Projected values are illustrations from your assumptions.
