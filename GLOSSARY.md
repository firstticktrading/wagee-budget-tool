# Corporate Accounts and Catering

The language of the cafe's own system for corporate food: businesses in the local
trade area hold an account, order catering ahead of time against a daily run sheet,
and have their approved staff charge counter purchases to the same invoice. Separate
from the third-party platform that currently takes the cafe's retail online orders.

## Language

### Customers

**Account**:
A business that orders catering and is billed for it.
_Avoid_: customer, client, company, organisation

**Orderer**:
A person who places orders on behalf of an Account.
_Avoid_: user, customer, contact, buyer

**Authorised Orderer**:
An Orderer the Account has approved to order on its behalf and charge to its
invoice, within any Spend Limit the Account sets.
_Avoid_: whitelisted user, permitted user, member

**Account Admin**:
An Authorised Orderer who decides which of the Account's people are Authorised
Orderers and sets their Spend Limits. Whoever applies for the Account is its first.
Only the cafe approves an Account or makes it an Invoiced Account.
_Avoid_: account owner, manager, super user

**Account Charge**:
A purchase billed to an Account's invoice rather than paid for at the time.
_Avoid_: tab, house account, on-account purchase

**Spend Limit**:
The cap on what an Authorised Orderer may charge to their Account, per order or
per period.
_Avoid_: budget, allowance, credit limit

**Recipient**:
The person a single item in a Catering Order is for, named so their box can be
labelled. A Recipient is a name on a box, not someone who can place orders.
_Avoid_: guest, staff member, eater, attendee

**Roster**:
An Account's saved list of Recipients, reused across Catering Orders so names are
not retyped each time.
_Avoid_: team list, staff list, contacts, employees

**Invoiced Account**:
An Account approved by the cafe to be billed on terms. Its Authorised Orderers choose
at checkout, for each Catering Order, between adding it to the invoice and paying by card.
_Avoid_: credit account, on-account customer, trade account

**Invoice**:
A tax invoice billing an Account for its Catering Orders on invoice and its Account
Charges up to a chosen day. Made as a draft for the cafe to check, then issued, which
fixes its date, due date and details; then paid, or voided if it was wrong. Each order
or charge is only ever on one Invoice at a time.
_Avoid_: bill, statement, receipt

### Orders

**Catering Order**:
A committed order for food produced ahead of time against a nominated Slot.
_Avoid_: order, booking, function, job, event

**Counter Order**:
Food bought at the cafe or through the cafe's existing retail online ordering.
_Avoid_: retail order, normal order, walk-in

**Cart**:
The Packages, Choices and quantities a visitor has gathered before checkout. It
holds no prices or names of its own: those are read from the live menu each time.
_Avoid_: basket, bag, trolley

**Reference**:
The short code a Catering Order is known by on the phone and on its Docket, such
as "MS-1001": the cafe's prefix and a number that counts up per cafe.
_Avoid_: order number, order ID, confirmation code

**Order Event**:
One change staff made to a Catering Order, kept with who made it and when: a move
to another status, a cancellation and its reason, or a refund. Together they are
the order's history; they are only ever added to, never edited.
_Avoid_: audit log, activity, timeline entry

**Order Confirmation**:
The email that tells the customer their Catering Order is going ahead: its
Reference, Slot, Packages and totals. Sent once: when payment arrives, or as soon
as it is placed if it is on an Account's invoice.
_Avoid_: receipt, order email, confirmation code

**New Order Alert**:
The email that tells the cafe a confirmed Catering Order has come in, sent to the
cafe's own email address at the same moment as the Order Confirmation.
_Avoid_: notification, order ping, kitchen email

**Favourite Order**:
A named, saved set of Packages an Orderer reuses for a recurring occasion.
_Avoid_: template, preset, saved cart, standing order

**Enquiry**:
An inbound request for catering that needs a human reply before it can become a
Catering Order, whether because the menu does not cover it or because the customer
would rather ask than order.
_Avoid_: lead, custom order, request

**Quote**:
A priced, itemised proposal sent in reply to an Enquiry, which becomes a Catering
Order if the customer accepts it before it expires.
_Avoid_: estimate, proposal, pricing, offer

### Menu

**Package**:
A priced catering item, sold either per head or as a platter serving a stated number.
_Avoid_: product, item, SKU, menu item

**Choice**:
One of a set of alternatives an Orderer picks between within a Package, such as a
filling or a bread. A Choice may cost more or less than the Package's own price.
_Avoid_: option, variant, modifier, add-on, extra

**Lead Time**:
The notice a Package needs before it can be produced. A Catering Order inherits the
longest Lead Time of the Packages in it.
_Avoid_: prep time, notice period, turnaround

### Production

**Slot**:
A one-hour window in which Catering Orders are collected or delivered.
_Avoid_: time slot, window, booking time, service time

**Slot Template**:
One hour of the cafe's weekly pattern (a weekday, a start and end time, its
Capacity and Cutoff) that Slots are generated from. Changing a Slot Template
never changes a Slot already generated from it.
_Avoid_: schedule, recurring slot, opening hours

**Cutoff**:
The moment after which a Slot can no longer be ordered into.
_Avoid_: deadline, close time, order-by time

**Capacity**:
How much a single Slot can hold before it is closed to further Catering Orders.
_Avoid_: limit, quota, max orders

**Payment Hold**:
The short time a Catering Order paid for by card keeps its place in a Slot's
Capacity while the customer is paying. It ends when payment arrives, or lapses
and gives the room back if the customer abandons the payment.
_Avoid_: reservation, lock, pending hold

**Run Sheet**:
The kitchen's view of one day's Catering Orders, grouped by Slot, showing both the
totals to cook and how those totals split across orders.
_Avoid_: prep sheet, production list, kitchen sheet

**Docket**:
The printed ticket for a single Catering Order that travels with the food.
_Avoid_: packing slip, order slip, ticket

**Label**:
A printed sticker for one box, carrying its Recipient and any dietary note.
_Avoid_: name tag, sticker, box label

### Signing in

**Sign-in Link**:
The single-use link emailed to someone to sign them in, valid for fifteen minutes.
There are no passwords.
_Avoid_: magic link, login link, token, one-time link

**Session**:
A signed-in browser, lasting thirty days or until the person signs out. Staff and
Orderers each have one; an Orderer's Session only ever opens their own Account.
_Avoid_: login, cookie, auth

### The cafe's own people

**Manager**:
Someone at the cafe who can do everything in the admin: approve Accounts, send
Invoices, cancel and refund Catering Orders, change the menu, Slots and settings,
and decide who else can sign in. The cafe's owner is a Manager whose access nobody
can change or switch off.
_Avoid_: admin, super user, Account Admin (that is a business's person)

**Staff**:
Someone at the cafe who can see Catering Orders and move them along, and nothing
else. Said of everyone at the cafe, Managers included, only where the difference
does not matter.
_Avoid_: employee, team member, user

### Market

**Trade Area**:
The suburbs around the cafe it intends to serve and win.
_Avoid_: catchment, delivery zone, radius, territory
