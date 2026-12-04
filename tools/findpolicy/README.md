# FindPolicy

FindPolicy answers two questions for anyone buying health insurance:

1. **What will the seller check before issuing the policy?** For the chosen country of residence and each person's age and health, it lists the underwriting factors that matter there, the likely outcome for each person (standard, waiting period, loading, referral), the medical tests to expect and the documents to have ready.
2. **Which policy suits the people I'm buying for?** It filters the kinds of plan sold in that country by who is being insured (yourself, a couple, a family, senior parents, or a family plus parents), ranks the eligible ones against the coverage and priorities you want, estimates the annual premium, and says whether one combined policy or separate policies is better.

Everything runs offline from data files you can read and edit. One engine (`src/engine.js`) powers both the web app and the command line, so they always agree.

> Indicative guidance only. Premiums are modelled estimates from typical market ranges, not quotes, and rules change every year. Confirm eligibility, price and policy wording with a licensed insurer or adviser before you buy.

## Countries covered

India · United States · United Kingdom · United Arab Emirates · Singapore · Canada · Australia · Germany · Other country / expatriate (international plans).

Each country has its own pricing model (age-rated, ACA 3:1 age curve with tobacco surcharge, Australian community rating with Lifetime Health Cover loading, German statutory income-based contributions versus private insurance), waiting periods, pre-existing-condition rules, coverage tiers or sums insured, public schemes and official sources.

## What's in the package

| Path | What it is |
|---|---|
| `web/FindPolicy.html` | The app. Open it in any browser; works offline. Inputs on the left, ranked options, seller checks, one-or-separate comparison, side-by-side compare, country rules and export on the right. |
| `reports/FindPolicy-Decision-Workbook.xlsx` | Decision workbook for reviewers: summary of all sample households, every option with its score breakdown, a **reviewer scorecard with editable weights** that re-ranks options live, underwriting by member, seller factors by country, country rules and the full plan catalogue. |
| `reports/*.md` | One readable report per sample household (recommendation, seller checks, documents, comparison, score breakdown, country rules, sources). |
| `reports/*.csv`, `reports/*.json`, `reports/*.txt` | The same results as a comparison table, full machine-readable output, and a plain-text summary. |
| `data/` | All the knowledge: `countries.json` (rules per country), `plans.json` (plan types), `factors.json` (underwriting factors), `conditions.json` (health conditions). |
| `src/engine.js` | The rules and scoring engine (no dependencies). |
| `cli/findpolicy.js` | Command line: scripted, interactive or batch. |
| `scenarios/` | The 10 sample households used for the reports. Add your own. |
| `docs/` | `METHODOLOGY.md` (how scores and premiums are worked out), `DECISION_GUIDE.md` (how to read the results and decide), `DATA_SOURCES.md` (where the rules come from, what to verify). |
| `cowork/SKILL.md` | Instructions that let Claude (in Cowork or Claude Code) run FindPolicy for a user conversationally. |
| `test/` | Automated checks of the data and the country rules. |

## Use it

**Web app**: open `web/FindPolicy.html`. Pick a country, choose who the policy is for (or load one of the examples), set the coverage level, sum insured, budget and priorities. Results update as you type. Export copies the report as Markdown, CSV or JSON.

**Command line** (Node 18 or later, no installs):

```bash
node cli/findpolicy.js --scenario scenarios/in-family-with-parents.json
```

```bash
node cli/findpolicy.js --country IN --member self:34 --member spouse:31 --member child:4 --member parent:63:diabetes+hypertension --si 1500000 --tier 3 --budget 90000 --priority maternity,ped_fast
```

```bash
node cli/findpolicy.js --interactive
```

```bash
node cli/findpolicy.js --list
```

Member format: `relation:age[:condition+condition][:smoker][:bmi=31][:name=Asha]`. Add `--format md|csv|json|text|all` and `--out DIR` to save files.

**Rebuild everything** (tests, web app, reports, workbook, zip):

```bash
npm run package
```

The workbook step needs Python 3 with `openpyxl`.

## Change the data

All rules live in `data/*.json`. Edit a country's waiting periods, add a plan type, or change premium bases, then run `npm test` (checks the data is consistent) and `npm run package`. `docs/DATA_SOURCES.md` lists what to re-verify each year.
