import { describe, expect, it } from "vitest";
import { type InvoiceDocument, invoiceDueAt, invoiceEmail, invoiceState, missingToIssue, orderLineDescription } from "./invoices";

const doc: InvoiceDocument = {
  reference: "INV-1001",
  issuedOn: "2027-01-01",
  dueOn: "2027-01-15",
  parties: {
    from: { name: "Mad Shak's", abn: "51 824 753 556", address: null, email: "orders@cafe.test", phone: null },
    to: { businessName: "Bolt & Co", abn: null, contactName: "Ana", address: null },
    paymentDetails: "BSB 000-000\nAccount 1234",
  },
  lines: [],
  subtotalCents: 6_545,
  gstCents: 655,
  totalCents: 7_200,
};

describe("orderLineDescription", () => {
  it("names the order, the day, the purchase order and the food, adding split boxes back up", () => {
    const box = { nameSnapshot: "Sandwich box", choiceSnapshot: "Falafel", modeSnapshot: "per_head" as const, quantity: 1 };
    expect(
      orderLineDescription(
        { reference: "MS-1002", serviceDate: "2026-12-28", purchaseOrderRef: "PO-77", deliveryFeeCents: 1_500, discountCents: 0 },
        [box, box, { ...box, quantity: 3 }, { ...box, choiceSnapshot: null, quantity: 2 }],
      ).split("\n"),
    ).toEqual([
      "Catering order MS-1002, 28 December 2026",
      "Purchase order: PO-77",
      "Sandwich box, Falafel (5 people)",
      "Sandwich box (2 people)",
      "Delivery $15.00",
    ]);
  });
});

describe("when an Invoice is due", () => {
  it("is the end of the last day of the terms in the cafe's time zone", () => {
    // 10am on 1 January in Melbourne, which is still 31 December in UTC.
    const due = invoiceDueAt(new Date("2026-12-31T23:00:00Z"), 14, "Australia/Melbourne");
    expect(due.toISOString()).toBe("2027-01-15T12:59:59.000Z");
    expect(invoiceState({ status: "issued", dueAt: due }, due)).toBe("issued");
    expect(invoiceState({ status: "issued", dueAt: due }, new Date(due.getTime() + 1))).toBe("overdue");
    expect(invoiceState({ status: "paid", dueAt: due }, new Date("2028-01-01"))).toBe("paid");
  });
});

it("says what Settings still needs", () => {
  expect(missingToIssue(doc.parties)).toBeNull();
  const bare = { ...doc.parties, paymentDetails: null, from: { ...doc.parties.from, abn: null } };
  expect(missingToIssue(bare)).toBe("Add your ABN and how to pay in Settings before you send an invoice.");
});

it("emails the total, the due date and how to pay, escaped in the HTML", () => {
  const email = invoiceEmail(doc);
  expect(email.subject).toBe("Invoice INV-1001 from Mad Shak's, $72.00 due 15 January 2027");
  expect(email.text).toContain("BSB 000-000\nAccount 1234\nPlease quote INV-1001 when you pay.");
  expect(email.html).toContain("Bolt &#38; Co");
  expect(email.html).toContain("BSB 000-000<br>Account 1234");
});
