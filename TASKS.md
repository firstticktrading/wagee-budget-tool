# Work remaining

Each task below is written to be picked up cold, as a GitHub issue, by someone
who has not seen the conversation that produced this project.

**Every task starts the same way:** read `GLOSSARY.md` for the language, read
`AGENTS.md` for the house rules, and read any ADR named in the task. Use the
glossary's words in code, tables and UI copy. If you introduce a concept that
is not in the glossary, add it there in the same commit.

**Already done, do not redo:** the database schema (`src/db/schema.ts`, 21
tables), the pricing, lead-time, slot-availability and Choice-line rules
(`src/domain/*.ts`, 69 tests), the real menu seed (`src/db/seed.ts`), and the
whole menu editor — server actions and screens (`src/app/admin/menu/`).

**Two traps already paid for.** Next 16 runs with `cacheComponents` on: a page
that reads the database needs `await connection()` inside a component under its
own `<Suspense>`, and `export const dynamic` is rejected outright. And a value
exported from a `"use client"` module reaches a Server Component as a client
reference, not as the value — shared constants belong in `src/domain/`.

**One migration, not many.** `drizzle/` holds a single baseline. Nothing is
deployed yet, so it was squashed after a rename; generate the next one normally.

**Local setup:** `npm install`, copy `.env.example` to `.env`, point
`DATABASE_URL` at a Postgres, then `npm run db:migrate && npm run db:seed`.
Checks: `npm run typecheck`, `npm test`, `npm run build`.

## Order of play

```
T1 Auth ──┬── T2 Menu editor ── T3 Slots editor
          ├── T9 Accounts ──┬── T10 Account charges
          │                 └── T12 Invoicing
          └── T11 Printing

T4 Menu & cart ── T5 Checkout ──┬── T6 Stripe
                                └── T7 Email ── T8 Quotes

T13 Promo codes, T14 Favourites — after T5 and T9
```

T1 blocks the admin and account work. T4 and T5 can run at the same time as T1
by someone else, because the shop needs no login. Nothing else should start
until its parent is merged.

---

## T1 — Magic-link sign in — DONE

Built by hand rather than with Auth.js: v5 is still beta and wants its own user
and account tables, where ours already has two kinds of person. Sign-in Links and
Sessions are in `src/db/schema.ts`; the logic is `src/lib/auth/core.ts`, the
cookie side `src/lib/auth/session.ts`. Every admin page and **every admin server
action** must call `requireManager()`, or `requireStaff()` for the few things any
staff may do (see and move orders) — a server action is a public endpoint. Managers
add and switch off cafe logins at `/admin/team` (`src/lib/team/core.ts`). Scope
every Orderer query by `requireOrderer().accountId`. Do not rebuild this.

**Why:** every admin screen and every corporate account needs to know who is
asking. Office managers will not keep passwords; a link in an email is the
lowest-friction thing that is still safe.

**Do:** email-link authentication with sessions, covering two kinds of person —
`staff_users` (the cafe) and `orderers` (an Account's people). An Orderer may
only ever see their own Account's data.

Settle whether Auth.js v5 works against Next 16 before committing to it. If it
fights, a hand-rolled signed-token flow over the existing tables is acceptable:
single-use tokens, short expiry, httpOnly cookies, rotation on sign-in.

**Done when:** a staff member can reach `/admin` and nobody else can; an
Orderer can sign in and see only their Account; sessions survive a restart;
there is a test for token expiry and for single use.

---

## T2 — Menu editor screens — DONE

Built and verified against a real database. The list, create and edit screens
live under `/admin/menu`. A Choice line may carry a signed surcharge
(`Gluten free +2.50`), parsed by `src/domain/choices.ts`. Do not rebuild this.
The database side is `src/lib/menu-editor.ts`. Saving keeps the row of any Choice
whose name is unchanged, because Carts remember Choices by id. Order on the menu is
set with up and down buttons (`src/domain/menu-order.ts`), not typed positions. Not
built: more than one group of Choices on a Package, tick-box extras, and photos
(`packages.image_url` exists but nothing reads or writes it).

**Why:** "I can't edit the menu the way I want" is the single best reason this
project exists. The owner curates the menu, not a developer.

**Do:** screens under `/admin/menu` on top of the finished actions in
`src/app/admin/menu/actions.ts` — list grouped by category, create, and edit.
Fields: name, description, category, pricing mode, price, serves, lead time,
minimum quantity, sort order, active, and the Choice group with one Choice per
line.

Surface which items have no `serves` recorded. That gap is known and real: slot
capacity is counted in servings, so an item with no serves silently counts as
feeding nobody. Make it easy to fill in.

**Done when:** every seeded item can be edited from a phone, prices round-trip
exactly through `parseDollarsToCents`, retiring an item hides it from the shop
without touching past orders, and editing Choices never alters what a past order
recorded.

**Depends on:** T1.

---

## T3 — Slots and capacity editor — DONE

Built at `/admin/slots`. Rules in `src/domain/slot-templates.ts`, database side
in `src/lib/slots/core.ts`. Generating skips any Slot that already exists for
that date and start time (`slots_unique`), which is what keeps template edits
from reaching existing Slots and keeps hand-made changes safe. A closed Slot
still shows in checkout as "Not available", using the existing
`UNAVAILABLE_MESSAGES`, and `placeCateringOrder` refuses it under the Slot lock.
"Close for a holiday" (`closeDays()`) closes a run of days, first generating any
missing Slots as closed so that generating later cannot put them on sale.

**Why:** the kitchen's limit is four orders an hour today and will change.

**Do:** `/admin/slots` — edit the weekly `slot_templates`, generate `slots`
forward from them, override capacity or close a single slot, and see each day's
booked servings against capacity. Keep cutoffs correct across daylight saving by
using `zonedWallTimeToUtc`.

**Done when:** closing a slot removes it from checkout immediately, changing a
template affects only slots generated afterwards, and a day's view shows
servings booked, servings left and orders left.

**Depends on:** T1.

---

## T4 — Menu and cart

**Why:** this is the page the Instagram bio link points at. Most visitors will
be a business that has never ordered before, on a phone.

**Do:** `/` lists active Packages by category with price, description and the
Choice chooser. Adding to the cart respects `minQuantity`. The cart persists
across a refresh, shows the running total via `priceOrder`, and shows the
earliest date the order can be served via `earliestServiceDate` — explaining
which item is driving it when one package forces a longer wait.

Per-head, platter and per-kilo items read differently: "per person", "serves
12-14", "per kg, feeds about 6". Do not show them identically.

**Done when:** it is usable one-handed on a phone, the cart survives a refresh,
minimums cannot be bypassed, and no price is computed anywhere but `priceOrder`.

---

## T5 — Checkout through to a placed order

**Do:** fulfilment choice (pickup, or delivery with the free-over-$200
threshold and the cafe's suburb list), a slot picker that calls
`slotAvailability` and shows *why* a slot is unavailable using
`UNAVAILABLE_MESSAGES`, optional Recipient names per item, contact details,
notes, then create the `catering_order` and its items.

Re-check capacity inside the transaction that writes the order. Two people
filling the last slot at once must not both succeed.

Lines must snapshot name, mode, Choice and unit price. Order lead time is the
longest in the cart.

**Done when:** a complete order exists in the database with correct totals, GST
and total servings; the confirmation page shows a reference; and a concurrency
test proves a slot cannot be oversold.

**Depends on:** T4.

**Testing it:** the order-writing tests, including the oversell test, run
against a real Postgres. Set `TEST_DATABASE_URL` to a migrated database and run
`npm test`; without it they are skipped. They create and delete their own cafe,
so a dev database is fine.

---

## T6 — Card payment with Stripe — DONE

Checkout places the order unpaid with a Payment Hold, then sends the customer to
Stripe Checkout (`src/lib/payments/`). The webhook (`/api/stripe/webhook`) and
the customer's return to `/orders/[id]` both confirm it through
`confirmPaidOrder()`, which is safe to repeat. Abandoned payments are cancelled
by the expired event or the cancel page, and `slotUsage()` stops counting an
unpaid card order once its hold lapses, so lost events cannot strand capacity.
An Authorised Orderer of an Invoiced Account chooses at checkout between adding
the order to the invoice and paying by card; everyone else pays by card. An
invoice order is confirmed as soon as `assessCharge()` allows it, skips Stripe,
and stays `unpaid` until its Invoice is marked paid (T12). A signed-in Orderer's orders belong to
their Account either way.

**Why:** going direct means paying the card fee and no platform margin on top.

**Do:** Stripe Checkout for card orders, with the webhook moving
`payment_status` to paid and confirming the order. Invoiced Accounts skip
payment entirely — that is the margin advantage and must not be bypassed by a
customer choosing it for themselves. Only an approved `invoicing_enabled`
Account may select invoice.

Handle: webhook before redirect, duplicate webhooks, and abandoned checkouts
leaving no half-order holding capacity.

**Done when:** a test-mode payment confirms an order end to end, replaying a
webhook changes nothing, and an unapproved customer cannot choose invoice.

**Refunds (T15 follow-up) are built.** Staff refund all or part of a card-paid
order on `/admin/orders/[id]`: `refundOrder()` in `src/lib/orders/core.ts` with
`stripeRefunder()` from `src/lib/payments/stripe-gateway.ts`. Not handled yet:
a refund made directly in the Stripe dashboard does not reach the app (there is
no `charge.refunded` webhook), so refund from the orders page.

**Depends on:** T5.

---

## T7 — Transactional email — DONE (quote email waits for T8)

When a card payment lands, the webhook and the customer's return to
`/orders/[id]` both call `sendOrderEmails()` (`src/lib/orders/emails.ts`): the
Order Confirmation to the customer, the New Order Alert to the cafe's email from
`/admin/settings`. Each email is stamped on the order before sending
(`confirmation_emailed_at`, `cafe_alert_emailed_at`), so it goes once however
many times Stripe retries; a failed send clears the stamp so the next call
retries it, and never touches the order. The copy is `src/domain/order-emails.ts`.
Sending goes through `getMailer()` in `src/lib/email.ts`; without
`RESEND_API_KEY`, outside production, emails print to the server log. T8 should
add its quote email the same way.

**Do:** Resend for order confirmation to the customer, new-order alert to the
cafe, and the quote email in T8. Plain, legible HTML with a text fallback. All
copy in the glossary's language.

**Done when:** emails send in development against a verified sender, and a
failure to send never loses an order that was already paid for.

**Depends on:** T5.

---

## T8 — Enquiries and quoting

**Why:** a quote is the first impression a prospective account gets. Fast and
itemised wins the account; slow loses it to whoever replied first.

**Do:** a public enquiry form; `/admin/enquiries` to triage; a quote builder
that works by picking Packages off the menu rather than retyping, with
free-text lines for what the menu does not cover; duplicating a previous quote;
an emailed accept link that needs no login, using the `quotes.token`; and
acceptance converting the quote into a `catering_order` without re-keying.

Quotes expire after `cafes.quote_valid_days`. Show remaining slot capacity
while quoting, and honour `reserve_capacity` when it is ticked, but never hold
capacity automatically — a speculative quote must not block a real order.

**Done when:** an enquiry becomes a quote becomes an order with nothing typed
twice, an expired quote cannot be accepted, and accepting a quote whose slot
has since filled fails gracefully rather than overselling.

**Depends on:** T7.

---

## T9 — Corporate accounts — DONE

Businesses apply at `/account/apply`; the cafe approves them and sets invoicing
terms at `/admin/accounts`; an Account Admin manages their people and sees the
month's orders and Account Charges at `/account`. The rules are
`src/domain/accounts.ts` and `src/lib/accounts/core.ts`. **Checkout (T5/T6) and
Account Charges (T10) must call `assessCharge()` before charging anything to an
Account**: it refuses an unapproved or non-invoiced Account, an unauthorised
Orderer, a charge over the Spend Limit, and one that takes what the Account owes
over the credit limit the cafe set. Marking an Invoice paid is what frees that
limit up again. Checkout refuses on every reason;
T10 may override `over_spend_limit` with a note, per ADR 0004.

**Why:** the Account is the product. Catering, staff charging and quoting all
hang off it.

**Do:** a business applies for an account; the cafe approves it and grants
`invoicing_enabled` with terms; an Account admin authorises their own staff as
Orderers, each with an optional Spend Limit; and the Account sees its own
orders, charges and receipts in a live view rather than waiting for the invoice.

Read ADR 0004. Only the cafe grants invoicing. Only an Account admin authorises
that Account's people.

**Done when:** an unapproved account cannot order on invoice, an Orderer cannot
see another Account's data, and an over-limit attempt is refused or flagged
rather than silently allowed.

**Depends on:** T1.

---

## T10 — Account charges from captured receipts

**Why:** replaces the phone call where an office rings to vouch for staff, and
defends counter trade that personal spending cuts are eroding.

**Do:** a staff screen to pick an Account and Orderer, type the total, attach a
photo of the printed receipt, and record the charge. Over a Spend Limit it
warns and requires an explicit override with a note. An end-of-day list shows
the day's charges for checking against the till.

**The amount is always typed by a person, never read off the image.** Thermal
receipts OCR badly and a misread becomes a wrong invoice. Read ADR 0004.

**Done when:** a charge takes under fifteen seconds at the counter, every
charge has a receipt image, and the day's list totals correctly.

**Depends on:** T9.

---

## T11 — Printing: run sheet, dockets, labels

**Why:** handwriting names on boxes is what caps the kitchen's throughput, not
cooking.

**Do:** three printables, all laid out to an explicit page size, printed from
the browser or downloaded as PDF. Read ADR 0003 — there is deliberately no
printer integration.

- **Run sheet**, one day grouped by Slot, showing both totals to cook and the
  per-order split, allergens in bold.
- **Docket**, one per order, for the box.
- **Labels**, one per item, carrying the Recipient's name and dietary note,
  laid out to Avery 21-per-sheet so they go through an ordinary printer.

**Done when:** all three print correctly on A4 without clipping, labels line up
on real Avery stock, and a 40-item order labels in under a minute.

**Depends on:** T1.

---

## T12 — Invoicing — CSV export still to do

Staff make, check, send and settle Invoices at `/admin/invoices`
(`src/lib/invoices/core.ts`, words in `src/domain/invoices.ts`, PDF in
`src/lib/invoices/pdf.ts`). An Invoice takes everything unbilled for food up to a
chosen day, last month's end by default, by the Slot's date rather than when it
was ordered. Unique indexes on `invoice_lines` stop anything being billed twice;
voiding clears those links so the orders can be billed again. An order on an
Invoice can't be cancelled until that Invoice is discarded or voided. Staff may
issue one without emailing it and send the PDF themselves, for a site that has no
sending domain yet. Not built: the QuickBooks CSV, part payments, and a schedule
(staff press the button each month).

**Do:** generate a monthly invoice per Account drawing lines from both
`catering_orders` and `account_charges`; a tax invoice PDF; and a CSV export for
QuickBooks. The sync is deliberately manual — read the README.

**Done when:** an invoice totals its lines exactly, GST is the component
contained in the total rather than added, every line links back to its order or
receipt, and re-generating never double-bills. A cancelled Catering Order
(`status = 'cancelled'`) never appears on an invoice: staff cancel invoiced
orders on `/admin/orders` rather than refunding them.

**Depends on:** T9.

---

## T13 — Promo codes

**Why:** the outreach offer is 25% off a first catering order, and codes are
how the factory visits get told apart from the emails.

**Do:** apply a code at checkout through `discountFor`; enforce
`single_use_per_account` via `promo_redemptions`; respect minimum spend, expiry
and redemption caps; and report redemptions per campaign.

A code must never buy its way to free delivery — `priceOrder` already tests the
threshold against the discounted subtotal. Keep it that way.

**Depends on:** T5, T9.

---

## T14 — Favourite Orders and Rosters

**Why:** the same twenty staff order the same thing every week. Typing twenty
names weekly is friction, and removing friction is the entire point.

**Do:** save a cart as a named Favourite Order ("Monday toolbox meeting"),
reorder from history, and keep an Account's Roster of Recipients so names are
chosen rather than retyped, with absentees unticked.

**Note:** the shop stays menu-first for now, because most visitors are meeting
the cafe for the first time. Favourites become the front door later, once
accounts have history worth repeating.

**Depends on:** T5, T9.
