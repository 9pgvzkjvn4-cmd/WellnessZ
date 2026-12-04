# ADR-012 Open data and attribution

Status: accepted · Date: 2026-12-04

## Decision
- Real products come from Open Beauty Facts (ODbL 1.0, images CC BY-SA). tools/fetch-obf.py downloads a sample;
  tools/curate-obf.py keeps only cosmetics/personal-care items it can map to a brick (351 kept from 586 fetched) and
  writes sandbox/seed/data/obf-products.jsonl. Every OBF product keeps its source reference; product pages show
  "Open Beauty Facts (ODbL)" and the footer of every page shows the attribution text.
- The catalogue is completed with clearly labelled synthetic products (invented brands, GTIN prefix 029 reserved for
  in-store numbering) so each demo shop has about 2,700 products. Synthetic images are generated tiles that say
  "Synthetic sandbox product".
- Classification uses a GS1 GPC-style hierarchy (segment/family/class/brick) built for the demo; it is not a copy of
  the official GPC schema. Import of the official GPC files is left to licensed users.
- Medicines are excluded; market rules hide or age-gate items per country.

## Consequences
Attribution must stay visible on every page. If the database is redistributed, ODbL share-alike applies to the OBF part.
