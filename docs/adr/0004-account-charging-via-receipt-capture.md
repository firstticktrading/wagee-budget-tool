# Account charging covers walk-in purchases in V1, via receipt capture rather than POS integration

Accounts want their whitelisted staff to eat at the cafe on the company's bill,
replacing the phone call where the office rings to vouch for people. This also
defends counter trade directly, since company-funded spend holds up where personal
lunch spend is being cut. The obvious way to charge someone at the till is a
point-of-sale workflow in OrderMate, which ADR 0002 keeps us out of — so this was
initially deferred.

It need not be. Staff ring the purchase up in the POS as normal, print the receipt,
then in our app pick the Authorised Orderer, type the total and attach a photo of the
receipt. That becomes an Account Charge on the Account's invoice. No POS integration,
and walk-in charging therefore lands in V1 alongside order-ahead charging.

## Consequences

- The receipt photo is evidence against disputed invoice lines, which is the main
  risk of charging many small purchases to an Account.
- The total is typed, not read from the photo. Thermal receipts are faded and curled,
  and OCR errors would mean wrong invoices.
- Staff capture the charge, not the customer, because staff hold the receipt.
- It depends on staff remembering, so food can leave unpaid. The end-of-day view
  lists the day's Account Charges so they can be checked against the till, however
  the cafe chooses to reconcile. No POS payment type is required.
- The Account sees its own charges and receipt images in a live view, not only on the
  monthly invoice, so its finance contact can check spending whenever they like. This
  heads off queries before they reach the cafe.
- The cafe already runs its own receipt scanner over OneDrive. The app keeps its own
  upload so each receipt stays attached to the charge it evidences; feeding totals in
  from that scanner is a later optimisation, not a dependency.
- Spend Limits apply to captured charges too: over-limit charges warn and need an
  explicit override with a note.

## Supersedes

Replaces ADR 0004's earlier decision to defer walk-in charging to a later phase.
