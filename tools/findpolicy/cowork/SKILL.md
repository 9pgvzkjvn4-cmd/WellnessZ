---
name: findpolicy
description: Recommend a health-insurance policy and explain what the seller will check before issuing it, for a given country of residence, the ages and health of the people to insure, and the coverage wanted. Use when someone asks which health policy to buy, for themselves, a spouse, children or parents, or what an insurer will ask, test or exclude.
---

# FindPolicy skill

Run the FindPolicy engine in this folder for the user and explain the result in plain words.

## Gather (ask only for what is missing)

1. Country of residence (IN, US, GB, AE, SG, CA, AU, DE, or XX for other / expatriate) and residency status (citizen, permanent_resident, work_visa, visitor).
2. Who to insure: relation (self, spouse, child, parent) and age of each person; any conditions (`node cli/findpolicy.js --list` shows the ids) and smoking.
3. Coverage level 1–4 (the country's own labels from `--list`), sum insured where the country uses one, annual budget, and priorities.
4. Optional: income (US, Germany, UAE, India public-scheme screening), German work status, prior continuous cover, Canadian new-resident status.

## Run

```bash
node cli/findpolicy.js --country IN --member self:34 --member parent:63:diabetes --si 1000000 --tier 3 --budget 60000 --priority ped_fast --format md --out out
```

Or write the answers to a JSON file shaped like `scenarios/*.json` and run `node cli/findpolicy.js --scenario that.json --format all --out out`.

## Report back

- The recommendation (or the separate-policies recommendation) with the premium range, stated as an indicative estimate, not a quote.
- For each person: the likely underwriting outcome, tests expected, and how each declared condition will be treated.
- The top three options with why and watch-outs, and the documents to prepare.
- Point to the country's official sources from the report, and say that prices and rules must be confirmed with a licensed insurer or adviser.

Never invent insurer names, quotes or approvals. Do not ask for identity numbers or full medical records: ages, conditions and smoking status are enough.
