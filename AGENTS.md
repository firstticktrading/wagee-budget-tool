# Notes for agents working in this repo

## Read these first

- `GLOSSARY.md` defines the domain language. Database tables, columns and
  variable names follow it. If you introduce a concept that is not in there,
  add it to the glossary in the same commit. If you change what a term means,
  change its definition too.
- `docs/adr/` records decisions that look odd without their reasoning —
  especially the deliberate *no*s. Read the relevant ADR before "fixing"
  something that looks missing. If a decision changes, amend or supersede the
  ADR rather than leaving it stale.

## House rules

- Money is integer cents everywhere. Never floating point.
- Prices are GST-inclusive, as is normal in Australia. A `gstCents` column is
  the GST contained in a total, not an amount added to it.
- Every table carries `cafeId`, and no cafe-specific value — menu, prices, lead
  times, capacity, delivery rules, branding — may be hardcoded. See ADR 0001.
- Order and quote lines snapshot the name, mode and price they were sold at.
  Menu prices change; history must not.
- A Catering Order's lead time is the longest lead time among its Packages.
  Same-day ordering is deliberately not offered.
- Slot capacity is counted in servings, not order count: four small orders and
  four large ones are not the same load on the kitchen.
- Account Charge amounts are typed by a person, never read off the receipt
  image. Thermal receipts OCR badly and a misread means a wrong invoice.
