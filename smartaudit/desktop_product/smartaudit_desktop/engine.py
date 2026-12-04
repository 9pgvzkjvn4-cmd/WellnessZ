"""Audit engine: nine areas of rules against canonical model v3, each finding with value, owner and a
suggested adjustment.

SmartAudit suggests; the hospital's own teams post. Charge capture posts late charges, accounts
payable claims supplier credits, pharmacy and materials management move or return stock, and the
diversion committee resolves controlled-drug discrepancies. The next audit run confirms each fix.

DEFAULT_CFG values are placeholders: each hospital sets filing windows and realisation rates from
its payer contracts and local rules (for example the US Medicare 12-month limit in 42 CFR 424.44).
"""

import copy
import re
import statistics
import time
from datetime import date, datetime, timedelta

REV = ["item", "case_usage", "charge_line", "charge_master", "encounter"]
REV_NEEDS = {"item": ["item_id", "category", "chargeable", "charge_code"], "case_usage": ["encounter_id", "item_id", "qty"],
             "charge_line": ["encounter_id", "charge_code", "qty", "unit_price"], "charge_master": ["charge_code", "list_price"],
             "encounter": ["encounter_id", "payer_class", "discharge_date"]}
INV_NEEDS = {"stock_lot": ["lot_id", "item_id", "location_id", "expiry_date", "qty_on_hand"],
             "movement": ["item_id", "location_id", "movement_type", "qty", "movement_date"], "item": ["item_id", "unit_cost"]}
AP_NEEDS = {"invoice_line": ["invoice_no", "supplier_id", "item_id", "qty", "unit_price", "invoice_date"]}

AREAS = [
    {"id": "RC-IMP", "family": "Revenue integrity", "name": "Implant charge capture",
     "question": "Was every implant used on an encounter charged to that encounter?", "needs": REV_NEEDS,
     "owner": "Charge capture / revenue integrity", "kpi": "Implant capture rate (value)"},
    {"id": "RC-SUP", "family": "Revenue integrity", "name": "Chargeable supply capture",
     "question": "Were chargeable consumables used on encounters charged?", "needs": REV_NEEDS,
     "owner": "Charge capture / revenue integrity", "kpi": "Supply capture rate (value)"},
    {"id": "RC-DRG", "family": "Revenue integrity", "name": "Drug charge capture",
     "question": "Were chargeable drugs used on encounters charged?", "needs": REV_NEEDS,
     "owner": "Charge capture / revenue integrity", "kpi": "Drug capture rate (value)"},
    {"id": "RC-ACC", "family": "Revenue integrity", "name": "Charge accuracy",
     "question": "Do charged quantities and prices match usage and the charge master?", "needs": REV_NEEDS,
     "owner": "Patient billing / revenue integrity", "kpi": "Charge accuracy (value)"},
    {"id": "PP-CON", "family": "Procure-to-pay", "name": "Contract price compliance",
     "question": "Were suppliers paid the contract price valid on the invoice date?",
     "needs": dict(AP_NEEDS, contract_price=["supplier_id", "item_id", "contract_price", "valid_from", "valid_to"]),
     "owner": "Accounts payable", "kpi": "Invoice lines at contract price"},
    {"id": "PP-DUP", "family": "Procure-to-pay", "name": "Duplicate invoices",
     "question": "Was any supplier invoice line billed twice?", "needs": AP_NEEDS,
     "owner": "Accounts payable", "kpi": "Spend not duplicated"},
    {"id": "IN-EXP", "family": "Inventory and compliance", "name": "Expiry prevention",
     "question": "Which lots have expired, or will expire before they can be used?", "needs": INV_NEEDS,
     "owner": "Pharmacy and materials management", "kpi": "Stock value not at expiry risk"},
    {"id": "IN-DEAD", "family": "Inventory and compliance", "name": "Dead stock",
     "question": "Which stock has not been issued for 180 days?", "needs": INV_NEEDS,
     "owner": "Materials management", "kpi": "Stock value moving"},
    {"id": "CD-REC", "family": "Inventory and compliance", "name": "Controlled-drug reconciliation",
     "question": "Is every controlled-drug withdrawal administered, wasted with a witness or returned within 8 h?",
     "needs": {"cd_transaction": ["txn_id", "location_id", "item_id", "staff_id", "txn_type", "qty", "txn_time"],
               "item": ["item_id", "unit_cost"]},
     "owner": "Controlled-drug diversion committee", "kpi": "Withdrawals reconciled"},
]
AREA_BY_ID = {a["id"]: a for a in AREAS}
FAMILIES = ["Revenue integrity", "Procure-to-pay", "Inventory and compliance"]

DEFAULT_CFG = {
    "filing_window_days": {"PUBLIC": 365, "PRIVATE": 180, "SELF_PAY": 365},
    "net_realisation": {"PUBLIC": 0.30, "PRIVATE": 0.55, "SELF_PAY": 0.15},
    "charge_price_tolerance": 0.02,
    "contract_price_tolerance": 0.005,
    "duplicate_window_days": 5,
    "expiry_horizon_days": 90,
    "return_lead_days": 14,
    "expired_claim_rate": 0.25,
    "return_credit_rate": 0.80,
    "dead_stock_days": 180,
    "dead_stock_min_value": 50.0,
    "dead_stock_cash_realisation": 0.60,
    "cd_window_hours": 8,
    "cd_escalate_hours": 72,
    "cd_robust_z": 3.5,
    "severity": {"critical": 5000.0, "high": 1000.0, "medium": 100.0},
}


def merged_cfg(overrides=None):
    cfg = copy.deepcopy(DEFAULT_CFG)
    for k, v in (overrides or {}).items():
        if isinstance(v, dict) and isinstance(cfg.get(k), dict):
            cfg[k].update(v)
        else:
            cfg[k] = v
    return cfg


def _d(s):
    return date.fromisoformat(s[:10]) if s else None


def _money(x):
    return f"{x:,.2f}"


def severity(value, cfg):
    s = cfg["severity"]
    return "critical" if value >= s["critical"] else "high" if value >= s["high"] else "medium" if value >= s["medium"] else "low"


def score_of(rate):
    """Score 0..100: 100 minus 10 points per 1% of exposure at risk."""
    return int(round(max(0.0, min(100.0, 100.0 - 1000.0 * rate))))


class Run:
    def __init__(self, store, as_of, cfg):
        self.db = store
        self.as_of = as_of
        self.cfg = cfg
        self.findings = []
        self.area = {}
        self.names = {r[0]: r[1] for r in store.execute("SELECT location_id, name FROM location")}
        self.suppliers = {r[0]: r[1] for r in store.execute("SELECT supplier_id, name FROM supplier")}

    def add(self, area, **f):
        a = AREA_BY_ID[area]
        f.setdefault("severity", severity(f["value"], self.cfg))
        f.setdefault("confidence", "High")
        f.setdefault("status", "Open")
        f.setdefault("owner", a["owner"])
        f["area"], f["family"] = area, a["family"]
        f["value"] = round(f["value"], 2)
        f["recoverable"] = round(f.get("recoverable", 0.0), 2)
        self.findings.append(f)

    # -- revenue integrity -------------------------------------------------------------------
    def revenue(self, wanted):
        cfg, as_of = self.cfg, self.as_of
        rows = self.db.execute("""
            WITH used AS (
              SELECT u.encounter_id, i.charge_code, MAX(i.category) category, MAX(i.description) description,
                     SUM(u.qty) qty_used, MIN(u.usage_date) first_use
              FROM case_usage u JOIN item i ON i.item_id = u.item_id
              WHERE i.chargeable = 1 AND i.charge_code IS NOT NULL AND u.encounter_id IS NOT NULL
              GROUP BY u.encounter_id, i.charge_code),
            charged AS (
              SELECT encounter_id, charge_code, SUM(qty) qty_charged, SUM(qty * unit_price) amount
              FROM charge_line GROUP BY encounter_id, charge_code)
            SELECT used.encounter_id, used.charge_code, used.category, used.description, used.qty_used, used.first_use,
                   COALESCE(c.qty_charged, 0), c.amount, cm.list_price, e.payer_class, e.discharge_date
            FROM used
            LEFT JOIN charged c ON c.encounter_id = used.encounter_id AND c.charge_code = used.charge_code
            LEFT JOIN charge_master cm ON cm.charge_code = used.charge_code
            LEFT JOIN encounter e ON e.encounter_id = used.encounter_id""").fetchall()
        expo = {"RC-IMP": 0.0, "RC-SUP": 0.0, "RC-DRG": 0.0, "RC-ACC": 0.0}
        leak = dict.fromkeys(expo, 0.0)
        cat_area = {"IMPLANT": "RC-IMP", "SUPPLY": "RC-SUP", "DRUG": "RC-DRG", "OTHER": "RC-SUP"}
        self.rev_window = {"inside_gross": 0.0, "outside_gross": 0.0, "outside_count": 0, "net": 0.0}
        for enc, code, cat, desc, used, first_use, charged, amount, price, payer, disch in rows:
            if price is None:
                continue
            area = cat_area.get(cat, "RC-SUP")
            gross_used = used * price
            expo[area] += gross_used
            expo["RC-ACC"] += gross_used
            payer = payer or "SELF_PAY"
            window = cfg["filing_window_days"].get(payer, 180)
            real = cfg["net_realisation"].get(payer, 0.3)
            dd = _d(disch) or _d(first_use) or as_of
            deadline = dd + timedelta(days=window)
            inside = as_of <= deadline
            ev = {"encounter": enc, "charge_code": code, "qty_used": used, "qty_charged": charged, "list_price": price,
                  "payer_class": payer, "discharged": dd.isoformat(), "first_use": first_use}

            def revenue_finding(a, kind, title, gross, action_in):
                if a not in wanted:
                    return
                leak[a] += gross
                net = gross * real
                w = self.rev_window
                if inside:
                    w["inside_gross"] += gross
                    w["net"] += net
                else:
                    w["outside_gross"] += gross
                    w["outside_count"] += 1
                if inside:
                    action = action_in + f" before the filing deadline {deadline.isoformat()}"
                    status, rec, due = "Open", net, deadline
                else:
                    action = (f"Outside the {payer} filing window (closed {deadline.isoformat()}): record as lost revenue and fix "
                              f"the capture step for {desc}")
                    status, rec, due = "Process fix", 0.0, as_of + timedelta(days=30)
                self.add(a, kind=kind, title=title, value=gross, value_type="REVENUE", recoverable=rec, action=action,
                         due=due.isoformat(), status=status, evidence=dict(ev, filing_deadline=deadline.isoformat(),
                                                                            expected_net=round(net, 2)),
                         ref={"encounter": enc, "charge_code": code})

            if charged <= 0:
                label = {"RC-IMP": "Implant", "RC-DRG": "Drug"}.get(area, "Chargeable supply")
                revenue_finding(area, "missed_charge", f"{label} used but not charged: {desc}", gross_used,
                                f"Post late charge {code} x{_qty(used)} ({desc}) to encounter {enc}; attach usage record from {first_use}")
                continue
            if charged < used:
                revenue_finding("RC-ACC", "short_quantity", f"Charged quantity below quantity used: {desc}", (used - charged) * price,
                                f"Post corrected quantity: add {code} x{_qty(used - charged)} to encounter {enc}")
            elif charged > used and "RC-ACC" in wanted:
                over = (charged - used) * (amount / charged)
                self.add("RC-ACC", kind="over_charge", title=f"Charged quantity above quantity used: {desc}", value=over,
                         value_type="RISK", recoverable=0.0, severity="high" if over >= 1000 else "medium",
                         action=f"Compliance risk: credit the payer or patient for {code} x{_qty(charged - used)} on encounter {enc}",
                         due=(as_of + timedelta(days=14)).isoformat(), evidence=ev, ref={"encounter": enc, "charge_code": code})
            avg = (amount or 0) / charged
            if avg < price * (1 - cfg["charge_price_tolerance"]):
                revenue_finding("RC-ACC", "under_priced", f"Charged price more than {cfg['charge_price_tolerance']:.0%} under the charge master: {desc}",
                                (price - avg) * charged, f"Rebill {code} on encounter {enc} at the current price {_money(price)} "
                                                         f"(charged {_money(avg)})")
        for a in expo:
            if a in wanted:
                self.area[a] = {"exposure": expo[a], "leakage": leak[a], "kpi_value": 1 - leak[a] / expo[a] if expo[a] else 1.0}

    # -- procure to pay ----------------------------------------------------------------------
    def contract(self):
        cfg, as_of = self.cfg, self.as_of
        tol = cfg["contract_price_tolerance"]
        total = self.db.execute("SELECT COUNT(*), COALESCE(SUM(qty * unit_price), 0) FROM invoice_line").fetchone()
        rows = self.db.execute("""
            SELECT il.invoice_no, il.line_no, il.supplier_id, il.item_id, il.qty, il.unit_price, il.invoice_date, il.paid,
                   MIN(cp.contract_price), i.description
            FROM invoice_line il
            JOIN contract_price cp ON cp.supplier_id = il.supplier_id AND cp.item_id = il.item_id
                 AND il.invoice_date >= cp.valid_from AND (cp.valid_to IS NULL OR il.invoice_date <= cp.valid_to)
            LEFT JOIN item i ON i.item_id = il.item_id
            GROUP BY il.rowid""").fetchall()
        leak = 0.0
        n = 0
        for inv, ln, sup, item, qty, price, d, paid, cp, desc in rows:
            if cp is None or price is None or price <= cp * (1 + tol):
                continue
            n += 1
            v = (price - cp) * (qty or 0)
            leak += v
            sname = self.suppliers.get(sup, sup)
            if paid:
                action = f"Claim credit of {_money(v)} from {sname}: invoice {inv} line {ln}, {_qty(qty)} x {desc} at {_money(price)} vs contract {_money(cp)}"
                due = as_of + timedelta(days=30)
            else:
                action = f"Short-pay invoice {inv} line {ln} by {_money(v)} before the payment run (contract {_money(cp)}, invoiced {_money(price)})"
                due = as_of + timedelta(days=7)
            self.add("PP-CON", kind="above_contract", title=f"Invoice above contract price: {desc}", value=v, value_type="CASH",
                     recoverable=v, action=action, due=due.isoformat(),
                     evidence={"invoice_no": inv, "line_no": ln, "supplier": sname, "item": item, "qty": qty, "unit_price": price,
                               "contract_price": cp, "invoice_date": d, "paid": bool(paid),
                               "over_pct": round(100 * (price / cp - 1), 2)},
                     ref={"invoice_no": inv, "line_no": ln})
        self.area["PP-CON"] = {"exposure": total[1], "leakage": leak, "kpi_value": 1 - n / total[0] if total[0] else 1.0}

    @staticmethod
    def norm_invoice(s):
        s = str(s or "").upper().strip()
        s = re.sub(r"[-/_. ]?(DUPLICATE|DUP|COPY)$", "", s)
        s = re.sub(r"[-/_. ][A-Z0-9]{1,2}$", "", s)
        s = re.sub(r"(?<=\d)[A-Z]$", "", s)
        return re.sub(r"[^A-Z0-9]", "", s)

    def duplicates(self):
        cfg, as_of = self.cfg, self.as_of
        win = cfg["duplicate_window_days"]
        rows = self.db.execute("""SELECT il.invoice_no, il.line_no, il.supplier_id, il.item_id, il.qty, il.unit_price, il.invoice_date,
                                         il.paid, i.description FROM invoice_line il LEFT JOIN item i ON i.item_id = il.item_id""").fetchall()
        groups = {}
        spend = 0.0
        for r in rows:
            spend += (r[4] or 0) * (r[5] or 0)
            groups.setdefault((r[2], r[3], r[4], r[5]), []).append(r)
        leak = 0.0
        for key, lines in groups.items():
            if len(lines) < 2:
                continue
            lines.sort(key=lambda r: (r[6] or "", r[0]))
            flagged = set()
            for i in range(len(lines)):
                for j in range(i + 1, len(lines)):
                    a, b = lines[i], lines[j]
                    if j in flagged or not a[6] or not b[6]:
                        continue
                    gap = (_d(b[6]) - _d(a[6])).days
                    if gap > win:
                        break
                    if a[0] == b[0] and a[6] == b[6]:
                        continue
                    if self.norm_invoice(a[0]) != self.norm_invoice(b[0]):
                        continue
                    flagged.add(j)
                    v = (b[4] or 0) * (b[5] or 0)
                    leak += v
                    sname = self.suppliers.get(b[2], b[2])
                    if b[7]:
                        action = f"Recover or offset {_money(v)} from {sname}: invoice {b[0]} duplicates {a[0]} ({gap} day(s) apart)"
                        due = as_of + timedelta(days=30)
                    else:
                        action = f"Block invoice {b[0]} from payment: duplicate of {a[0]} ({gap} day(s) apart)"
                        due = as_of + timedelta(days=3)
                    self.add("PP-DUP", kind="duplicate_invoice", title=f"Duplicate invoice line: {b[8]}", value=v, value_type="CASH",
                             recoverable=v, action=action, due=due.isoformat(),
                             evidence={"invoice_no": b[0], "line_no": b[1], "original_invoice": a[0], "supplier": sname, "item": b[3],
                                       "qty": b[4], "unit_price": b[5], "invoice_date": b[6], "original_date": a[6], "paid": bool(b[7])},
                             ref={"invoice_no": b[0], "line_no": b[1]})
        self.area["PP-DUP"] = {"exposure": spend, "leakage": leak, "kpi_value": 1 - leak / spend if spend else 1.0}

    # -- inventory ---------------------------------------------------------------------------
    def _issues(self, days):
        since = (self.as_of - timedelta(days=days)).isoformat()
        rows = self.db.execute("""SELECT item_id, location_id, SUM(qty), MAX(movement_date) FROM movement
                                  WHERE movement_type = 'ISSUE' AND movement_date > ? AND movement_date <= ?
                                  GROUP BY item_id, location_id""", (since, self.as_of.isoformat())).fetchall()
        return {(r[0], r[1]): (r[2] or 0.0, r[3]) for r in rows}

    def _lots(self):
        return self.db.execute("""SELECT l.lot_id, l.item_id, l.location_id, l.lot_no, l.expiry_date, l.qty_on_hand,
                                         COALESCE(l.unit_cost, i.unit_cost, 0), i.description
                                  FROM stock_lot l LEFT JOIN item i ON i.item_id = l.item_id
                                  WHERE l.qty_on_hand > 0""").fetchall()

    def expiry(self):
        cfg, as_of = self.cfg, self.as_of
        horizon = cfg["expiry_horizon_days"]
        issues90 = self._issues(90)
        lots = self._lots()
        stock_value = sum(l[5] * l[6] for l in lots)
        by_combo = {}
        for l in lots:
            by_combo.setdefault((l[1], l[2]), []).append(l)
        leak = 0.0
        for combo, ls in by_combo.items():
            ls.sort(key=lambda l: l[4] or "9999")
            earlier = 0.0
            rate = issues90.get(combo, (0.0, None))[0] / 90.0
            for lot_id, item, loc, lot_no, exp, qty, cost, desc in ls:
                e = _d(exp)
                if e is None:
                    continue
                days = (e - as_of).days
                here = self.names.get(loc, loc)
                ev = {"lot": lot_id, "lot_no": lot_no, "item": item, "location": here, "expiry_date": exp, "qty_on_hand": qty,
                      "unit_cost": cost, "issues_90d": round(rate * 90, 1)}
                if days < 0:
                    v = qty * cost
                    leak += v
                    self.add("IN-EXP", kind="expired_lot", title=f"Expired lot with stock on hand: {desc}", value=v, value_type="STOCK",
                             recoverable=v * cfg["expired_claim_rate"], due=(as_of + timedelta(days=2)).isoformat(),
                             action=f"Quarantine lot {lot_no} ({_qty(qty)} at {here}) today; claim supplier credit where the contract allows, "
                                    f"then destroy and record the write-off",
                             evidence=dict(ev, days_expired=-days), ref={"lot": lot_id})
                    continue
                if days > horizon:
                    earlier += qty
                    continue
                usable = max(0.0, rate * days - earlier)
                surplus = qty - usable
                earlier += qty
                if surplus < 1:
                    continue
                surplus = float(int(surplus))
                v = surplus * cost
                leak += v
                best = None
                for (it2, loc2), (q2, _) in issues90.items():
                    if it2 == item and loc2 != loc and (best is None or q2 > best[1]):
                        best = (loc2, q2)
                ret_by = e - timedelta(days=cfg["return_lead_days"])
                if best and best[1] / 90.0 * days >= surplus:
                    action = f"Transfer {_qty(surplus)} of lot {lot_no} from {here} to {self.names.get(best[0], best[0])} (uses {best[1] / 90.0:.1f}/day) by {(as_of + timedelta(days=7)).isoformat()}"
                    rec, due = v, as_of + timedelta(days=7)
                else:
                    when = ret_by.isoformat() if ret_by > as_of else "immediately"
                    action = f"Return {_qty(surplus)} of lot {lot_no} at {here} to the supplier for credit {('by ' + when) if when != 'immediately' else when} ({cfg['return_lead_days']} days before expiry)"
                    rec, due = v * cfg["return_credit_rate"], max(ret_by, as_of + timedelta(days=1))
                self.add("IN-EXP", kind="near_expiry_surplus", title=f"Lot expiring in {days} days with surplus stock: {desc}", value=v,
                         value_type="STOCK", recoverable=rec, action=action, due=due.isoformat(),
                         evidence=dict(ev, days_to_expiry=days, projected_use=round(usable, 1), surplus=surplus,
                                       transfer_to=self.names.get(best[0], best[0]) if best else None),
                         ref={"lot": lot_id})
        self.area["IN-EXP"] = {"exposure": stock_value, "leakage": leak, "kpi_value": 1 - leak / stock_value if stock_value else 1.0}

    def dead_stock(self):
        cfg, as_of = self.cfg, self.as_of
        horizon = (as_of + timedelta(days=cfg["expiry_horizon_days"])).isoformat()
        last_issue = {(r[0], r[1]): r[2] for r in self.db.execute(
            "SELECT item_id, location_id, MAX(movement_date) FROM movement WHERE movement_type = 'ISSUE' AND movement_date <= ? "
            "GROUP BY item_id, location_id", (as_of.isoformat(),))}
        recent = self._issues(cfg["dead_stock_days"])
        cutoff = (as_of - timedelta(days=cfg["dead_stock_days"])).isoformat()
        combos = {}
        total = 0.0
        for lot_id, item, loc, lot_no, exp, qty, cost, desc in self._lots():
            total += qty * cost
            if exp and exp <= horizon:
                continue  # expired or near expiry: counted in IN-EXP
            c = combos.setdefault((item, loc), {"qty": 0.0, "value": 0.0, "desc": desc, "lots": []})
            c["qty"] += qty
            c["value"] += qty * cost
            c["lots"].append(lot_no)
        leak = 0.0
        for (item, loc), c in combos.items():
            li = last_issue.get((item, loc))
            if (li is not None and li > cutoff) or c["value"] <= cfg["dead_stock_min_value"]:
                continue
            leak += c["value"]
            here = self.names.get(loc, loc)
            users = sorted(((q, l2) for (it2, l2), (q, _) in recent.items() if it2 == item and l2 != loc), reverse=True)
            if users:
                action = f"Move {_qty(c['qty'])} to {self.names.get(users[0][1], users[0][1])}, which issued {_qty(users[0][0])} in the last {cfg['dead_stock_days']} days; remove from the PAR list at {here}"
            else:
                action = f"Return {_qty(c['qty'])} to the supplier or convert to consignment; remove from the PAR list at {here}"
            self.add("IN-DEAD", kind="dead_stock", title=f"No issue for {cfg['dead_stock_days']}+ days: {c['desc']}", value=c["value"],
                     value_type="STOCK", recoverable=c["value"] * cfg["dead_stock_cash_realisation"], confidence="Medium",
                     action=action, due=(as_of + timedelta(days=30)).isoformat(),
                     evidence={"item": item, "location": here, "qty_on_hand": c["qty"], "lots": c["lots"], "last_issue": li},
                     ref={"item": item, "location": loc})
        self.area["IN-DEAD"] = {"exposure": total, "leakage": leak, "kpi_value": 1 - leak / total if total else 1.0}

    # -- controlled drugs --------------------------------------------------------------------
    def controlled(self):
        cfg, as_of = self.cfg, self.as_of
        win = timedelta(hours=cfg["cd_window_hours"])
        rows = self.db.execute("""SELECT t.txn_id, t.location_id, t.item_id, t.staff_id, t.txn_type, t.qty, t.txn_time, t.witness_id,
                                         t.encounter_id, COALESCE(i.unit_cost, 0), i.description
                                  FROM cd_transaction t LEFT JOIN item i ON i.item_id = t.item_id
                                  ORDER BY t.txn_time, t.txn_id""").fetchall()
        groups = {}
        withdrawals = 0
        counts = {}
        for r in rows:
            if not r[6]:
                continue
            groups.setdefault((r[3], r[2], r[8] or ""), []).append(r)
            if r[4] == "WITHDRAW":
                withdrawals += 1
                counts.setdefault(r[1], {}).setdefault(r[3], 0)
                counts[r[1]][r[3]] += 1
        n_disc = 0
        for key, evs in groups.items():
            open_w = []
            for r in evs:
                t = datetime.fromisoformat(r[6])
                if r[4] == "WITHDRAW":
                    open_w.append([r, r[5] or 0.0, t])
                    continue
                if r[4] == "WASTE" and not r[7]:
                    n_disc += 1
                    self.add("CD-REC", kind="unwitnessed_waste", title=f"Controlled-drug waste with no witness: {r[10]}",
                             value=(r[5] or 0) * r[9], value_type="RISK", recoverable=0.0, severity="high",
                             action="Obtain a retrospective witness statement within the shift; review at the next diversion committee",
                             due=(t + timedelta(hours=cfg["cd_escalate_hours"])).date().isoformat(),
                             evidence={"txn": r[0], "cabinet": self.names.get(r[1], r[1]), "item": r[2], "staff": r[3], "qty": r[5],
                                       "time": r[6], "encounter": r[8]}, ref={"txn": r[0]})
                if r[4] in ("ADMINISTER", "WASTE", "RETURN"):
                    rem = r[5] or 0.0
                    for w in open_w:
                        if rem <= 0:
                            break
                        if w[1] > 0 and w[2] <= t <= w[2] + win:
                            use = min(w[1], rem)
                            w[1] -= use
                            rem -= use
            for w, rem, t in open_w:
                if rem <= 1e-9:
                    continue
                n_disc += 1
                age_h = (datetime.combine(as_of, datetime.min.time()) - t).total_seconds() / 3600
                esc = age_h > cfg["cd_escalate_hours"]
                self.add("CD-REC", kind="unreconciled_withdrawal",
                         title=f"Withdrawal not reconciled within {cfg['cd_window_hours']} h: {w[10]}", value=rem * w[9], value_type="RISK",
                         recoverable=0.0, severity="high",
                         action=(f"Resolve within the shift: document administration, witnessed waste or return of {_qty(rem)} of {_qty(w[5])}"
                                 + ("; open more than 72 h: escalate to the diversion committee for retrospective review" if esc else "")),
                         due=(t + win).date().isoformat(),
                         evidence={"txn": w[0], "cabinet": self.names.get(w[1], w[1]), "item": w[2], "staff": w[3], "withdrawn": w[5],
                                   "unreconciled": rem, "time": w[6], "encounter": w[8], "escalated": esc}, ref={"txn": w[0]})
        for loc, per in counts.items():
            if len(per) < 5:
                continue
            vals = list(per.values())
            med = statistics.median(vals)
            mad = statistics.median([abs(v - med) for v in vals])
            if mad == 0:
                mad = statistics.mean([abs(v - med) for v in vals]) * 1.2533 or 1.0
            for staff, n in per.items():
                z = 0.6745 * (n - med) / mad
                if z >= cfg["cd_robust_z"]:
                    self.add("CD-REC", kind="withdrawal_outlier",
                             title=f"Withdrawal count outlier at {self.names.get(loc, loc)} (robust z = {z:.1f})", value=0.0,
                             value_type="RISK", recoverable=0.0, severity="medium", confidence="Signal",
                             action="Confidential pattern review by the diversion committee: this is a signal, not an accusation",
                             due=(as_of + timedelta(days=14)).isoformat(),
                             evidence={"staff": staff, "cabinet": self.names.get(loc, loc), "withdrawals": n, "peer_median": med,
                                       "robust_z": round(z, 2), "peers": len(per)}, ref={"staff": staff, "location": loc})
        self.area["CD-REC"] = {"exposure": withdrawals, "leakage": n_disc, "kpi_value": 1 - n_disc / withdrawals if withdrawals else 1.0}


def _qty(x):
    return str(int(x)) if float(x).is_integer() else f"{x:.2f}"


def run(store, areas, as_of=None, cfg=None, readiness=None):
    """Run the selected areas. readiness: list from Mapping.readiness(); areas not ready are skipped."""
    cfg = merged_cfg(cfg)
    as_of = as_of or date.today()
    if isinstance(as_of, str):
        as_of = date.fromisoformat(as_of)
    ready = {r["area"]: r for r in (readiness or [])}
    r = Run(store, as_of, cfg)
    steps, skipped = [], {}
    wanted = [a for a in areas if a in AREA_BY_ID]
    for a in wanted:
        if a in ready and not ready[a]["ready"]:
            skipped[a] = "missing " + ", ".join(ready[a]["missing"])
    todo = [a for a in wanted if a not in skipped]
    rev = [a for a in todo if a.startswith("RC-")]
    plan = []
    if rev:
        plan.append(("Revenue integrity rules (" + ", ".join(rev) + ")", lambda: r.revenue(set(rev))))
    for a, fn in (("PP-CON", r.contract), ("PP-DUP", r.duplicates), ("IN-EXP", r.expiry), ("IN-DEAD", r.dead_stock),
                  ("CD-REC", r.controlled)):
        if a in todo:
            plan.append((AREA_BY_ID[a]["name"] + f" ({a})", fn))
    for label, fn in plan:
        t0 = time.time()
        before = len(r.findings)
        fn()
        steps.append({"step": label, "detail": f"{len(r.findings) - before} finding(s)", "seconds": round(time.time() - t0, 3)})
    order = {a["id"]: i for i, a in enumerate(AREAS)}
    sev_rank = {"critical": 0, "high": 1, "medium": 2, "low": 3}
    r.findings.sort(key=lambda f: (order[f["area"]], sev_rank[f["severity"]], -f["value"]))
    for i, f in enumerate(r.findings, 1):
        f["finding_id"] = f"F{i:05d}"
    area_rows = []
    for a in AREAS:
        row = {"id": a["id"], "name": a["name"], "family": a["family"], "question": a["question"], "owner": a["owner"],
               "kpi_label": a["kpi"], "selected": a["id"] in wanted}
        fs = [f for f in r.findings if f["area"] == a["id"]]
        if a["id"] in skipped:
            row.update(status="skipped", reason=skipped[a["id"]], score=None, findings=0, value=0.0, recoverable=0.0)
        elif a["id"] not in wanted:
            row.update(status="not selected", reason="", score=None, findings=0, value=0.0, recoverable=0.0)
        else:
            st = r.area.get(a["id"], {"exposure": 0, "leakage": 0, "kpi_value": 1.0})
            rate = (st["leakage"] / st["exposure"]) if st["exposure"] else 0.0
            row.update(status="run", reason="", findings=len(fs), value=round(sum(f["value"] for f in fs), 2),
                       recoverable=round(sum(f["recoverable"] for f in fs), 2), exposure=round(st["exposure"], 2),
                       kpi_value=round(st["kpi_value"], 4), score=score_of(rate),
                       critical=sum(1 for f in fs if f["severity"] == "critical"))
        area_rows.append(row)
    return {"as_of": as_of.isoformat(), "findings": r.findings, "areas": area_rows, "steps": steps, "cfg": cfg,
            "revenue_window": getattr(r, "rev_window", None)}
