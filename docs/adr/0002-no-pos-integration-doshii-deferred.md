# No POS integration in V1; Doshii is the deferred path to OrderMate

The cafe runs OrderMate POS, and its retail online ordering goes through
HungryHungry (founded by the same people), which pushes orders into the POS.
Catering orders are taken by phone, email and in person today, and never reach the
POS at all — so integrating is a convenience, not a capability, and it is the most
brittle and expensive piece available to us.

So: Catering Orders do not touch the POS in V1. Revenue reconciles from Stripe
payouts and issued invoices, and staff key an order into the POS manually if
accounting requires it there.

## Consequences

- Doshii, the Australian middleware that connects third-party ordering apps to
  OrderMate, is the named upgrade path. Dropping HungryHungry therefore does not
  permanently forfeit POS integration.
- Doshii's onboarding is designed for app vendors signing up many venues rather than
  a single venue wiring up its own app, and we found no public API docs or pricing.
  It needs a direct enquiry to Doshii and OrderMate before being relied on.
