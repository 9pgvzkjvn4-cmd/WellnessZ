# How FindPolicy works

The engine (`src/engine.js`) takes one input and returns one result. It is deterministic: the same data and input always give the same numbers, so a reviewer can rerun any scenario.

## Input

| Field | Meaning |
|---|---|
| `country` | `IN`, `US`, `GB`, `AE`, `SG`, `CA`, `AU`, `DE`, or `XX` (other country / expatriate) |
| `residency` | `citizen`, `permanent_resident`, `work_visa`, `visitor` |
| `employment` | Germany only: `employee`, `self_employed`, `civil_servant`, `retired`, `student`, `not_working` |
| `annualIncome` | Optional. Used for US Medicaid screening, German GKV contributions and PKV eligibility, Dubai Essential Benefits Plan, India PM-JAY screening |
| `hasPriorCover` | Continuous existing cover (removes Australian Lifetime Health Cover loading; noted for portability elsewhere) |
| `newResident` | Canada: waiting for a provincial health card |
| `members[]` | `relation` (self, spouse, child, parent), `age`, optional `smoker`, `bmi`, `conditions[]` |
| `desiredTier` | 1–4, using the country's own coverage labels (for example Bronze to Platinum in the US, ward class in Singapore) |
| `sumInsured` | Countries that sell by sum insured (India, UAE, international plans) |
| `budget` | Annual budget in local currency (optional) |
| `priorities[]` | Any of: `maternity`, `opd`, `ped_fast`, `private_room`, `international`, `mental_health`, `dental_vision`, `wellness`, `high_limit`, `chronic`, `broad_network`, `no_copay`, `low_premium` |

## Step 1: household type

Members are grouped into one or more of `individual`, `couple`, `family`, `seniors` (everyone 60+), `mixed` (parents plus younger members) and `child`. Every plan lists the household types it is sold for.

## Step 2: what the seller checks (underwriting)

For every person the engine builds a **risk-point** total, as an underwriter would:

| Item | Points |
|---|---|
| Age under 35 / 35–44 / 45–54 / 55–64 / 65–74 / 75+ | 0 / 1 / 2 / 3 / 4 / 5 |
| Each declared condition, severity 1 / 2 / 3 | 1 / 2 / 4 |
| Smoker | 1 |
| BMI 35–39 / 40+ | 1 / 2 |

Points map to a likely outcome where the country allows health-based underwriting: 0–1 standard acceptance; 2–3 accepted with waiting period or exclusion; 4–5 loading, exclusions or extra tests; 6+ referral to an underwriter. Where the law forbids it (US ACA, Australia) the outcome is always standard acceptance, plus any statutory waiting period. In the UAE, mandatory basic plans must accept everyone.

**Medical tests** are flagged when the person's age reaches the country's test age (India 46, UAE 60, international plans 65), when the sum insured reaches the country's threshold, or when a severity-2 or 3 condition is declared. The test list is the country's standard panel plus condition-specific tests.

The **factor checklist** lists all 16 underwriting factors from `data/factors.json` with how much each matters in the country (high, medium, low, not used), what the seller checks, the evidence asked for, and whether it applies to this household. The documents list combines the evidence for every high factor and every medium factor that applies.

## Step 3: eligibility

A plan is ineligible, with the reason shown, if:

- it is not sold for the household type, cannot include a member's relationship, or a member is outside its entry ages;
- a country rule fails: for example Catastrophic plans (everyone under 30), Medicare (65+), Medicaid (income about 138% of the federal poverty level), Singapore Integrated Shield Plans (citizens and PRs only), Canadian provincial and supplementary plans (not for visitors), Super Visa plans (visitors only), German private insurance (self-employed, civil servants, or employees earning above about EUR 77,400 in 2026), Australian Overseas Visitors Health Cover (temporary visa holders only).

Some plans get a **check** status instead (for example PM-JAY for under-70s, or Medicaid without an income figure). They are ranked but marked "eligibility to confirm" and lose 4 suitability points; a confirmed plan within 5 points is placed above them.

## Step 4: indicative premium

`basePremium` in `plans.json` is a typical annual premium for one adult at age factor 1.0 (and at `refSI` where the country sells by sum insured). It is then adjusted:

| Pricing | Rule |
|---|---|
| `age` | Sum over members of base × age factor (country `ageBands`, `childFactor` for under-18 children, or the plan's own `ageCurve`) × sum-insured factor × loadings. Multi-member: India uses floater pricing (eldest member's rate + 45% per extra adult + 25% per child); elsewhere the plan's `floaterDiscount`. |
| `aca` | US federal age curve (64-year-old at most 3× a 21-year-old), tobacco up to 1.5×, only the 3 oldest children under 21 charged. Shown before premium tax credits. |
| `community` | Australia: single, couple (2×) or single-parent family (1.7×); children free; Lifetime Health Cover loading of 2% per year over 30 for adults without prior cover (cap 70%); age discount up to 10% for 18–29s. Health never changes price. |
| `income_pct` | Germany GKV: income (or an assumed EUR 50,000) between the minimum base and the contribution ceiling (about EUR 69,750, 2026) × 10.6% employee share (21.1% self-employed). Dependants without income are free. |
| `free` | Public schemes. |

**Sum-insured factor** = (sum insured ÷ refSI)^0.4: doubling cover raises the premium by about 32%.

**Loadings**, only where health-based pricing is allowed: smoker (country rate, for example 1.15× in India), pre-existing condition (country `pedHandling` by severity, for example India +0/20/40%), BMI 35+ (+15%) or 40+ (+30%). Plans built for certain conditions (`pedConditions`) carry no loading for them.

The result is shown as a range from 80% to 125% of the point estimate, because real quotes vary by insurer, city and the underwriter's view.

## Step 5: score out of 100

| Part | Weight | How it is worked out |
|---|---|---|
| Coverage fit | 30 | Full marks when the plan's tier equals the one asked for; −10% for each tier above (paying for more than needed), −34% for each tier below. −30% if the maximum sum insured is below the one asked for. −20% for add-ons that need a base plan. |
| Your priorities | 25 | Average of the plan's 0–1 feature scores for the priorities chosen (`no_copay` = 1 − co-pay ÷ 40%). With no priorities: average of limits, network and preventive care. |
| Pre-existing conditions | 15 | Full marks if nobody declared a condition. Otherwise half from the plan's `ped_fast` feature and half from its waiting period (0 months = full, 36+ = none); 0 if conditions are excluded; full if the plan covers the declared conditions from day one; −35% where a severity-3 condition is likely to be excluded or declined. |
| Affordability | 20 | Full marks within budget, falling to zero at 67% over budget. With no budget: square root of cheapest premium ÷ this premium. |
| Suitability | 10 | Starts at full; −40% if eligibility must be confirmed, −30% for add-ons, −60% for non-compliant plans (US short-term). |

When `low_premium` is a priority the weights become 25 / 20 / 15 / 30 / 10.

Labels: **Best match** (top score), **Most comprehensive** (highest tier among the top five, if above the best match), **Lowest cost** (cheapest paid plan scoring 50+), **Best value** (best score per unit of premium), **Free public option**.

## Step 6: one policy or separate policies

When the household has both older members (60+, or parents 55+) and younger members, the engine evaluates the two groups separately and compares:

- If no single plan covers everyone (for example a US family with a 67-year-old parent: ACA plans stop at 64, Medicare starts at 65), it recommends separate policies.
- Otherwise separate policies are preferred when their total premium is at least 3% lower, or their combined score is more than 3 points higher. In India this is usually the case, because a floater is priced on the eldest member.

## Reproducibility and tests

`npm test` checks the data (every plan has valid tiers, features 0–1, required fields; every country rates every factor) and the country rules: ACA price unaffected by health, tobacco 1.5×, 3:1 age cap, Medicare at 65, Australian community rating and LHC loading cap, India loadings and test age, separate-policy recommendation, German PKV threshold and GKV ceiling, visitor rules.
