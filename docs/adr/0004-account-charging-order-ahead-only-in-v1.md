# Account charging is order-ahead only in V1; walk-in counter charging is deferred

Accounts want their staff to eat at the cafe on the company's bill, replacing the
phone call where the office rings to vouch for people. This is a different flow from
catering: many small purchases by individuals rather than one large order placed
ahead. It also directly defends counter trade, since company-funded spend holds up
where personal lunch spend is being cut.

So: in V1 an Authorised Orderer may order ahead for counter pickup and have it become
an Account Charge. Walk-in charging at the till — turning up with no order, being
identified and charged to the Account — is deferred, because it is a point-of-sale
workflow in OrderMate and ADR 0002 keeps us out of the POS.

## Consequences

- Most of the value arrives in V1 at almost no extra cost, because the Account and
  Authorised Orderer model is already being built for catering.
- Order-ahead charging leaves a clean order record, which avoids the disputes that
  walk-in charging invites.
- Spend Limits stop being optional: dozens of small charges a month with no cap is
  how an Account's finance contact cancels after the first invoice. Statements must
  itemise who bought what and when.
- Walk-in charging, when built, needs either a POS workflow decision or a non-cash
  tender keyed manually in OrderMate.
