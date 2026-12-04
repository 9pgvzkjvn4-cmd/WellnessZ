# Data sources and what to verify

FindPolicy's rules were compiled in December 2026 from published regulator and government rules and from typical market practice. Each country in `data/countries.json` lists its official sources, which the reports repeat. **Nothing here is a quote or an insurer's own product**: plan entries are generic plan types (for example "comprehensive indemnity" or "Bronze hospital cover"); only public schemes and regulator-defined products (Arogya Sanjeevani, ACA metal tiers, Medicare, MediShield Life, GKV) are named, because they are defined by law.

## Rules taken from regulators and law

| Country | Rule used | Where to confirm |
|---|---|---|
| India | PED waiting capped at 36 months, moratorium 5 years, no upper entry age (IRDAI 2024 master circular); Arogya Sanjeevani standard terms; PM-JAY cover INR 5 lakh per family, all citizens 70+; Section 80D limits | irdai.gov.in, pmjay.gov.in, incometax.gov.in |
| United States | ACA guaranteed issue; rating only by age (3:1), tobacco (1.5:1), area, family size; federal default age curve; 3-child rule; Catastrophic under 30; Medicare at 65; Medigap 6-month open enrolment; Medicaid expansion limit 138% FPL | healthcare.gov, medicare.gov, cms.gov, medicaid.gov |
| United Kingdom | Moratorium and full medical underwriting conventions; Insurance Premium Tax 12% | nhs.uk, fca.org.uk, moneyhelper.org.uk |
| UAE | Mandatory cover, sponsor responsibility, Dubai Essential Benefits Plan for salaries up to AED 4,000 a month, extension to all emirates from 2025 | dha.gov.ae, doh.gov.ae, u.ae |
| Singapore | MediShield Life universal with pre-existing conditions; 30% additional premium for serious pre-existing conditions; IP riders since 2019 with at least 5% co-payment | moh.gov.sg, cpf.gov.sg, comparefirst.sg |
| Canada | Provincial coverage and waiting periods; Super Visa minimum CAD 100,000 for one year | canada.ca |
| Australia | Community rating; LHC loading 2% a year over 30, cap 70%, removed after 10 years; maximum waiting periods (12 months PED and pregnancy, 2 months other); hospital tiers; age-based discount up to 10% | privatehealth.gov.au, ato.gov.au |
| Germany | Compulsory insurance; GKV 14.6% plus average additional rate (about 2.9% in 2026); contribution ceiling about EUR 69,750 and compulsory-insurance threshold about EUR 77,400 (2026); family co-insurance; PKV statutory 10% surcharge age 21–60 | bundesgesundheitsministerium.de, gkv-spitzenverband.de, pkv.de |

## Values that are modelled estimates

- `basePremium`, `ageBands`, `childFactor`, `floaterDiscount`, the India floater model and the sum-insured exponent (0.4) are calibrated to rough market midpoints so options can be compared on a like-for-like basis. They are not any insurer's rates.
- Loadings by condition severity (`pedHandling.loadingPct`), smoker loadings outside the US, BMI loadings and the risk-point thresholds reflect common underwriting practice; individual insurers differ.
- Feature scores (0 to 1) in `plans.json` describe how fully a plan type usually provides a benefit.

## Re-verify every year

1. US: premium levels, poverty guidelines, premium tax-credit rules, Part B premium, Open Enrollment dates.
2. Germany: contribution ceiling, compulsory-insurance threshold, average additional contribution rate, long-term-care rate.
3. Australia: rebate tiers, Medicare Levy Surcharge thresholds, LHC rules.
4. India: IRDAI circulars (waiting periods, senior-citizen rules), PM-JAY eligibility changes, tax limits.
5. Singapore: MediShield Life premiums and MediSave withdrawal limits.
6. UAE: emirate-level mandatory-cover rules and minimum plans.
7. Every country: base premiums against a handful of current quotes.

After editing `data/*.json`, run `npm test` and `npm run package`, and update `lastReviewed` in `countries.json`.
