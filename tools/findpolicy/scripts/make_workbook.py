#!/usr/bin/env python3
"""Build reports/FindPolicy-Decision-Workbook.xlsx from the engine's scenario reports and the data files.

Run `node cli/findpolicy.js --all --out reports` first (scripts/package.sh does both).
Needs openpyxl (pip install openpyxl).
"""
import json
import pathlib
import sys

from openpyxl import Workbook
from openpyxl.formatting.rule import CellIsRule, ColorScaleRule
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

ROOT = pathlib.Path(__file__).resolve().parent.parent
REPORTS = ROOT / "reports"
DATA = ROOT / "data"
OUT = REPORTS / "FindPolicy-Decision-Workbook.xlsx"

INK = "101418"
YELLOW = "FFD84A"
PANEL = "F3F5F7"
HEAD = Font(bold=True, color="FFFFFF")
HEAD_FILL = PatternFill("solid", fgColor=INK)
BOLD = Font(bold=True)
WRAP = Alignment(wrap_text=True, vertical="top")
THIN = Border(bottom=Side(style="thin", color="D9DEE4"))
LEVEL_FILL = {
    "high": PatternFill("solid", fgColor="F8D4D4"),
    "medium": PatternFill("solid", fgColor="FCE7C3"),
    "low": PatternFill("solid", fgColor="E8EEF3"),
    "not used": PatternFill("solid", fgColor="FFFFFF"),
}
PARTS = [("coverage", "Coverage fit"), ("needs", "Your priorities"), ("preExisting", "Pre-existing conditions"),
         ("affordability", "Affordability"), ("suitability", "Suitability")]
DEFAULT_W = {"coverage": 30, "needs": 25, "preExisting": 15, "affordability": 20, "suitability": 10}


def load(name):
    return json.loads((DATA / name).read_text(encoding="utf-8"))


def header(ws, row, cols, widths=None):
    for i, c in enumerate(cols, 1):
        cell = ws.cell(row=row, column=i, value=c)
        cell.font, cell.fill, cell.alignment = HEAD, HEAD_FILL, Alignment(wrap_text=True, vertical="center")
    if widths:
        for i, w in enumerate(widths, 1):
            ws.column_dimensions[get_column_letter(i)].width = w
    ws.freeze_panes = ws.cell(row=row + 1, column=1)


def rows(ws, start, data):
    for r, values in enumerate(data, start):
        for c, v in enumerate(values, 1):
            cell = ws.cell(row=r, column=c, value=v)
            cell.alignment, cell.border = WRAP, THIN
    return start + len(data)


def worst(levels):
    order = ["referral", "loading", "conditions", "standard"]
    for lv in order:
        if lv in levels:
            return lv
    return "standard"


def main():
    index_file = REPORTS / "index.json"
    if not index_file.exists():
        sys.exit("reports/index.json not found: run `node cli/findpolicy.js --all --out reports` first")
    index = json.loads(index_file.read_text(encoding="utf-8"))
    results = [(i, json.loads((REPORTS / (i["file"] + ".json")).read_text(encoding="utf-8"))) for i in index]
    countries = load("countries.json")
    plans = load("plans.json")
    factors = load("factors.json")["factors"]

    wb = Workbook()

    # ---- Read me
    ws = wb.active
    ws.title = "Read me"
    ws.column_dimensions["A"].width = 26
    ws.column_dimensions["B"].width = 110
    ws["A1"] = "FindPolicy decision workbook"
    ws["A1"].font = Font(bold=True, size=18)
    info = [
        ("Purpose", "Review what a health-policy seller checks before issuing cover, and compare the plan options FindPolicy recommends for each sample household, by country and age."),
        ("Data reviewed", countries.get("lastReviewed", "")),
        ("How to use", "Start with 'Decision summary'. Open 'Options (all)' to compare every eligible plan with its score breakdown and estimated premium. "
                       "'Reviewer scorecard' lets you change the weights in yellow cells and see options re-rank. 'Underwriting by member' and 'Seller factors' list what the insurer will check."),
        ("Scoring", "Each plan scores out of 100: coverage fit 30, your priorities 25, pre-existing-condition handling 15, affordability 20, suitability 10 "
                    "(when 'lowest premium' is a priority: 25/20/15/30/10). Ineligible plans are listed with reasons and never scored."),
        ("Premiums", "Indicative annual estimates from typical market ranges, shown as a range of -20% to +25% around the point estimate. They are not quotes."),
        ("Important", "Indicative guidance only. Rules and prices change every year. Confirm eligibility, price and policy wording with a licensed insurer or adviser before buying."),
        ("Regenerate", "npm run package  (runs tests, rebuilds the web app, regenerates every report and this workbook, and writes the zip)"),
    ]
    for r, (k, v) in enumerate(info, 3):
        ws.cell(row=r, column=1, value=k).font = BOLD
        c = ws.cell(row=r, column=2, value=v)
        c.alignment = WRAP

    # ---- Decision summary
    ws = wb.create_sheet("Decision summary")
    cols = ["Scenario", "Country", "Household", "Recommendation", "Best single plan", "Score", "Est. premium / yr", "Range low", "Range high", "Currency",
            "One or separate?", "Hardest underwriting outcome", "Medical tests likely for", "Runner-up", "Runner-up premium"]
    header(ws, 1, cols, [34, 16, 30, 70, 38, 8, 14, 12, 12, 9, 50, 18, 26, 34, 14])
    data = []
    for i, r in results:
        base = [o for o in r["options"] if not o["isAddOn"]]
        best = base[0] if base else None
        second = base[1] if len(base) > 1 else None
        st = r.get("strategy")
        data.append([
            i["title"], r["country"]["name"], r["household"]["description"], r["summary"][0],
            best["name"] if best else "None (see split)", best["score"] if best else None,
            best["premium"]["annual"] if best else None, best["premium"]["low"] if best else None, best["premium"]["high"] if best else None,
            r["country"]["currency"], st["verdict"] if st else "Single policy",
            worst([m["outcomeLevel"] for m in r["underwriting"]["members"]]),
            ", ".join(m["name"] for m in r["underwriting"]["members"] if m["medicalTestsLikely"]) or "None",
            second["name"] if second else "", second["premium"]["annual"] if second else None,
        ])
    end = rows(ws, 2, data)
    for col in "GHIO":
        for c in ws[col][1:end]:
            c.number_format = "#,##0"
    ws.conditional_formatting.add(f"F2:F{end}", ColorScaleRule(start_type="num", start_value=40, start_color="FFFFFF", end_type="num", end_value=100, end_color=YELLOW))
    ws.conditional_formatting.add(f"L2:L{end}", CellIsRule(operator="equal", formula=['"referral"'], fill=LEVEL_FILL["high"]))
    ws.auto_filter.ref = f"A1:{get_column_letter(len(cols))}{end - 1}"

    # ---- Options (all)
    ws = wb.create_sheet("Options (all)")
    cols = ["Scenario", "Country", "Rank", "Plan", "Type", "Add-on", "Eligibility", "Score"] + [p[1] for p in PARTS] + \
           ["Est. premium / yr", "Low", "High", "Currency", "Coverage level", "Co-pay %", "PED wait (months)", "Labels", "Why", "Watch", "Underwriting"]
    header(ws, 1, cols, [30, 14, 6, 40, 20, 8, 11, 7, 9, 9, 10, 10, 9, 13, 11, 11, 9, 26, 9, 10, 20, 44, 50, 36])
    data = []
    for i, r in results:
        for n, o in enumerate(r["options"], 1):
            data.append([i["title"], r["country"]["name"], n, o["name"], o["kind"], "yes" if o["isAddOn"] else "", o["eligibility"], o["score"]] +
                        [o["scoreParts"][p[0]] for p in PARTS] +
                        [o["premium"]["annual"], o["premium"]["low"], o["premium"]["high"], r["country"]["currency"], o["coverageLabel"], o["copayPct"],
                         "excluded" if o["pedExcluded"] else o["pedWaitMonths"], ", ".join(o["labels"]), "; ".join(o["why"]), "; ".join(o["watch"]), o["underwriting"]])
    end = rows(ws, 2, data)
    for col in "NOP":
        for c in ws[col][1:end]:
            c.number_format = "#,##0"
    ws.conditional_formatting.add(f"H2:H{end}", ColorScaleRule(start_type="num", start_value=30, start_color="FFFFFF", end_type="num", end_value=100, end_color=YELLOW))
    ws.auto_filter.ref = f"A1:{get_column_letter(len(cols))}{end - 1}"

    # ---- Reviewer scorecard (editable weights, live formulas)
    ws = wb.create_sheet("Reviewer scorecard")
    ws["A1"] = "Change the weights in the yellow cells; every scenario block re-scores and re-ranks."
    ws["A1"].font = BOLD
    ws["A3"], ws["B3"] = "Criterion", "Weight"
    ws["A3"].font = ws["B3"].font = BOLD
    for n, (key, label) in enumerate(PARTS):
        ws.cell(row=4 + n, column=1, value=label)
        w = ws.cell(row=4 + n, column=2, value=DEFAULT_W[key])
        w.fill = PatternFill("solid", fgColor=YELLOW)
    ws.cell(row=9, column=1, value="Total weight").font = BOLD
    ws.cell(row=9, column=2, value="=SUM(B4:B8)").font = BOLD
    for col, w in zip("ABCDEFGHIJ", [44, 12, 12, 12, 14, 12, 12, 14, 12, 10]):
        ws.column_dimensions[col].width = w
    row = 11
    for i, r in results:
        ws.cell(row=row, column=1, value=i["title"]).font = Font(bold=True, size=12)
        row += 1
        heads = ["Plan"] + [p[1] + " (0-1)" for p in PARTS] + ["Your score", "Rank", "Est. premium / yr"]
        for c, h in enumerate(heads, 1):
            cell = ws.cell(row=row, column=c, value=h)
            cell.font, cell.fill, cell.alignment = HEAD, HEAD_FILL, Alignment(wrap_text=True)
        first = row + 1
        opts = [o for o in r["options"] if not o["isAddOn"]][:5]
        for o in opts:
            row += 1
            ws.cell(row=row, column=1, value=o["name"]).alignment = WRAP
            for n, (key, _) in enumerate(PARTS):
                w = o["weights"][key]
                ws.cell(row=row, column=2 + n, value=round(o["scoreParts"][key] / w, 3) if w else 0).number_format = "0.00"
            ws.cell(row=row, column=9, value=o["premium"]["annual"]).number_format = "#,##0"
        last = row
        for rr in range(first, last + 1):
            ws.cell(row=rr, column=7, value=f"=ROUND((B{rr}*$B$4+C{rr}*$B$5+D{rr}*$B$6+E{rr}*$B$7+F{rr}*$B$8)/$B$9*100,0)")
            ws.cell(row=rr, column=8, value=f"=RANK(G{rr},$G${first}:$G${last})")
        if opts:
            ws.conditional_formatting.add(f"H{first}:H{last}", CellIsRule(operator="equal", formula=["1"], fill=PatternFill("solid", fgColor=YELLOW), font=BOLD))
        row += 2

    # ---- Underwriting by member
    ws = wb.create_sheet("Underwriting by member")
    cols = ["Scenario", "Country", "Member", "Relation", "Age", "Age band", "Risk points", "Likely outcome", "Level", "Medical tests likely", "Tests", "Declared conditions and seller response", "Flags"]
    header(ws, 1, cols, [30, 14, 14, 10, 6, 10, 8, 46, 11, 9, 46, 60, 50])
    data = []
    for i, r in results:
        for m in r["underwriting"]["members"]:
            data.append([i["title"], r["country"]["name"], m["name"], m["relation"], m["age"], m["ageBand"], m["riskPoints"], m["outcome"], m["outcomeLevel"],
                         "yes" if m["medicalTestsLikely"] else "no", ", ".join(m["tests"]),
                         "; ".join(f'{c["name"]}: {c["sellerResponse"]}' + (f' (+{c["typicalLoadingPct"]}%)' if c["typicalLoadingPct"] else "") for c in m["conditions"]),
                         "; ".join(m["flags"])])
    end = rows(ws, 2, data)
    for lv, fill in (("referral", LEVEL_FILL["high"]), ("loading", LEVEL_FILL["medium"])):
        ws.conditional_formatting.add(f"I2:I{end}", CellIsRule(operator="equal", formula=[f'"{lv}"'], fill=fill))
    ws.auto_filter.ref = f"A1:{get_column_letter(len(cols))}{end - 1}"

    # ---- Seller factors by country (matrix + notes)
    ws = wb.create_sheet("Seller factors")
    cs = countries["countries"]
    cols = ["Factor", "What the seller checks", "Evidence", "Typical impact"] + [c["name"] for c in cs]
    header(ws, 1, cols, [30, 50, 34, 50] + [16] * len(cs))
    data = [[f["name"], f["sellerChecks"], "; ".join(f["evidence"]), f["impact"]] + [c["factorRelevance"][f["id"]][0] for c in cs] for f in factors]
    end = rows(ws, 2, data)
    for r_ in range(2, end):
        for c_ in range(5, 5 + len(cs)):
            cell = ws.cell(row=r_, column=c_)
            cell.fill = LEVEL_FILL.get(cell.value, LEVEL_FILL["low"])
            cell.alignment = Alignment(horizontal="center", vertical="top")
    ws2 = wb.create_sheet("Factor notes by country")
    header(ws2, 1, ["Country", "Factor", "Weight", "Country note"], [22, 34, 10, 90])
    data = [[c["name"], next(f["name"] for f in factors if f["id"] == fid), v[0], v[1]] for c in cs for fid, v in c["factorRelevance"].items()]
    end = rows(ws2, 2, data)
    ws2.auto_filter.ref = f"A1:D{end - 1}"

    # ---- Country rules
    ws = wb.create_sheet("Country rules")
    cols = ["Country", "Currency", "Regulator", "Public system", "Pricing model", "Health-based pricing", "Coverage model", "Coverage tiers",
            "Initial wait (days)", "PED wait (months)", "Maternity wait (months)", "Waiting-period note", "Key rules", "Sources"]
    header(ws, 1, cols, [20, 9, 34, 60, 13, 12, 13, 50, 9, 9, 9, 60, 90, 60])
    data = [[c["name"], c["currency"], c["regulator"], c["publicSystem"], c["ratingModel"], c["healthRating"], c["coverageModel"], " / ".join(c["tiers"]),
             c["waiting"]["initialDays"], c["waiting"]["pedMonths"], c["waiting"]["maternityMonths"], c["waiting"]["note"],
             "\n".join("• " + k for k in c["keyRules"]), "\n".join(f'{s["t"]}: {s["u"]}' for s in c["sources"])] for c in cs]
    rows(ws, 2, data)

    # ---- Plan catalogue
    ws = wb.create_sheet("Plan catalogue")
    fk = list(plans["featureKeys"].keys())
    cols = ["Plan id", "Country", "Plan type", "Kind", "For whom", "Members allowed", "Entry age", "Coverage level", "Sum insured range", "Base premium (1 adult, factor 1.0)",
            "Pricing", "Co-pay %", "PED wait (months)", "Underwriting"] + [plans["featureKeys"][k] for k in fk] + ["Pros", "Cons"]
    header(ws, 1, cols, [16, 8, 44, 20, 26, 22, 10, 9, 22, 14, 11, 8, 9, 40] + [11] * len(fk) + [50, 50])
    data = []
    for p in plans["plans"]:
        data.append([p["id"], p["country"], p["name"], p["kind"], ", ".join(p["forWhom"]), ", ".join(p["members"]), f'{p["entryAge"][0]}–{p["entryAge"][1]}',
                     p["coverageLevel"], f'{p["siRange"][0]:,} – {p["siRange"][1]:,}' if p.get("siRange") else "", p["basePremium"], p["pricing"], p["copayPct"],
                     "excluded" if p["pedWaitMonths"] >= 999 else p["pedWaitMonths"], p["underwriting"]] +
                    [p["features"][k] for k in fk] + ["; ".join(p["pros"]), "; ".join(p["cons"])])
    end = rows(ws, 2, data)
    first_f = 15
    ws.conditional_formatting.add(f"{get_column_letter(first_f)}2:{get_column_letter(first_f + len(fk) - 1)}{end}",
                                  ColorScaleRule(start_type="num", start_value=0, start_color="FFFFFF", end_type="num", end_value=1, end_color="8FD3BE"))
    ws.auto_filter.ref = f"A1:{get_column_letter(len(cols))}{end - 1}"

    wb.calculation.fullCalcOnLoad = True  # Excel and LibreOffice recompute the scorecard formulas on open
    OUT.parent.mkdir(parents=True, exist_ok=True)
    wb.save(OUT)
    print(f"Wrote {OUT.relative_to(ROOT)} ({len(wb.sheetnames)} sheets)")


if __name__ == "__main__":
    main()
