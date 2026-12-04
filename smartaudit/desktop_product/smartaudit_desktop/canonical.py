"""Canonical model v3: twelve tables, 72 fields, five coded vocabularies.

Every audit rule in engine.py is written against these names only. The model builds on the
13-table v2 model from SmartAudit Connect and adds the charge master, encounter and cabinet
transactions needed for revenue work. The encounter table carries no patient identity.

Field types:
  key       primary key of the canonical table (text)
  fk        foreign key, ``ref`` names the parent "table.field"
  text      free text
  code      coded field with a fixed vocabulary (see VOCAB)
  flag      boolean (source styles X/'', Y/N, 1/0, T/F ...)
  date      calendar date
  datetime  timestamp
  num       decimal amount
  int       whole quantity
"""

from collections import OrderedDict


def F(name, ftype, required=True, ref=None, synonyms=(), pseudonymise=False, label=None):
    return {
        "name": name,
        "type": ftype,
        "required": required,
        "ref": ref,
        "synonyms": list(synonyms),
        "pseudonymise": pseudonymise,
        "label": label or name.replace("_", " "),
    }


SUP_FK = ["supplier", "vendor", "supplier id", "vendor id", "vendor code", "supplier code", "vendor number"]
ITEM_FK = ["item", "material", "item id", "item code", "item number", "material number", "supply id"]
LOC_FK = ["location", "location id", "location code", "storage location", "subinventory", "inventory location"]
ENC_FK = ["encounter", "visit", "case", "visit number", "encounter number", "encounter id", "case number", "account number"]

TABLES = OrderedDict()

TABLES["supplier"] = {
    "label": "Suppliers",
    "synonyms": ["supplier", "vendor", "vendor master", "creditor", "lifnr", "apvenmast"],
    "fields": [
        F("supplier_id", "key", synonyms=["supplier id", "vendor id", "vendor number", "vendor code", "supplier code", "lifnr", "vendor"]),
        F("name", "text", synonyms=["supplier name", "vendor name", "name", "name1", "vendor vname"]),
        F("tax_id", "text", required=False, synonyms=["tax id", "tax number", "vat number", "tin", "stcd1", "tax"]),
    ],
}

TABLES["charge_master"] = {
    "label": "Charge master",
    "synonyms": ["charge master", "chargemaster", "cdm", "charge description master", "fee schedule", "price list",
                 "service catalogue", "procedure master", "eap", "tariff"],
    "fields": [
        F("charge_code", "key", synonyms=["charge code", "cdm code", "procedure code", "service code", "tariff code", "billing code", "proc code"]),
        F("description", "text", synonyms=["charge description", "description", "procedure name", "service name", "short text"]),
        F("list_price", "num", synonyms=["list price", "charge amount", "price", "standard charge", "tariff price", "gross price", "fee"]),
        F("effective_from", "date", required=False, synonyms=["effective from", "effective date", "valid from", "start date", "begin date"]),
    ],
}

TABLES["location"] = {
    "label": "Locations",
    "synonyms": ["location", "storage location", "department", "ward", "store", "inventory location", "subinventory",
                 "cost centre", "unit"],
    "fields": [
        F("location_id", "key", synonyms=["location id", "location code", "storage location", "department id", "dept id", "lgort", "subinventory"]),
        F("name", "text", synonyms=["location name", "department name", "description", "name"]),
        F("location_type", "code", synonyms=["location type", "department type", "unit type", "type"]),
    ],
}

TABLES["item"] = {
    "label": "Items",
    "synonyms": ["item", "item master", "material", "material master", "product", "supply", "article", "itemmast", "mara"],
    "fields": [
        F("item_id", "key", synonyms=["item id", "item number", "item code", "material number", "material", "supply id", "matnr", "product id", "item"]),
        F("description", "text", synonyms=["item description", "material description", "description", "item name", "supply name", "short text", "maktx"]),
        F("category", "code", synonyms=["item category", "category", "material type", "item type", "item class", "supply type", "mtart"]),
        F("uom", "text", required=False, synonyms=["unit of measure", "uom", "base unit", "stock uom", "meins"]),
        F("unit_cost", "num", synonyms=["unit cost", "standard cost", "standard price", "cost", "average cost", "item cost", "stprs"]),
        F("chargeable", "flag", synonyms=["chargeable", "billable", "patient chargeable", "charge flag", "chargeable flag"]),
        F("charge_code", "fk", required=False, ref="charge_master.charge_code",
          synonyms=["charge code", "cdm code", "billing code", "linked charge", "procedure code"]),
        F("controlled", "flag", synonyms=["controlled", "controlled substance", "narcotic", "schedule flag", "controlled drug", "controlled flag", "narcotic flag"]),
        F("gtin", "text", required=False, synonyms=["gtin", "ean", "upc", "barcode", "global trade item number", "ean11"]),
    ],
}

TABLES["encounter"] = {
    "label": "Encounters (no patient identity)",
    "synonyms": ["encounter", "visit", "case", "admission", "hospital account", "episode", "patient encounter", "fall"],
    "fields": [
        F("encounter_id", "key", pseudonymise=True,
          synonyms=["encounter id", "encounter number", "visit number", "case number", "account number", "admission number", "csn", "falnr", "fin", "visit"]),
        F("payer_class", "code", synonyms=["payer class", "financial class", "payer type", "insurance type", "fin class", "payor class"]),
        F("admit_date", "date", synonyms=["admit date", "admission date", "start date", "arrival date", "admit"]),
        F("discharge_date", "date", synonyms=["discharge date", "end date", "discharge", "separation date"]),
        F("location_id", "fk", required=False, ref="location.location_id", synonyms=["location", "ward", "department", "unit", "nursing unit"]),
    ],
}

TABLES["stock_lot"] = {
    "label": "Stock lots",
    "synonyms": ["stock lot", "lot", "batch", "batch stock", "on hand", "onhand quantities", "stock", "inventory balance", "mchb"],
    "fields": [
        F("lot_id", "key", synonyms=["lot id", "lot key", "batch id", "stock id", "onhand id"]),
        F("item_id", "fk", ref="item.item_id", synonyms=ITEM_FK),
        F("location_id", "fk", ref="location.location_id", synonyms=LOC_FK),
        F("lot_no", "text", required=False, synonyms=["lot number", "batch number", "lot no", "batch", "charg"]),
        F("expiry_date", "date", synonyms=["expiry date", "expiration date", "best before", "use by", "shelf life expiration", "vfdat"]),
        F("qty_on_hand", "num", synonyms=["quantity on hand", "on hand", "qoh", "stock quantity", "unrestricted stock", "balance", "clabs"]),
        F("unit_cost", "num", required=False, synonyms=["unit cost", "lot cost", "cost", "standard cost"]),
    ],
}

TABLES["movement"] = {
    "label": "Stock movements",
    "synonyms": ["movement", "stock movement", "material document", "inventory transaction", "material transaction",
                 "transaction", "ictrans", "mseg", "stock transaction"],
    "fields": [
        F("movement_id", "key", synonyms=["movement id", "document number", "transaction id", "movement number", "doc number"]),
        F("item_id", "fk", ref="item.item_id", synonyms=ITEM_FK),
        F("location_id", "fk", ref="location.location_id", synonyms=LOC_FK),
        F("lot_id", "fk", required=False, ref="stock_lot.lot_id", synonyms=["lot id", "lot key", "batch id"]),
        F("movement_type", "code", synonyms=["movement type", "transaction type", "doc type", "bwart", "type"]),
        F("qty", "num", synonyms=["quantity", "qty", "movement quantity", "transaction quantity", "menge"]),
        F("movement_date", "date", synonyms=["movement date", "posting date", "transaction date", "date", "budat"]),
    ],
}

TABLES["contract_price"] = {
    "label": "Contract prices",
    "synonyms": ["contract price", "contract", "agreement", "vendor agreement", "price agreement", "condition", "a016",
                 "povagrmtln", "vendor price"],
    "fields": [
        F("supplier_id", "fk", ref="supplier.supplier_id", synonyms=SUP_FK),
        F("item_id", "fk", ref="item.item_id", synonyms=ITEM_FK),
        F("contract_price", "num", synonyms=["contract price", "agreed price", "net price", "condition amount", "price"]),
        F("valid_from", "date", synonyms=["valid from", "effective date", "start date", "begin date", "datab"]),
        F("valid_to", "date", synonyms=["valid to", "end date", "expiry date", "datbi"]),
    ],
}

TABLES["invoice_line"] = {
    "label": "Supplier invoice lines",
    "synonyms": ["invoice line", "invoice", "supplier invoice", "ap invoice", "invoice detail", "invoice lines", "rseg", "mainvdtl"],
    "fields": [
        F("invoice_no", "text", synonyms=["invoice number", "invoice no", "invoice num", "document number", "belnr", "invoice"]),
        F("line_no", "int", required=False, synonyms=["line number", "line no", "item number", "buzei", "line"]),
        F("supplier_id", "fk", ref="supplier.supplier_id", synonyms=SUP_FK),
        F("item_id", "fk", ref="item.item_id", synonyms=ITEM_FK),
        F("qty", "num", synonyms=["quantity", "qty", "invoiced quantity", "quantity invoiced", "invoice quantity", "menge"]),
        F("unit_price", "num", synonyms=["unit price", "invoice price", "price", "net price"]),
        F("invoice_date", "date", synonyms=["invoice date", "document date", "bldat", "date"]),
        F("paid", "flag", synonyms=["paid", "paid flag", "payment status", "cleared"]),
    ],
}

TABLES["case_usage"] = {
    "label": "Case usage (items used on encounters)",
    "synonyms": ["case usage", "usage", "supply usage", "or log supplies", "implant log", "consumption", "patient usage", "item usage"],
    "fields": [
        F("usage_id", "key", synonyms=["usage id", "usage number", "line id", "record id"]),
        F("encounter_id", "fk", ref="encounter.encounter_id", pseudonymise=True, synonyms=ENC_FK),
        F("item_id", "fk", ref="item.item_id", synonyms=ITEM_FK),
        F("qty", "num", synonyms=["quantity used", "qty used", "quantity", "used quantity", "usage quantity", "supplies used", "qty"]),
        F("usage_date", "date", synonyms=["usage date", "date used", "service date", "procedure date", "date"]),
        F("staff_id", "text", required=False, pseudonymise=True, synonyms=["staff id", "user id", "documented by", "clinician", "staff"]),
    ],
}

TABLES["charge_line"] = {
    "label": "Patient charge lines",
    "synonyms": ["charge line", "charge", "charges", "patient charge", "hospital transaction", "billed service", "nlei", "hsp transactions"],
    "fields": [
        F("charge_id", "key", synonyms=["charge id", "transaction id", "charge line id", "line id"]),
        F("encounter_id", "fk", ref="encounter.encounter_id", pseudonymise=True, synonyms=ENC_FK),
        F("charge_code", "fk", ref="charge_master.charge_code", synonyms=["charge code", "procedure code", "service code", "cdm code"]),
        F("qty", "num", synonyms=["charged quantity", "charge quantity", "quantity", "qty", "units"]),
        F("unit_price", "num", synonyms=["charged price", "charge price", "unit price", "price per unit", "price"]),
        F("charge_date", "date", synonyms=["charge date", "service date", "posting date", "date"]),
    ],
}

TABLES["cd_transaction"] = {
    "label": "Controlled-drug cabinet transactions",
    "synonyms": ["cd transaction", "cabinet transaction", "dispensing cabinet", "adc transaction", "controlled drug register",
                 "cabinet", "narcotic transaction"],
    "fields": [
        F("txn_id", "key", synonyms=["transaction id", "txn id", "transaction number", "event id"]),
        F("location_id", "fk", ref="location.location_id", synonyms=["cabinet", "cabinet code", "location", "location code", "station", "device", "department id"]),
        F("item_id", "fk", ref="item.item_id", synonyms=ITEM_FK + ["drug", "medication"]),
        F("staff_id", "text", pseudonymise=True, synonyms=["staff id", "user id", "nurse", "clinician", "user"]),
        F("txn_type", "code", synonyms=["transaction type", "txn type", "event type", "action", "type"]),
        F("qty", "num", synonyms=["quantity", "qty", "transaction quantity", "dose"]),
        F("txn_time", "datetime", synonyms=["transaction time", "timestamp", "event time", "date time", "txn time"]),
        F("witness_id", "text", required=False, pseudonymise=True, synonyms=["witness", "witness id", "witness staff", "witness user", "second user", "cosigner"]),
        F("encounter_id", "fk", required=False, ref="encounter.encounter_id", pseudonymise=True, synonyms=ENC_FK),
    ],
}

# Dependency order: keys are known before foreign keys are tested.
ORDER = ["supplier", "charge_master", "location", "item", "encounter", "stock_lot", "movement",
         "contract_price", "invoice_line", "case_usage", "charge_line", "cd_transaction"]
assert list(TABLES.keys()) == ORDER

VOCAB = {
    "item.category": {
        "IMPLANT": ["IMPLANT", "IMP", "IMPL", "IM", "PROSTHESIS"],
        "SUPPLY": ["SUPPLY", "SUP", "SUPPLIES", "SU", "CONSUMABLE", "MEDSURG", "MED-SURG"],
        "DRUG": ["DRUG", "DRG", "RX", "MED", "MEDICATION", "PHARMACY", "PHARM"],
        "OTHER": ["OTHER", "OTH", "OT", "MISC", "GENERAL"],
    },
    "location.location_type": {
        "WARD": ["WARD", "WRD", "NU", "NURSE UNIT", "NURSING UNIT", "INPATIENT"],
        "THEATRE": ["THEATRE", "THEATER", "OT", "OR", "SURGERY", "OPERATING ROOM", "THR"],
        "PHARMACY": ["PHARMACY", "PHM", "RX", "PHARM"],
        "STORE": ["STORE", "STR", "STORES", "WAREHOUSE", "WH", "MAIN STORE"],
        "CABINET": ["CABINET", "CAB", "CB", "ADC", "DISPENSING CABINET"],
    },
    "movement.movement_type": {
        "RECEIPT": ["RECEIPT", "RCV", "RC", "RECEIVE", "GR", "GOODS RECEIPT", "RECPT"],
        "ISSUE": ["ISSUE", "ISS", "IS", "GI", "GOODS ISSUE", "CONSUME"],
        "TRANSFER": ["TRANSFER", "TRF", "TR", "XFER", "TRANS"],
        "ADJUST": ["ADJUST", "ADJ", "AD", "ADJUSTMENT", "COUNT"],
        "WRITE_OFF": ["WRITE_OFF", "WO", "WRITEOFF", "WRITE OFF", "SCRAP", "WASTE"],
        "RETURN": ["RETURN", "RTN", "RT", "RET", "RETURN TO VENDOR", "RTV"],
    },
    "encounter.payer_class": {
        "PUBLIC": ["PUBLIC", "GOV", "GOVT", "GOVERNMENT", "MEDICARE", "MEDICAID", "NHS", "STATUTORY"],
        "PRIVATE": ["PRIVATE", "PVT", "PRIV", "COM", "COMMERCIAL", "INSURED", "INSURANCE"],
        "SELF_PAY": ["SELF_PAY", "SELF", "SP", "SELFPAY", "SELF PAY", "CASH", "UNINSURED"],
    },
    "cd_transaction.txn_type": {
        "WITHDRAW": ["WITHDRAW", "WDR", "WD", "W", "REMOVE", "DISPENSE", "WITHDRAWAL"],
        "ADMINISTER": ["ADMINISTER", "ADM", "AD", "A", "ADMIN", "GIVEN", "ADMINISTRATION"],
        "WASTE": ["WASTE", "WST", "WS", "X", "DISCARD", "WASTAGE"],
        "RETURN": ["RETURN", "RTN", "RT", "R", "RET"],
    },
}

CODED_FIELDS = list(VOCAB.keys())

FLAG_TRUE = {"X", "Y", "YES", "1", "T", "TRUE", "J"}
FLAG_FALSE = {"", "N", "NO", "0", "F", "FALSE"}


def field(table, name):
    for f in TABLES[table]["fields"]:
        if f["name"] == name:
            return f
    raise KeyError(f"{table}.{name}")


def all_fields():
    for t, spec in TABLES.items():
        for f in spec["fields"]:
            yield t, f


def field_count():
    return sum(len(s["fields"]) for s in TABLES.values())


def code_synonym(key, raw):
    """Return the canonical code for a raw source value via the vocabulary synonyms, or None."""
    if raw is None:
        return None
    v = str(raw).strip().upper()
    for canon, syns in VOCAB[key].items():
        if v == canon or v in syns:
            return canon
    return None


def field_list():
    """Field list for the catalogue screen."""
    out = []
    for t, spec in TABLES.items():
        out.append({
            "table": t,
            "label": spec["label"],
            "fields": [{"name": f["name"], "type": f["type"], "required": f["required"], "ref": f["ref"]}
                       for f in spec["fields"]],
        })
    return out


assert field_count() == 72, field_count()
