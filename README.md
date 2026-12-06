# Mad Shak's Catering

Corporate accounts and catering ordering for Mad Shak's, 56 Letcon Drive,
Bangholme, Victoria.

Businesses hold an account, order catering ahead of time, and have their approved
staff charge counter purchases to the same monthly invoice.

## Start here

Two documents explain the thinking, and they are worth reading before the code:

- **[GLOSSARY.md](./GLOSSARY.md)** — the language. Account, Orderer, Package, Slot,
  Cutoff, Run Sheet and the rest. The database tables follow these names exactly.
- **[docs/adr/](./docs/adr/)** — the decisions that would otherwise look strange
  later, and why they were made.

## Running it

You need [Node.js](https://nodejs.org) 20 or newer.

```bash
npm install
cp .env.example .env.local   # then fill in .env.local
npm run db:push              # creates the database tables
npm run dev
```

Then open http://localhost:3000.

## What the commands do

| Command | What it does |
| --- | --- |
| `npm run dev` | Runs the site on your own machine while you work on it |
| `npm run build` | Builds the production version, the way the live site is built |
| `npm run typecheck` | Checks the code for mistakes without running it |
| `npm run db:push` | Applies the current schema straight to the database. Good while building |
| `npm run db:generate` | Writes a migration file for a schema change. Use this once live |
| `npm run db:migrate` | Runs migration files against the database |
| `npm run db:studio` | Opens a browser tool for looking at the data |

## The shape of it

| Piece | What it is |
| --- | --- |
| Next.js | The website itself |
| Postgres via Drizzle | Where accounts, orders, quotes and invoices live |
| Stripe | Card payments, charged direct with no platform margin on top |
| Resend | Order confirmations, quotes and invoices by email |
| Vercel | Where it will be hosted |

## Deliberately not built

Each of these is a decision, not an oversight. See the ADRs.

- **No POS integration.** Catering orders never reach OrderMate. Doshii is the
  named path if that ever changes.
- **No automatic printing.** Everything prints as a PDF from the browser onto a
  normal printer. A cloud printer is only needed once retail orders move across.
- **No QuickBooks sync.** Invoices are generated here and exported by hand.
- **No cafe sign-up or Stripe Connect.** One cafe is live, but no cafe detail is
  hardcoded, so adding a second is a migration rather than a rewrite.
- **No marketing agent.** It needs the order history this system creates first.

## Status

Scaffold. The data model is complete and the project runs; the screens are not
built yet.
