import { describe, expect, it } from "vitest";
import { type OrderEmailInput, newOrderAlertEmail, orderConfirmationEmail } from "./order-emails";

const input = (over: Partial<OrderEmailInput["order"]> = {}): OrderEmailInput => ({
  cafe: { name: "Mad Shak's", email: "orders@cafe.test", phone: "03 9000 0000", addressLine1: "1 Main St", suburb: "Wagga" },
  order: {
    id: "8f1c2c1e-0000-4000-8000-000000000001",
    reference: "MS-1001",
    fulfilment: "pickup",
    customerName: "Ana",
    customerEmail: "ana@example.com",
    customerPhone: "0400 000 000",
    deliveryAddressLine1: null,
    deliverySuburb: null,
    deliveryPostcode: null,
    deliveryInstructions: null,
    subtotalCents: 18_000,
    deliveryFeeCents: 0,
    discountCents: 0,
    totalCents: 18_000,
    gstCents: 1_636,
    totalServes: 20,
    notes: null,
    paymentMethod: "card",
    purchaseOrderRef: null,
    ...over,
  },
  items: [
    {
      nameSnapshot: "Grazing platter",
      modeSnapshot: "platter",
      choiceSnapshot: null,
      quantity: 2,
      lineTotalCents: 18_000,
      recipientName: null,
      dietaryNote: null,
    },
  ],
  slot: { serviceDate: "2026-12-08", startTime: "12:00:00", endTime: "13:00:00" },
  businessName: null,
  baseUrl: "https://catering.test",
});

describe("orderConfirmationEmail", () => {
  it("tells the customer their Reference, Slot, items and totals", () => {
    const email = orderConfirmationEmail(input());
    expect(email.subject).toBe("Your catering order MS-1001 is confirmed");
    for (const part of [email.text, email.html]) {
      expect(part).toContain("MS-1001");
      expect(part).toContain("Pickup Tuesday 8 December, 12pm–1pm");
      expect(part).toContain("1 Main St");
      expect(part).toContain("Grazing platter");
      expect(part).toContain("2 platters");
      expect(part).toContain("$180.00");
      expect(part).toContain("$16.36");
      expect(part).toContain("03 9000 0000");
      expect(part).toContain("https://catering.test/orders/8f1c2c1e-0000-4000-8000-000000000001");
    }
  });

  it("gives the delivery address and fee for a delivery", () => {
    const email = orderConfirmationEmail(
      input({ fulfilment: "delivery", deliveryAddressLine1: "9 Depot Rd", deliverySuburb: "Bomen", deliveryPostcode: "2650", deliveryFeeCents: 1_500 }),
    );
    expect(email.text).toContain("Delivery Tuesday 8 December, 12pm–1pm\n9 Depot Rd, Bomen, 2650");
    expect(email.text).toContain("Delivery: $15.00");
  });

  it("escapes what the customer typed in the HTML, but not in the text", () => {
    const email = orderConfirmationEmail(input({ customerName: "<b>Ana</b>", notes: "Nuts & seeds" }));
    expect(email.html).not.toContain("<b>Ana</b>");
    expect(email.html).toContain("&#60;b&#62;Ana");
    expect(email.text).toContain("Thanks, <b>Ana</b>.");
    expect(email.text).toContain("Your notes: Nuts & seeds");
  });
});

describe("newOrderAlertEmail", () => {
  it("tells the cafe who ordered what for when, with a link to the admin", () => {
    const email = newOrderAlertEmail(input({ notes: "Ring on arrival" }));
    expect(email.subject).toBe("New catering order MS-1001 for Tuesday 8 December");
    expect(email.text).toContain("New catering order MS-1001, paid by card: $180.00.");
    expect(email.text).toContain("Customer: Ana · ana@example.com · 0400 000 000");
    expect(email.text).toContain("Customer's notes: Ring on arrival");
    expect(email.html).toContain("https://catering.test/admin/orders/8f1c2c1e-0000-4000-8000-000000000001");
  });
});

describe("an order on an Account's invoice", () => {
  const onInvoice = {
    ...input({ paymentMethod: "invoice", purchaseOrderRef: "PO-77" }),
    businessName: "Bolt & Co",
  };

  it("tells the customer it goes on the invoice and there is nothing to pay now", () => {
    const email = orderConfirmationEmail(onInvoice);
    expect(email.text).toContain("It will go on Bolt & Co's invoice, so there is nothing to pay now.");
    expect(email.text).toContain("Purchase order: PO-77");
    expect(email.html).toContain("Purchase order: PO-77");
    expect(email.text).not.toContain("card");
  });

  it("tells the cafe which business it is for and that no card was charged", () => {
    const email = newOrderAlertEmail(onInvoice);
    expect(email.text).toContain("New catering order MS-1001, to go on invoice: $180.00.");
    expect(email.text).toContain("Customer: Bolt & Co · Ana");
    expect(email.text).toContain("Purchase order: PO-77");
  });
});
