# SmartTaxOnInvestment: product brief (base product v0.1)

## Problem
Investors who live, hold citizenship and invest in different countries cannot see, in one place, how much of
their return is lost to tax at source, tax at home, citizenship taxation and inflation, or whether an option is
even open to them. The Global & Local Investor Policy Report describes the rules per persona; this product turns
them into a decision tool.

## Users
- Individual investors, expats and NRIs comparing where and how to invest.
- Advisers and research teams preparing persona-level education (not personal advice).
- Product teams designing cross-border investment offerings.

## Core outcome
For a persona (citizenship × residence × market × category × bracket × risk) and an asset class, show for each exit
year 1–30: tax per $1, effective rate on the gain, after-tax and inflation-adjusted value, and feasibility.

## Scope delivered
| Capability | Status |
|---|---|
| Persona builder with derived residency status (Part C.1) and horizon (Part C.3) | Done |
| $1 tax engine: source withholding, home tax with FTC, citizenship top-up, PFIC, transaction taxes, value taxes, deemed disposal, real-gain taxation, wrappers, entity and exempt categories | Done |
| Indicators: tax per $1, effective rate, tax drag, money depreciation, currency drift, grade | Done |
| Timeline by exit year, year-by-year table | Done |
| Feasibility flags: crypto bans, capital controls, access routes, PFIC, US estate tax, exit taxes, wrapper eligibility, derivatives loss rates, accredited-investor rules, risk/horizon suitability | Done |
| Compare 36 markets and 10 asset classes | Done |
| Portfolio manager with Part C.3 model allocation, range check, save, CSV/JSON export and import | Done |
| Research: search, persona playbook, chapters, 3-way compare, asset guides, cross-border mechanics | Done |
| Editable assumptions and per-country tax tables | Done |
| Unit tests (16, including a 207,360-combination sweep) | Done |

## Data model
- `COUNTRIES[code]`: resident rates (`eqLT`, `eqST`, `ltY`, `div`, `int`, `crypto`), non-resident source rates
  (`nr.cgt`, `nr.div`, `nr.treaty`, `nr.int`), `tx`, `corp`, per-asset overrides, annual value taxes,
  foreign-income overrides, flags (`citizenTax`, `exitTax`, `realGains`), `controls`, `access`, `infl`, `est`.
- `ASSETS`: id, risk, assumed real return, income yield, bucket (growth / defensive / cash).
- `STATUSES`, `RISK`, `ALLOC` (Part C.3 ranges).
- `STI_CHAPTERS`: Part D text per country (12 topics), generated from the PDF.

## Known limitations
- One typical treaty rate per market rather than a bilateral treaty matrix.
- Allowances, loss offsets, surcharges, state/local and estate taxes are not computed.
- Fixed annual returns (no volatility or sequence risk).
- Items the report marks "verify" (e.g. France social charges 2026, Ireland exit tax, Brazil dividend reform,
  Nigeria CGT, Korea crypto from 2027) use the stated or best-available figure and are flagged as estimates.

## Refinement backlog (suggested order)
1. Bilateral treaty matrix (dividend / interest / gains) for the 36 countries.
2. Special regimes: UK 4-year FIG, Spain Beckham, Italy flat-tax for new residents, Portugal-style regimes.
3. Allowances by amount (switch from per-$1 to amount-aware mode).
4. Monte-Carlo returns with drawdown and probability-of-loss bands per asset class.
5. Wrapper catalogue per country (ISA, Roth/Traditional IRA, TFSA/RRSP, NISA, PEA, NPS, superannuation) with caps.
6. Estate and inheritance tax module (US-situs, UK IHT).
7. Shareable scenario links and a PDF report export.
8. Annual data refresh pipeline from the next report edition, with a diff of changed rates.
