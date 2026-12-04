#!/usr/bin/env python3
"""Synthetic hospital generator for the SmartAudit Desktop sandbox.

Builds one fictional hospital (fixed seed) and writes it five ways, shaped like SAP S/4HANA + IS-H,
Oracle Health + EBS, Epic Clarity, Infor CloudSuite and a home-grown HIS. Each schema uses its
vendor's code lists, date style, flag style and ID formats, carries decoy price columns, one site
customisation (SAP, Epic, Infor), a patient table and a job-log table.

Planted faults are listed in sandbox_data/_answer_key.csv (base identifiers; see fmt()) and the
correct canonical mapping for every schema in sandbox_data/_mapping_key.json.

All hospital, patient, staff, supplier and price data is fictional.

Usage:  python synth/generate_hospital.py [--out DIR] [--flavour NAME ...]
"""

import argparse
import csv
import json
import math
import os
import random
import sqlite3
import sys
import time
from datetime import date, datetime, timedelta

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)

from smartaudit_desktop import canonical, vendors  # noqa: E402

SEED = 20261204
AS_OF = date(2026, 11, 30)
START = date(2025, 12, 1)
FLAVOURS = ["sap_s4hana", "oracle_health", "epic_clarity", "infor_cloudsuite", "homegrown_his"]


def d2dt(d, h=0, m=0, s=0):
    return datetime(d.year, d.month, d.day, h, m, s)


# ---------------------------------------------------------------------------------------------
# 1. Base hospital (canonical shape, base identifiers)
# ---------------------------------------------------------------------------------------------

IMPLANT_NAMES = ["Biological heart valve", "Mechanical heart valve", "Hip stem cemented", "Acetabular cup", "Knee femoral component",
                 "Tibial tray", "Coronary stent DES", "Pacemaker dual chamber", "ICD single chamber", "Spinal fusion cage",
                 "Pedicle screw", "Locking plate 8-hole", "Intramedullary nail", "Intraocular lens", "Hernia mesh",
                 "Vascular graft", "Shoulder humeral head", "Cochlear electrode", "Breast tissue expander", "Bone anchor"]
IMPLANT_SIZES = ["19mm", "21mm", "23mm"]
SUPPLY_NAMES = ["Suture polyglactin", "Suture nylon", "Foley catheter", "Central line kit", "IV cannula", "Wound dressing foam",
                "Surgical drape pack", "Skin stapler", "Laparoscopic trocar", "Electrosurgical pencil", "Suction tubing",
                "Endotracheal tube", "Laryngeal mask", "Arterial line kit", "Chest drain", "Haemostatic gauze", "Bone wax",
                "Specimen pot", "Syringe 10ml", "Gloves sterile", "Gown reinforced", "Irrigation set", "Urine bag",
                "Oxygen mask", "Nebuliser kit", "Feeding tube", "Tourniquet cuff", "Ligating clips", "Biopsy needle",
                "Epidural kit", "Pressure transducer", "Negative pressure dressing", "Ostomy pouch", "Cast padding",
                "Splint forearm", "Blood giving set", "Infusion pump set", "Wound drain", "Mesh fixation tacker",
                "Ultrasound probe cover", "Cautery tip", "Sterile tape", "Hydrocolloid dressing", "Tracheostomy tube"]
SUPPLY_VARIANTS = ["small", "medium", "large", "adult", "paediatric"]
DRUG_NAMES = ["Ceftriaxone 1g vial", "Meropenem 1g vial", "Vancomycin 500mg vial", "Piperacillin-tazobactam 4.5g", "Enoxaparin 40mg",
              "Heparin 5000IU", "Ondansetron 4mg", "Dexamethasone 8mg", "Paracetamol IV 1g", "Pantoprazole 40mg vial",
              "Albumin 20% 100ml", "Immunoglobulin 10g", "Alteplase 50mg", "Tranexamic acid 1g", "Rituximab 500mg",
              "Trastuzumab 150mg", "Bevacizumab 400mg", "Pembrolizumab 100mg", "Insulin glargine pen", "Amiodarone 150mg",
              "Noradrenaline 4mg", "Propofol 1% 50ml", "Rocuronium 50mg", "Sugammadex 200mg", "Levetiracetam 500mg",
              "Caspofungin 50mg", "Epoetin 4000IU", "Filgrastim 30MU", "Iron sucrose 100mg", "Octreotide 100mcg",
              "Magnesium sulfate 2g", "Potassium chloride 20mmol", "Gentamicin 80mg", "Metronidazole 500mg", "Clindamycin 600mg",
              "Fluconazole 200mg", "Furosemide 20mg", "Esomeprazole 40mg", "Hydrocortisone 100mg", "Salbutamol neb 5mg"]
DRUG_FORMS = ["", " (brand B)"]
CONTROLLED_NAMES = ["Morphine 10mg/ml amp", "Fentanyl 100mcg/2ml", "Oxycodone 5mg tab", "Midazolam 5mg/ml", "Hydromorphone 2mg/ml",
                    "Ketamine 50mg/ml", "Diazepam 10mg/2ml", "Pethidine 50mg/ml", "Methadone 10mg/ml", "Remifentanil 1mg",
                    "Alfentanil 1mg/2ml", "Tramadol 100mg/2ml", "Lorazepam 4mg/ml", "Buprenorphine 300mcg", "Codeine 30mg tab",
                    "Sufentanil 50mcg", "Phenobarbital 200mg", "Clonazepam 1mg/ml", "Oxycodone 10mg/ml", "Morphine 30mg MR tab"]
OTHER_NAMES = ["Linen pack", "Patient gown", "Bed pad", "Sharps bin 5L", "Clinical waste bag", "Thermometer probe cover",
               "Label roll", "Wristband printer roll", "Hand rub 500ml", "Wipes detergent"]

SUPPLIER_A = ["Northbridge", "Alderwick", "Coastmere", "Halloway", "Stonebrook", "Brightwater", "Kestrel", "Fernhollow", "Ravensby",
              "Oakhurst", "Larkspur", "Tidewell", "Ashcombe", "Wrenfield", "Marlowe", "Thistledown", "Greywater", "Pennant",
              "Silverbirch", "Holloway Vale", "Quarrybank", "Elmstead", "Briarcliff", "Westmarch", "Juniper Row", "Copperleaf",
              "Dunmore", "Harrowgate", "Bellhaven", "Foxley"]
SUPPLIER_B = ["Orthopaedic Systems", "Cardio Devices", "Surgical Supply", "Medical Consumables", "Clinical Products",
              "Pharma Distribution", "Healthcare Logistics", "Wound Care", "Specialty Pharma", "Hospital Supplies"]
FIRST = ["Alex", "Sam", "Jordan", "Robin", "Morgan", "Casey", "Taylor", "Jamie", "Avery", "Riley", "Quinn", "Rowan", "Drew", "Ellis",
         "Harper", "Jules", "Kai", "Lee", "Noel", "Sasha"]
LAST = ["Ashdown", "Brightley", "Carrow", "Dunsby", "Elmore", "Fenwick", "Garside", "Hollis", "Ingram", "Jessop", "Kellet",
        "Lowther", "Marsh", "Norbury", "Orwell", "Pickering", "Quayle", "Rudd", "Sowerby", "Tindall"]
STREETS = ["Mill Lane", "Station Road", "Church Street", "Park Avenue", "Orchard Way", "Riverside", "High Street", "Elm Close"]


class Hospital:
    def __init__(self, seed=SEED):
        self.r = random.Random(seed)
        self.answer = []
        self.build_master()
        self.build_encounters()
        self.build_usage_and_charges()
        self.build_procurement()
        self.build_inventory()
        self.build_cd()
        self.plant_revenue()
        self.plant_procurement()
        self.plant_inventory()
        self.plant_cd()

    # -- master data -------------------------------------------------------------------------
    def build_master(self):
        r = self.r
        self.suppliers = []
        for i in range(30):
            self.suppliers.append({"supplier_id": i + 1,
                                   "name": f"{SUPPLIER_A[i]} {SUPPLIER_B[i % len(SUPPLIER_B)]} Ltd",
                                   "tax_id": f"TX{r.randrange(10**8, 10**9)}",
                                   "_bank": f"GB{r.randrange(10, 99)}FAKE{r.randrange(10**13, 10**14)}"})
        self.items, self.charge_master = [], []
        iid = 100001

        def add_item(desc, cat, uom, cost, chargeable, controlled, code_prefix, markup):
            nonlocal iid
            code = None
            if chargeable:
                code = f"{code_prefix}{len([c for c in self.charge_master if c['charge_code'].startswith(code_prefix)]) + 1001}"
                self.charge_master.append({"charge_code": code, "description": desc, "list_price": round(cost * markup, 2),
                                           "effective_from": date(2025, 1, 1) + timedelta(days=r.randrange(0, 300))})
            it = {"item_id": iid, "description": desc, "category": cat, "uom": uom, "unit_cost": round(cost, 2),
                  "chargeable": chargeable, "charge_code": code, "controlled": controlled,
                  "gtin": "0" + "".join(str(r.randrange(10)) for _ in range(13))}
            self.items.append(it)
            iid += 1
            return it

        n = 0
        for name in IMPLANT_NAMES:
            for size in IMPLANT_SIZES:
                n += 1
                add_item(f"{name} {size}", "IMPLANT", "EA", r.uniform(600, 8000), True, False, "L", r.uniform(2.3, 3.1))
        for name in SUPPLY_NAMES:
            for v in SUPPLY_VARIANTS:
                charge = r.random() < 0.55
                cost = r.uniform(15, 450) if charge else r.uniform(1.5, 60)
                add_item(f"{name} {v}", "SUPPLY", r.choice(["EA", "EA", "BX", "PK"]), cost, charge, False, "S", 3.0)
        for name in DRUG_NAMES:
            for form in DRUG_FORMS:
                expensive = r.random() < 0.35
                cost = r.uniform(250, 3000) if expensive else r.uniform(3, 120)
                add_item(name + form, "DRUG", r.choice(["VL", "AMP", "EA"]), cost, r.random() < 0.8, False, "D", r.uniform(2.6, 3.4))
        for name in CONTROLLED_NAMES:
            add_item(name, "DRUG", r.choice(["AMP", "TAB"]), r.uniform(1.5, 40), True, True, "D", 3.0)
        for name in OTHER_NAMES:
            for v in ("std", "bulk"):
                add_item(f"{name} {v}", "OTHER", "EA", r.uniform(1, 30), False, False, "X", 1)
        for i in range(100):
            self.charge_master.append({"charge_code": f"P{4001 + i}", "description": f"Service / procedure fee {4001 + i}",
                                       "list_price": round(r.uniform(90, 4800), 2), "effective_from": date(2025, 1, 1)})
        self.item_by_id = {i["item_id"]: i for i in self.items}
        self.cm_by_code = {c["charge_code"]: c for c in self.charge_master}
        self.implants = [i for i in self.items if i["category"] == "IMPLANT"]
        self.supplies = [i for i in self.items if i["category"] == "SUPPLY"]
        self.drugs = [i for i in self.items if i["category"] == "DRUG" and not i["controlled"]]
        self.controlled = [i for i in self.items if i["controlled"]]
        self.others = [i for i in self.items if i["category"] == "OTHER"]
        # supplier per item
        for it in self.items:
            if it["category"] == "IMPLANT":
                it["_supplier"] = r.randrange(1, 9)
            elif it["category"] in ("SUPPLY", "OTHER"):
                it["_supplier"] = r.randrange(9, 23)
            else:
                it["_supplier"] = r.randrange(23, 31)

        locs = [("Main Store", "STORE"), ("Theatre Store", "STORE"), ("Main Pharmacy", "PHARMACY"), ("Satellite Pharmacy", "PHARMACY")]
        locs += [(f"Operating Theatre {i}", "THEATRE") for i in range(1, 5)]
        wards = ["Surgical Ward A", "Surgical Ward B", "Medical Ward C", "Medical Ward D", "Cardiology Ward E", "Orthopaedic Ward F",
                 "Intensive Care G", "Oncology Ward H"]
        locs += [(w, "WARD") for w in wards]
        locs += [(f"CD Cabinet {w.split()[-1]}", "CABINET") for w in wards[:6]]
        self.locations = [{"location_id": f"LC{i + 1:03d}", "name": n, "location_type": t} for i, (n, t) in enumerate(locs)]
        self.loc_by_type = {}
        for l in self.locations:
            self.loc_by_type.setdefault(l["location_type"], []).append(l["location_id"])
        self.cabinet_ward = {c: self.loc_by_type["WARD"][k] for k, c in enumerate(self.loc_by_type["CABINET"])}
        self.staff = [f"N{i:04d}" for i in range(1, 301)]

    # -- encounters ----------------------------------------------------------------------------
    def build_encounters(self):
        r = self.r
        self.encounters, self.patients = [], []
        for p in range(1, 3201):
            self.patients.append({"patient_id": p, "name": f"{r.choice(FIRST)} {r.choice(LAST)}",
                                  "first": r.choice(FIRST), "last": r.choice(LAST),
                                  "dob": date(1935, 1, 1) + timedelta(days=r.randrange(0, 31000)),
                                  "addr": f"{r.randrange(1, 200)} {r.choice(STREETS)}, Fictionton",
                                  "phone": f"0700 {r.randrange(100000, 999999)}"})
        span = (AS_OF - START).days + 15
        for e in range(1, 6001):
            surgical = r.random() < 0.38
            admit = START - timedelta(days=15) + timedelta(days=r.randrange(0, span - 4))
            los = r.randrange(1, 7) if surgical else r.randrange(0, 11)
            disch = min(admit + timedelta(days=los), AS_OF - timedelta(days=1))
            payer = r.choices(["PUBLIC", "PRIVATE", "SELF_PAY"], weights=[50, 35, 15])[0]
            ward = r.choice(self.loc_by_type["WARD"])
            self.encounters.append({"encounter_id": e, "payer_class": payer, "admit_date": admit, "discharge_date": disch,
                                    "location_id": ward, "_surgical": surgical, "_patient": r.randrange(1, 3201)})
        # three charity encounters: HIS stores a rare payer code that sampling can miss
        charity = [e for e in self.encounters if e["payer_class"] == "SELF_PAY"][:3]
        for e in charity:
            e["_his_payer"] = "CHAR"
        self.enc_by_id = {e["encounter_id"]: e for e in self.encounters}

    # -- usage and charges ---------------------------------------------------------------------
    def build_usage_and_charges(self):
        r = self.r
        self.case_usage, self.charge_lines = [], []
        theatre_supplies = self.supplies[:120]
        uid = cid = 0
        for e in self.encounters:
            stay = max(0, (e["discharge_date"] - e["admit_date"]).days)
            chosen = []
            if e["_surgical"]:
                if r.random() < 0.30:
                    chosen.append((r.choice(self.implants), r.choice([1, 1, 1, 2])))
                for it in r.sample(theatre_supplies, r.randrange(3, 7)):
                    chosen.append((it, r.randrange(1, 7)))
                for it in r.sample(self.drugs, r.randrange(1, 3)):
                    chosen.append((it, r.randrange(1, 5)))
            else:
                for it in r.sample(self.supplies, r.randrange(2, 5)):
                    chosen.append((it, r.randrange(1, 7)))
                for it in r.sample(self.drugs, r.randrange(1, 5)):
                    chosen.append((it, r.randrange(1, 6)))
            for it, qty in chosen:
                uid += 1
                ud = e["admit_date"] + timedelta(days=(0 if e["_surgical"] else r.randrange(0, stay + 1)))
                ud = min(ud, e["discharge_date"])
                self.case_usage.append({"usage_id": uid, "encounter_id": e["encounter_id"], "item_id": it["item_id"], "qty": qty,
                                        "usage_date": ud, "staff_id": r.choice(self.staff[72:])})
                if it["chargeable"]:
                    cid += 1
                    self.charge_lines.append({"charge_id": cid, "encounter_id": e["encounter_id"], "charge_code": it["charge_code"],
                                              "qty": qty, "unit_price": self.cm_by_code[it["charge_code"]]["list_price"],
                                              "charge_date": min(ud + timedelta(days=r.randrange(0, 2)), AS_OF - timedelta(days=1)),
                                              "_usage": uid})
            for _ in range(r.randrange(1, 4)):
                cid += 1
                cm = self.charge_master[-100 + r.randrange(100)]
                self.charge_lines.append({"charge_id": cid, "encounter_id": e["encounter_id"], "charge_code": cm["charge_code"],
                                          "qty": 1, "unit_price": cm["list_price"], "charge_date": e["discharge_date"]})

    # -- contracts and invoices ----------------------------------------------------------------
    def contract_for(self, item, d):
        p1 = item["unit_cost"]
        return p1 if d < date(2026, 6, 1) else round(p1 * 1.03, 2)

    def build_procurement(self):
        r = self.r
        self.contract_prices = []
        for it in self.items:
            self.contract_prices.append({"supplier_id": it["_supplier"], "item_id": it["item_id"], "contract_price": it["unit_cost"],
                                         "valid_from": date(2025, 6, 1), "valid_to": date(2026, 5, 31)})
            self.contract_prices.append({"supplier_id": it["_supplier"], "item_id": it["item_id"],
                                         "contract_price": round(it["unit_cost"] * 1.03, 2),
                                         "valid_from": date(2026, 6, 1), "valid_to": date(2027, 5, 31)})
        by_sup = {}
        for it in self.items:
            by_sup.setdefault(it["_supplier"], []).append(it)
        prefixes = ["INV", "SI", "NB", "AW", "CM", "HV", "ST", "BW", "KS", "FH"]
        self.invoice_lines = []
        seen = {}
        n = 10000
        span = (AS_OF - START).days
        for k in range(1150):
            sup = r.randrange(1, 31)
            d = START + timedelta(days=r.randrange(0, span - 1))
            n += r.randrange(1, 9)
            inv_no = f"{prefixes[sup % len(prefixes)]}-{n}"
            paid = (AS_OF - d).days > 30 and r.random() < 0.97
            lines = r.sample(by_sup[sup], min(len(by_sup[sup]), r.choice([1, 1, 2, 3, 4, 5])))
            for ln, it in enumerate(lines, 1):
                price = self.contract_for(it, d)
                for _ in range(50):
                    qty = r.randrange(1, 6) if it["category"] == "IMPLANT" else r.randrange(5, 101)
                    key = (sup, it["item_id"], qty, price)
                    clash = any(abs((d - od).days) <= 5 for od in seen.get(key, []))
                    if not clash:
                        break
                seen.setdefault(key, []).append(d)
                self.invoice_lines.append({"invoice_no": inv_no, "line_no": ln, "supplier_id": sup, "item_id": it["item_id"],
                                           "qty": qty, "unit_price": price, "invoice_date": d, "paid": paid})

    # -- inventory -----------------------------------------------------------------------------
    def build_inventory(self):
        r = self.r
        T = self.loc_by_type
        combos = []
        for it in self.supplies + self.others:
            combos.append((it, T["STORE"][0]))
        for it in self.implants + self.supplies[:60]:
            combos.append((it, T["STORE"][1]))
        for it in self.drugs + self.controlled:
            combos.append((it, T["PHARMACY"][0]))
        for it in r.sample(self.drugs, 50):
            combos.append((it, T["PHARMACY"][1]))
        for loc in T["THEATRE"]:
            for it in r.sample(self.supplies[:120], 30) + r.sample(self.implants, 10):
                combos.append((it, loc))
        for loc in T["WARD"]:
            for it in r.sample(self.supplies, 25) + r.sample(self.drugs, 15):
                combos.append((it, loc))
        for cab in T["CABINET"]:
            for it in self.controlled + r.sample(self.drugs, 5):
                combos.append((it, cab))
        self.stock_lots, self.movements = [], []
        self.stocked = set()
        self.combo_rate = {}
        lid = mid = 0
        for it, loc in combos:
            self.stocked.add((it["item_id"], loc))
            if it["category"] == "IMPLANT":
                rate = r.uniform(0.05, 0.3)
            elif it["category"] == "DRUG":
                rate = r.uniform(0.3, 4)
            else:
                rate = r.uniform(0.5, 5)
            self.combo_rate[(it["item_id"], loc)] = rate
            lots = []
            for _ in range(r.choice([1, 1, 2])):
                lid += 1
                qty = max(1, round(rate * r.uniform(20, 55)))
                lot = {"lot_id": lid, "item_id": it["item_id"], "location_id": loc,
                       "lot_no": f"LN{r.randrange(16**6, 16**7):X}", "expiry_date": AS_OF + timedelta(days=r.randrange(200, 900)),
                       "qty_on_hand": qty, "unit_cost": it["unit_cost"]}
                self.stock_lots.append(lot)
                lots.append(lot)
            # issues, newest first, last issue within 25 days
            d = AS_OF - timedelta(days=r.randrange(0, 25))
            while d >= START:
                interval = r.randrange(3, 22)
                qty = max(1, round(rate * interval))
                mid += 1
                self.movements.append({"movement_id": mid, "item_id": it["item_id"], "location_id": loc, "lot_id": lots[0]["lot_id"],
                                       "movement_type": "ISSUE", "qty": qty, "movement_date": d})
                d -= timedelta(days=interval)
            # receipts at stores and pharmacies, transfers elsewhere
            mtype = "RECEIPT" if loc in T["STORE"] + T["PHARMACY"] else "TRANSFER"
            d = AS_OF - timedelta(days=r.randrange(5, 40))
            while d >= START:
                interval = r.randrange(20, 60)
                mid += 1
                self.movements.append({"movement_id": mid, "item_id": it["item_id"], "location_id": loc, "lot_id": lots[-1]["lot_id"],
                                       "movement_type": mtype, "qty": max(1, round(rate * interval)), "movement_date": d})
                d -= timedelta(days=interval)
        for _ in range(400):
            m = dict(r.choice(self.movements))
            mid += 1
            m["movement_id"] = mid
            m["movement_type"] = r.choice(["ADJUST", "ADJUST", "RETURN", "WRITE_OFF"])
            m["qty"] = r.randrange(1, 5)
            m["movement_date"] = START + timedelta(days=r.randrange(0, 360))
            self.movements.append(m)
        self._lid, self._mid = lid, mid

    # -- controlled drugs ----------------------------------------------------------------------
    def build_cd(self):
        r = self.r
        self.cd = []
        enc_by_ward = {}
        for e in self.encounters:
            if e["admit_date"] >= START:
                enc_by_ward.setdefault(e["location_id"], []).append(e)
        self.cd_pools = {}
        self.withdrawals = []
        cabinets = self.loc_by_type["CABINET"]
        for k, cab in enumerate(cabinets):
            pool = self.staff[k * 12:(k + 1) * 12]
            self.cd_pools[cab] = pool
            for j, nurse in enumerate(pool):
                count = 100 + r.randrange(-10, 11)
                if k == 2 and j == 5:
                    count = 330
                    self.outlier = (nurse, cab)
                last = {}
                made = 0
                while made < count:
                    e = r.choice(enc_by_ward[self.cabinet_ward[cab]])
                    stay_h = max(10, (e["discharge_date"] - e["admit_date"]).days * 24 + 10)
                    t = d2dt(e["admit_date"], 8) + timedelta(minutes=r.randrange(0, stay_h * 60))
                    if t.date() >= AS_OF:
                        continue
                    it = r.choice(self.controlled)
                    key = (nurse, it["item_id"], e["encounter_id"])
                    if any(abs((t - o).total_seconds()) < 24 * 3600 for o in last.get(key, [])):
                        continue
                    last.setdefault(key, []).append(t)
                    self.withdrawals.append({"location_id": cab, "item_id": it["item_id"], "staff_id": nurse, "qty": r.randrange(1, 4),
                                             "time": t, "encounter_id": e["encounter_id"], "outcome": "admin"})
                    made += 1
        for w in self.withdrawals:
            x = r.random()
            if x < 0.18 and w["qty"] >= 2:
                w["outcome"] = "admin_waste"
            elif x < 0.30:
                w["outcome"] = "return"

    def finish_cd(self):
        """Turn withdrawals (with outcomes) into cabinet transactions; ids follow time order."""
        r = self.r
        rows = []
        for w in self.withdrawals:
            pool = self.cd_pools[w["location_id"]]
            wit = r.choice([p for p in pool if p != w["staff_id"]])
            base = {"location_id": w["location_id"], "item_id": w["item_id"], "staff_id": w["staff_id"],
                    "encounter_id": w["encounter_id"], "witness_id": None}
            wd = dict(base, txn_type="WITHDRAW", qty=w["qty"], txn_time=w["time"], _w=w, _role="withdraw")
            rows.append(wd)
            later = lambda lo, hi: w["time"] + timedelta(minutes=r.randrange(lo, hi))  # noqa: E731
            o = w["outcome"]
            if o == "admin":
                rows.append(dict(base, txn_type="ADMINISTER", qty=w["qty"], txn_time=later(5, 240)))
            elif o == "admin_waste":
                rows.append(dict(base, txn_type="ADMINISTER", qty=w["qty"] - 1, txn_time=later(5, 200)))
                rows.append(dict(base, txn_type="WASTE", qty=1, txn_time=later(201, 300), witness_id=wit))
            elif o == "return":
                rows.append(dict(base, txn_type="RETURN", qty=w["qty"], txn_time=later(30, 420)))
            elif o == "missing":
                pass
            elif o == "partial":
                rows.append(dict(base, txn_type="ADMINISTER", qty=w["qty"] - 1, txn_time=later(5, 240)))
            elif o == "late":
                rows.append(dict(base, txn_type="ADMINISTER", qty=w["qty"], txn_time=later(9 * 60, 14 * 60)))
            elif o == "unwitnessed":
                rows.append(dict(base, txn_type="ADMINISTER", qty=w["qty"] - 1, txn_time=later(5, 200)))
                rows.append(dict(base, txn_type="WASTE", qty=1, txn_time=later(201, 300), witness_id=None, _uw=w))
        rows.sort(key=lambda x: (x["txn_time"], x["staff_id"]))
        for i, row in enumerate(rows, 1):
            row["txn_id"] = i
            if row.get("_role") == "withdraw":
                row["_w"]["txn_id"] = i
            if row.get("_uw"):
                row["_uw"]["waste_txn_id"] = i
        self.cd = rows

    # -- planted faults ------------------------------------------------------------------------
    def add_answer(self, area, kind, **ref):
        self.answer.append(dict(fault_id=f"P{len(self.answer) + 1:04d}", area=area, kind=kind, **ref))

    def plant_revenue(self):
        r = self.r
        charge_by_usage = {c["_usage"]: c for c in self.charge_lines if c.get("_usage")}
        used_pairs = set()
        pools = {"IMPLANT": [], "SUPPLY": [], "DRUG": []}
        for u in self.case_usage:
            it = self.item_by_id[u["item_id"]]
            if it["chargeable"] and u["usage_id"] in charge_by_usage:
                pools[it["category"]].append(u)
        to_delete = set()
        for cat, area, n in (("IMPLANT", "RC-IMP", 22), ("SUPPLY", "RC-SUP", 60), ("DRUG", "RC-DRG", 40)):
            for u in r.sample(pools[cat], n):
                c = charge_by_usage[u["usage_id"]]
                to_delete.add(c["charge_id"])
                used_pairs.add(u["usage_id"])
                self.add_answer(area, "missed_charge", encounter=u["encounter_id"], charge_code=c["charge_code"])
        cands = [u for u in pools["SUPPLY"] + pools["DRUG"] if u["qty"] >= 2 and u["usage_id"] not in used_pairs]
        for u in r.sample(cands, 30):
            c = charge_by_usage[u["usage_id"]]
            c["qty"] = u["qty"] - r.randrange(1, u["qty"])
            used_pairs.add(u["usage_id"])
            self.add_answer("RC-ACC", "short_quantity", encounter=u["encounter_id"], charge_code=c["charge_code"])
        cands = [u for u in pools["SUPPLY"] + pools["DRUG"] + pools["IMPLANT"] if u["usage_id"] not in used_pairs]
        for u in r.sample(cands, 18):
            c = charge_by_usage[u["usage_id"]]
            c["unit_price"] = round(c["unit_price"] * (1 - r.uniform(0.05, 0.3)), 2)
            used_pairs.add(u["usage_id"])
            self.add_answer("RC-ACC", "under_priced", encounter=u["encounter_id"], charge_code=c["charge_code"])
        self.charge_lines = [c for c in self.charge_lines if c["charge_id"] not in to_delete]

    def plant_procurement(self):
        r = self.r
        by_inv = {}
        for l in self.invoice_lines:
            by_inv.setdefault(l["invoice_no"], []).append(l)
        singles = [v[0] for v in by_inv.values() if len(v) == 1 and v[0]["invoice_date"] <= AS_OF - timedelta(days=8)]
        dup_src = r.sample(singles, 8)
        src_ids = {id(x) for x in dup_src}
        for l in r.sample([l for l in self.invoice_lines if id(l) not in src_ids], 45):
            l["unit_price"] = round(l["unit_price"] * (1 + r.uniform(0.02, 0.18)), 2)
            self.add_answer("PP-CON", "above_contract", invoice_no=l["invoice_no"], line_no=l["line_no"])
        suffixes = ["-A", "/1", "DUP", "B", "-COPY", "-A", "/2", "R"]
        for l, suf in zip(dup_src, suffixes):
            d = dict(l)
            d["invoice_no"] = l["invoice_no"] + suf
            d["invoice_date"] = l["invoice_date"] + timedelta(days=r.randrange(1, 6))
            d["paid"] = r.random() < 0.5
            self.invoice_lines.append(d)
            self.add_answer("PP-DUP", "duplicate_invoice", invoice_no=d["invoice_no"], line_no=d["line_no"])

    def issues_90(self, item_id, loc):
        since = AS_OF - timedelta(days=90)
        return sum(m["qty"] for m in self.movements if m["item_id"] == item_id and m["location_id"] == loc
                   and m["movement_type"] == "ISSUE" and since < m["movement_date"] <= AS_OF)

    def plant_inventory(self):
        r = self.r
        active = sorted(self.stocked)
        picks = r.sample(active, 40)
        for item_id, loc in picks[:15]:
            it = self.item_by_id[item_id]
            self._lid += 1
            qty = r.randrange(2, 30) if it["unit_cost"] < 500 else r.randrange(1, 3)
            self.stock_lots.append({"lot_id": self._lid, "item_id": item_id, "location_id": loc,
                                    "lot_no": f"LN{r.randrange(16**6, 16**7):X}", "expiry_date": AS_OF - timedelta(days=r.randrange(1, 150)),
                                    "qty_on_hand": qty, "unit_cost": it["unit_cost"]})
            self.add_answer("IN-EXP", "expired_lot", lot=self._lid)
        for item_id, loc in picks[15:40]:
            it = self.item_by_id[item_id]
            days = r.randrange(15, 86)
            projected = self.issues_90(item_id, loc) / 90.0 * days
            surplus = max(3, math.ceil(150 / max(it["unit_cost"], 1))) + r.randrange(0, 20)
            if it["unit_cost"] > 1000:
                surplus = r.randrange(1, 3)
            self._lid += 1
            self.stock_lots.append({"lot_id": self._lid, "item_id": item_id, "location_id": loc,
                                    "lot_no": f"LN{r.randrange(16**6, 16**7):X}", "expiry_date": AS_OF + timedelta(days=days),
                                    "qty_on_hand": math.ceil(projected) + surplus, "unit_cost": it["unit_cost"]})
            self.add_answer("IN-EXP", "near_expiry_surplus", lot=self._lid)
        wards = self.loc_by_type["WARD"] + self.loc_by_type["THEATRE"]
        made = 0
        while made < 26:
            it = r.choice(self.supplies + self.drugs + self.implants)
            loc = r.choice(wards)
            if (it["item_id"], loc) in self.stocked:
                continue
            self.stocked.add((it["item_id"], loc))
            qty = max(1, math.ceil(r.uniform(80, 2500) / it["unit_cost"]))
            self._lid += 1
            self.stock_lots.append({"lot_id": self._lid, "item_id": it["item_id"], "location_id": loc,
                                    "lot_no": f"LN{r.randrange(16**6, 16**7):X}", "expiry_date": AS_OF + timedelta(days=r.randrange(300, 800)),
                                    "qty_on_hand": qty, "unit_cost": it["unit_cost"]})
            for mtype, ago in (("TRANSFER", r.randrange(250, 330)), ("ISSUE", r.randrange(190, 245))):
                self._mid += 1
                self.movements.append({"movement_id": self._mid, "item_id": it["item_id"], "location_id": loc, "lot_id": self._lid,
                                       "movement_type": mtype, "qty": qty if mtype == "TRANSFER" else 1,
                                       "movement_date": AS_OF - timedelta(days=ago)})
            self.add_answer("IN-DEAD", "dead_stock", item=it["item_id"], location=loc)
            made += 1

    def plant_cd(self):
        r = self.r
        candidates = [w for w in self.withdrawals if w["outcome"] == "admin" and w["staff_id"] != self.outlier[0]]
        multi = [w for w in candidates if w["qty"] >= 2]
        partial = r.sample(multi, 8 + 19)
        chosen = {id(w) for w in partial}
        rest = [w for w in candidates if id(w) not in chosen]
        missing_late = r.sample(rest, 22)
        for w in missing_late[:15]:
            w["outcome"] = "missing"
        for w in missing_late[15:]:
            w["outcome"] = "late"
        for w in partial[:8]:
            w["outcome"] = "partial"
        for w in partial[8:]:
            w["outcome"] = "unwitnessed"
        self.finish_cd()
        for w in missing_late + partial[:8]:
            self.add_answer("CD-REC", "unreconciled_withdrawal", txn=w["txn_id"])
        for w in partial[8:]:
            self.add_answer("CD-REC", "unwitnessed_waste", txn=w["waste_txn_id"])
        self.add_answer("CD-REC", "withdrawal_outlier", staff=self.outlier[0], location=self.outlier[1])


# ---------------------------------------------------------------------------------------------
# 2. Flavours: identifiers, styles, layouts
# ---------------------------------------------------------------------------------------------

def _locn(base):
    return int(base[2:])


ID_FORMATS = {
    "sap_s4hana": {
        "item": lambda b: str(b).zfill(18), "location": lambda b: str(1000 + _locn(b)), "supplier": lambda b: str(700000 + b).zfill(10),
        "encounter": lambda b: str(4000000 + b).zfill(10), "staff": lambda b: "USR" + b[1:], "lot": lambda b: f"B{b:09d}",
        "movement": lambda b: str(4900000000 + b), "usage": lambda b: str(b).zfill(10), "charge": lambda b: str(b).zfill(8),
        "txn": lambda b: str(b).zfill(10),
    },
    "oracle_health": {
        "item": lambda b: 400000 + b, "location": lambda b: f"SUB{_locn(b):03d}", "supplier": lambda b: 7000 + b,
        "encounter": lambda b: 81000000 + b, "staff": lambda b: 20000000 + int(b[1:]), "lot": lambda b: 3000000 + b,
        "movement": lambda b: 90000000 + b, "usage": lambda b: 600000 + b, "charge": lambda b: 70000000 + b, "txn": lambda b: 1000000 + b,
    },
    "epic_clarity": {
        "item": lambda b: b, "location": lambda b: 10100000 + _locn(b), "supplier": lambda b: 900 + b,
        "encounter": lambda b: 7100000000 + b, "staff": lambda b: f"U{int(b[1:]):06d}", "lot": lambda b: 50000 + b,
        "movement": lambda b: b, "usage": lambda b: b, "charge": lambda b: 300000000 + b, "txn": lambda b: b,
    },
    "infor_cloudsuite": {
        "item": lambda b: str(b), "location": lambda b: f"L{_locn(b):04d}", "supplier": lambda b: f"V{b:05d}",
        "encounter": lambda b: f"ENC{b:07d}", "staff": lambda b: f"EMP{int(b[1:]):05d}", "lot": lambda b: f"LK{b:07d}",
        "movement": lambda b: b, "usage": lambda b: b, "charge": lambda b: b, "txn": lambda b: b,
    },
    "homegrown_his": {
        "item": lambda b: f"I{b}", "location": lambda b: b, "supplier": lambda b: f"VND{b:03d}", "encounter": lambda b: f"V26{b:06d}",
        "staff": lambda b: b, "lot": lambda b: f"LOT{b:06d}", "movement": lambda b: f"M{b:07d}", "usage": lambda b: b,
        "charge": lambda b: b, "txn": lambda b: b,
    },
}

KIND_OF = {"item_id": "item", "location_id": "location", "supplier_id": "supplier", "encounter_id": "encounter",
           "staff_id": "staff", "witness_id": "staff", "lot_id": "lot", "movement_id": "movement", "usage_id": "usage",
           "charge_id": "charge", "txn_id": "txn"}


def fmt(flavour, kind, base):
    """Base identifier -> identifier as written in that flavour's database (used by the recall check)."""
    if kind in ("charge_code", "invoice_no"):
        return base
    return ID_FORMATS[flavour][kind](base)


STYLES = {
    "sap_s4hana": {"date": lambda d: d.strftime("%Y%m%d"), "dt": lambda t: t.strftime("%Y%m%d%H%M%S"), "flag": lambda b: "X" if b else "",
                   "null": ""},
    "oracle_health": {"date": lambda d: d.isoformat(), "dt": lambda t: t.strftime("%Y-%m-%d %H:%M:%S"), "flag": lambda b: "Y" if b else "N",
                      "null": None},
    "epic_clarity": {"date": lambda d: d.strftime("%Y-%m-%d 00:00:00"), "dt": lambda t: t.strftime("%Y-%m-%d %H:%M:%S"),
                     "flag": lambda b: 1 if b else 0, "null": None},
    "infor_cloudsuite": {"date": lambda d: int(d.strftime("%Y%m%d")), "dt": lambda t: int(t.strftime("%Y%m%d%H%M%S")),
                         "flag": lambda b: "Y" if b else "N", "null": None},
    "homegrown_his": {"date": lambda d: d.isoformat(), "dt": lambda t: t.strftime("%Y-%m-%d %H:%M:%S"), "flag": lambda b: "T" if b else "F",
                      "null": None},
}

HIS_LAYOUT = {
    "supplier": ("vnd_mst", dict(supplier_id="vnd_cd", name="vnd_nm", tax_id="tax_no")),
    "charge_master": ("chg_mst", dict(charge_code="chg_cd", description="chg_desc", list_price="list_prc", effective_from="eff_dt")),
    "location": ("loc_mst", dict(location_id="loc_cd", name="loc_nm", location_type="loc_typ")),
    "item": ("itm_mst", dict(item_id="itm_cd", description="itm_desc", category="itm_cat", uom="uom_cd", unit_cost="std_cst",
                             chargeable="chg_flg", charge_code="chg_cd", controlled="ctrl_flg", gtin="gtin_no")),
    "encounter": ("visit", dict(encounter_id="visit_no", payer_class="payer_cls", admit_date="adm_dt", discharge_date="dsch_dt",
                                location_id="ward_cd")),
    "stock_lot": ("stk_lot", dict(lot_id="lot_key", item_id="itm_cd", location_id="loc_cd", lot_no="lot_no", expiry_date="exp_dt",
                                  qty_on_hand="qoh", unit_cost="lot_cst")),
    "movement": ("stk_mov", dict(movement_id="mov_no", item_id="itm_cd", location_id="loc_cd", lot_id="lot_key", movement_type="mov_typ",
                                 qty="mov_qty", movement_date="mov_dt")),
    "contract_price": ("vnd_prc", dict(supplier_id="vnd_cd", item_id="itm_cd", contract_price="ctr_prc", valid_from="vld_frm",
                                       valid_to="vld_to")),
    "invoice_line": ("inv_dtl", dict(invoice_no="inv_no", line_no="ln_no", supplier_id="vnd_cd", item_id="itm_cd", qty="inv_qty",
                                     unit_price="unit_prc", invoice_date="inv_dt", paid="paid_flg")),
    "case_usage": ("pt_usage", dict(usage_id="use_id", encounter_id="visit_no", item_id="itm_cd", qty="use_qty", usage_date="use_dt",
                                    staff_id="staff_no")),
    "charge_line": ("pt_chg", dict(charge_id="chg_id", encounter_id="visit_no", charge_code="chg_cd", qty="chg_qty", unit_price="chg_prc",
                                   charge_date="chg_dt")),
    "cd_transaction": ("cab_txn", dict(txn_id="txn_no", location_id="cab_cd", item_id="itm_cd", staff_id="staff_no", txn_type="txn_typ",
                                       qty="txn_qty", txn_time="txn_ts", witness_id="wit_staff", encounter_id="visit_no")),
}
HIS_CODES = {
    "item.category": {"IMP": "IMPLANT", "SUP": "SUPPLY", "DRG": "DRUG", "OTH": "OTHER"},
    "location.location_type": {"WRD": "WARD", "OT": "THEATRE", "PHM": "PHARMACY", "STR": "STORE", "CAB": "CABINET"},
    "movement.movement_type": {"RCV": "RECEIPT", "ISS": "ISSUE", "TRF": "TRANSFER", "ADJ": "ADJUST", "WO": "WRITE_OFF", "RTN": "RETURN"},
    "encounter.payer_class": {"GOV": "PUBLIC", "PVT": "PRIVATE", "SELF": "SELF_PAY", "CHAR": "SELF_PAY"},
    "cd_transaction.txn_type": {"WDR": "WITHDRAW", "ADM": "ADMINISTER", "WST": "WASTE", "RTN": "RETURN"},
}

# One site customisation per schema: the field lives in a column the vendor template does not predict.
CUSTOMISATIONS = {
    "sap_s4hana": ("item", "chargeable", "ZZBILLABLE"),
    "epic_clarity": ("item", "unit_cost", "SITE_UNIT_COST"),
    "infor_cloudsuite": ("item", "controlled", "SITE_NARC_FL"),
}

PATIENT_TABLES = {
    "sap_s4hana": ("NPAT", "PATNR", {"PATNR": "id", "NNAME": "last", "VNAME": "first", "GBDAT": "dob", "STRAS": "addr", "TELF1": "phone"}),
    "oracle_health": ("PERSON", "PERSON_ID", {"PERSON_ID": "id", "NAME_FULL_FORMATTED": "name", "BIRTH_DT_TM": "dob",
                                              "ADDRESS_LINE": "addr", "PHONE_NUM": "phone"}),
    "epic_clarity": ("PATIENT", "PAT_ID", {"PAT_ID": "id", "PAT_NAME": "name", "BIRTH_DATE": "dob", "ADD_LINE_1": "addr",
                                           "HOME_PHONE": "phone"}),
    "infor_cloudsuite": ("HCPATIENT", "PATIENT_NBR", {"PATIENT_NBR": "id", "LAST_NAME": "last", "FIRST_NAME": "first",
                                                      "BIRTHDATE": "dob", "ADDR1": "addr", "PHONE_NBR": "phone"}),
    "homegrown_his": ("patient", "mrn", {"mrn": "id", "pt_name": "name", "dob": "dob", "addr": "addr", "phone": "phone"}),
}
JOBLOG_TABLES = {
    "sap_s4hana": ("TBTCO", ["JOBNAME", "JOBCOUNT", "STRTDATE", "ENDDATE", "STATUS"]),
    "oracle_health": ("FND_CONCURRENT_REQUESTS", ["PROGRAM", "REQUEST_ID", "ACTUAL_START_DATE", "ACTUAL_COMPLETION_DATE", "STATUS_CODE"]),
    "epic_clarity": ("CR_STAT_EXTRACT", ["TABLE_NAME", "EXTRACT_ID", "START_TIME", "END_TIME", "STATUS"]),
    "infor_cloudsuite": ("LAWJOBLOG", ["JOB_NAME", "JOB_NBR", "START_DATE", "END_DATE", "STATUS"]),
    "homegrown_his": ("job_log", ["job_nm", "job_id", "start_ts", "end_ts", "status"]),
}


def layout(flavour):
    """canonical table -> (source table, {field: column}) for this hospital's database."""
    if flavour == "homegrown_his":
        lay = {t: (s, dict(f)) for t, (s, f) in HIS_LAYOUT.items()}
    else:
        tpl = vendors.TEMPLATES[flavour]["tables"]
        lay = {t: (spec["table"], dict(spec["fields"])) for t, spec in tpl.items()}
    if flavour in CUSTOMISATIONS:
        t, f, col = CUSTOMISATIONS[flavour]
        lay[t][1][f] = col
    return lay


def code_maps(flavour):
    """key -> {raw: canonical}"""
    return HIS_CODES if flavour == "homegrown_his" else vendors.TEMPLATES[flavour]["codes"]


def extras(flavour, h):
    """canonical table -> list of (column, fn(row)) noise and decoy columns."""
    r = random.Random(SEED + len(flavour))
    cm = h.cm_by_code
    if flavour == "sap_s4hana":
        return {
            "item": [("VERPR", lambda x: round(x["unit_cost"] * r.uniform(0.95, 1.06), 2)), ("MATKL", lambda x: f"MG{x['item_id'] % 37:02d}")],
            "supplier": [("LAND1", lambda x: "DE"), ("BANKN", lambda x: x["_bank"])],
            "invoice_line": [("WRBTR", lambda x: round(x["qty"] * x["unit_price"], 2)), ("BELNR", lambda x: None)],
            "contract_price": [("KSCHL", lambda x: "PB00")],
            "movement": [("SHKZG", lambda x: "H" if x["movement_type"] in ("ISSUE", "WRITE_OFF", "RETURN") else "S")],
            "*": [("MANDT", lambda x: "100")],
        }
    if flavour == "oracle_health":
        return {
            "item": [("LIST_PRICE_PER_UNIT", lambda x: cm[x["charge_code"]]["list_price"] if x["charge_code"] else None)],
            "charge_line": [("ITEM_EXTENDED_PRICE", lambda x: round(x["qty"] * x["unit_price"], 2))],
            "invoice_line": [("AMOUNT", lambda x: round(x["qty"] * x["unit_price"], 2))],
            "supplier": [("SEGMENT1", lambda x: f"S{x['supplier_id']:05d}"), ("BANK_ACCOUNT_NUM", lambda x: x["_bank"])],
            "*": [("CREATED_BY", lambda x: 1001)],
        }
    if flavour == "epic_clarity":
        return {
            "item": [("LAST_PRICE", lambda x: round(x["unit_cost"] * r.uniform(0.9, 1.1), 2))],
            "charge_master": [("COST_AMT", lambda x: round(x["list_price"] / 3, 2))],
            "charge_line": [("TX_AMOUNT", lambda x: round(x["qty"] * x["unit_price"], 2))],
        }
    if flavour == "infor_cloudsuite":
        return {
            "item": [("LAST_PO_COST", lambda x: round(x["unit_cost"] * r.uniform(0.9, 1.1), 2))],
            "invoice_line": [("TOT_BASE_AMT", lambda x: round(x["qty"] * x["unit_price"], 2))],
            "supplier": [("BANK_ACCT_NBR", lambda x: x["_bank"])],
            "*": [("COMPANY", lambda x: 100)],
        }
    return {
        "item": [("last_po_prc", lambda x: round(x["unit_cost"] * r.uniform(0.9, 1.15), 2))],
        "charge_master": [("cst_prc", lambda x: round(x["list_price"] / 3, 2))],
        "invoice_line": [("ln_amt", lambda x: round(x["qty"] * x["unit_price"], 2))],
        "charge_line": [("inv_no", lambda x: f"B{26000000 + x['encounter_id'] * 7 % 900000}")],
        "supplier": [("bank_acct", lambda x: x["_bank"])],
    }


def rows_for(h, table):
    return {"supplier": h.suppliers, "charge_master": h.charge_master, "location": h.locations, "item": h.items,
            "encounter": h.encounters, "stock_lot": h.stock_lots, "movement": h.movements, "contract_price": h.contract_prices,
            "invoice_line": h.invoice_lines, "case_usage": h.case_usage, "charge_line": h.charge_lines,
            "cd_transaction": h.cd}[table]


def encode(flavour, table, fdef, value, row):
    st = STYLES[flavour]
    name, ftype = fdef["name"], fdef["type"]
    if value is None:
        return st["null"] if ftype in ("fk", "text", "flag") and flavour == "sap_s4hana" else None
    if ftype in ("key", "fk") or name in ("staff_id", "witness_id"):
        kind = KIND_OF.get(name)
        if name == "charge_code" or name == "invoice_no":
            return value
        return ID_FORMATS[flavour][kind](value) if kind else value
    if ftype == "date":
        return st["date"](value)
    if ftype == "datetime":
        return st["dt"](value)
    if ftype == "flag":
        return st["flag"](value)
    if ftype == "code":
        key = f"{table}.{name}"
        if flavour == "homegrown_his" and key == "encounter.payer_class" and row.get("_his_payer"):
            return row["_his_payer"]
        rev = {}
        for raw, canon in code_maps(flavour)[key].items():
            rev.setdefault(canon, raw)
        raw = rev[value]
        if flavour in ("epic_clarity",) or (flavour == "oracle_health" and key == "movement.movement_type"):
            return int(raw)
        return raw
    if ftype == "num":
        if flavour == "oracle_health" and table == "movement" and name == "qty" and row["movement_type"] in ("ISSUE", "WRITE_OFF", "RETURN"):
            return -value
        return value
    if ftype == "int":
        return int(value)
    return value


def write_flavour(h, flavour, out_dir):
    path = os.path.join(out_dir, f"{flavour}.sqlite")
    for p in (path, path + "-journal", path + "-wal"):
        if os.path.exists(p):
            os.remove(p)
    con = sqlite3.connect(path)
    con.execute("PRAGMA journal_mode=OFF")
    con.execute("PRAGMA synchronous=OFF")
    lay = layout(flavour)
    ext = extras(flavour, h)
    pat_table, pat_key, pat_cols = PATIENT_TABLES[flavour]
    for table in canonical.ORDER:
        src, cols = lay[table]
        fdefs = canonical.TABLES[table]["fields"]
        order = [(f, cols[f["name"]]) for f in fdefs]
        extra_cols = ext.get(table, []) + ext.get("*", [])
        if table == "encounter":
            extra_cols = extra_cols + [(pat_key, lambda x: x["_patient"])]
        names = [c for _, c in order] + [c for c, _ in extra_cols]
        data = []
        for row in rows_for(h, table):
            vals = [encode(flavour, table, f, row.get(f["name"]), row) for f, _ in order]
            vals += [fn(row) for _, fn in extra_cols]
            data.append(vals)
        types = []
        for i, _ in enumerate(names):
            sample = next((d[i] for d in data if d[i] not in (None, "")), "")
            types.append("INTEGER" if isinstance(sample, int) else "REAL" if isinstance(sample, float) else "TEXT")
        con.execute(f'CREATE TABLE "{src}" (' + ", ".join(f'"{n}" {t}' for n, t in zip(names, types)) + ")")
        con.executemany(f'INSERT INTO "{src}" VALUES ({",".join("?" * len(names))})', data)
    # patient table (excluded by the privacy guard) and job log (noise)
    st = STYLES[flavour]
    pdata = []
    for p in h.patients:
        vals = []
        for col, k in pat_cols.items():
            v = p["patient_id"] if k == "id" else p[k]
            vals.append(st["date"](v) if k == "dob" else v)
        pdata.append(vals)
    con.execute(f'CREATE TABLE "{pat_table}" (' + ", ".join(f'"{c}"' for c in pat_cols) + ")")
    con.executemany(f'INSERT INTO "{pat_table}" VALUES ({",".join("?" * len(pat_cols))})', pdata)
    jt, jcols = JOBLOG_TABLES[flavour]
    r = random.Random(SEED)
    jdata = []
    for i in range(1, 366):
        d0 = d2dt(START + timedelta(days=i - 1), 1, r.randrange(0, 59))
        jdata.append([r.choice(["NIGHTLY_EXTRACT", "MRP_RUN", "BILLING_BATCH", "INTERFACE_SYNC"]), i, st["dt"](d0),
                      st["dt"](d0 + timedelta(minutes=r.randrange(5, 90))), r.choice(["F", "F", "F", "A"])])
    con.execute(f'CREATE TABLE "{jt}" (' + ", ".join(f'"{c}"' for c in jcols) + ")")
    con.executemany(f'INSERT INTO "{jt}" VALUES (?,?,?,?,?)', jdata)
    con.commit()
    con.execute("ANALYZE")
    con.commit()
    con.close()
    return path


def mapping_key(flavour):
    lay = layout(flavour)
    return {
        "vendor": "generic_sql" if flavour == "homegrown_his" else flavour,
        "database": flavour,
        "tables": {t: s for t, (s, _) in lay.items()},
        "fields": {f"{t}.{f}": [s, c] for t, (s, cols) in lay.items() for f, c in cols.items()},
        "codes": {k: dict(v) for k, v in code_maps(flavour).items()},
        "customisation": list(CUSTOMISATIONS.get(flavour, [])) or None,
    }


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--out", default=os.path.join(ROOT, "sandbox_data"))
    ap.add_argument("--flavour", action="append", choices=FLAVOURS)
    args = ap.parse_args(argv)
    os.makedirs(args.out, exist_ok=True)
    t0 = time.time()
    h = Hospital()
    for fl in args.flavour or FLAVOURS:
        p = write_flavour(h, fl, args.out)
        print(f"  {os.path.basename(p):24s} {os.path.getsize(p) / 1e6:5.1f} MB")
    with open(os.path.join(args.out, "_answer_key.csv"), "w", newline="") as fh:
        cols = ["fault_id", "area", "kind", "encounter", "charge_code", "invoice_no", "line_no", "lot", "item", "location", "txn", "staff"]
        w = csv.DictWriter(fh, fieldnames=cols)
        w.writeheader()
        for a in h.answer:
            w.writerow({c: a.get(c, "") for c in cols})
    with open(os.path.join(args.out, "_mapping_key.json"), "w") as fh:
        json.dump({fl: mapping_key(fl) for fl in FLAVOURS}, fh, indent=1)
    counts = {}
    for a in h.answer:
        counts[a["area"]] = counts.get(a["area"], 0) + 1
    rows = sum(len(rows_for(h, t)) for t in canonical.ORDER)
    print(f"Synthetic hospital: {rows:,} canonical rows, {len(h.answer)} planted faults {counts}")
    print(f"Done in {time.time() - t0:.1f}s -> {args.out}")


if __name__ == "__main__":
    main()
