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
- The look lives in `src/app/globals.css`. Use its classes (`btn-primary`,
  `btn-secondary`, `field`, `card`, `badge`, `link`, `page-title`,
  `section-title`) rather than restyling by hand. One `btn-primary` per screen
  or form.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
