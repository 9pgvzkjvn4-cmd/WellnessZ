# Demo notes

## 25-minute script (rehearsed with tests/e2e/walkthrough.cjs, which follows the same path)
| Min | Persona | What to show |
|---|---|---|
| 0–2 | Operator (platform) | Clients list: five independent shops in five markets; create an invite link |
| 2–4 | Client opens invite | Welcome page, demo credentials, "Start the demo"; yellow sandbox ribbon |
| 4–9 | Everyday buyer | Home in the shop language, reorder reminders, search with facets and sponsored labels, product page, add to cart, checkout with 4000 0000 0000 3220 → 3-D Secure → approve, order tracking |
| 9–11 | Everyday buyer | Pulse vote; rewards page with tier progress and brand-funded bonus |
| 11–14 | Owner | Dashboard KPIs; edit configuration and publish (authenticator step-up, "Fill demo code") |
| 14–18 | Category manager | Pulse board: committed buyers per district, threshold 500; sourcing: sealed bids, ranking with explanations, award → PO |
| 18–20 | Warehouse / store | Pick & pack tablet view; click & collect hand-over with the collection code |
| 20–22 | Supplier, rider, brand | Sealed bid entry; rider delivery with proof photo; brand sees aggregated Pulse results only |
| 22–24 | Second client | Dubai shop in Arabic (right-to-left), AED prices, separate data |
| 24–25 | Presenter | Demo Inbox; reset the shop (3–4 s) |

## Running several client demos at once
- One shop per client (New demo client). Each has its own data, invite links, staff password and authenticator secret.
- Invite links sign a viewer in to that shop only; a token for one shop is refused by every other shop.
- Resetting, suspending or deleting a shop never touches another shop (tested in ResetTests).
- Give each client their own invite; revoke it when the engagement ends.

## Phase notes
- S0–S13 functionality is present in this single package; see ADR-014 for simplifications.
- Seed data per shop: 3 stores (2 shops + locker bank), ~2,700 listed products (351 real from Open Beauty Facts),
  2,000 synthetic shoppers in three districts (35/35/30 %), ~2,600 orders over 90 days, 15 staff/partner personas,
  4 Pulse campaigns with exactly five product × district combinations above 500 committed buyers, one received
  purchase order, one closed and one open sealed-bid round, returns, reviews, group buys and retail media.
