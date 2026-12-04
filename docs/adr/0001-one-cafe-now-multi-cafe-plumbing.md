# Build for one cafe, with multi-cafe plumbing from day one

The cafe intends to sell this system to other cafes as a hosted service, but has no
paying cafe customer yet. Building full multi-tenancy now (cafe sign-up, Stripe
Connect, per-cafe billing, admin-of-admins) would be most of the work for a customer
that does not exist, while retrofitting tenancy later would be a rewrite touching
every table and query — with cross-cafe data leakage as the failure mode.

So: every record carries a cafe id, and every cafe-specific value — packages and
prices, lead times, slot capacity, delivery rules, trading hours, branding — lives in
data, never in code. This cafe is simply row #1. We do not build cafe onboarding,
Stripe Connect or per-cafe billing until a second cafe has agreed to pay.

## Consequences

- Adding cafe #2 is a feature, not a rewrite.
- Payments use a single Stripe account. Taking payments on behalf of other cafes
  requires Stripe Connect, which is a substantial separate piece of work and would
  make us a platform taking a margin on top of card fees.
