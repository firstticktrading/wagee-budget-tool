import { describe, expect, it } from "vitest";
import type { ResolvedLine } from "./cart";
import {
  CheckoutInput,
  formatOrderReference,
  matchDeliverySuburb,
  orderItemRows,
  orderReferencePrefix,
  parseRecipientNames,
} from "./checkout";
import { priceOrder } from "./pricing";

const line = (overrides: Partial<ResolvedLine> = {}): ResolvedLine => ({
  key: "p1:c1",
  packageId: "p1",
  choiceId: "c1",
  name: "Sandwich box",
  choiceName: "Falafel",
  mode: "per_head",
  unitPriceCents: 1_450,
  quantity: 4,
  serves: 1,
  leadTimeDays: 1,
  minQuantity: 1,
  ...overrides,
});

describe("orderItemRows", () => {
  it("snapshots name, mode, Choice and unit price", () => {
    const [row] = orderItemRows([line()], {});
    expect(row).toMatchObject({
      packageId: "p1",
      nameSnapshot: "Sandwich box",
      modeSnapshot: "per_head",
      choiceSnapshot: "Falafel",
      unitPriceCents: 1_450,
      quantity: 4,
      serves: 4,
      lineTotalCents: 5_800,
      recipientName: null,
    });
  });

  it("splits a line into one box per named Recipient plus the unnamed rest", () => {
    const rows = orderItemRows([line()], { "p1:c1": ["Ana", "Ben"] });
    expect(rows.map((r) => [r.recipientName, r.quantity])).toEqual([
      ["Ana", 1],
      ["Ben", 1],
      [null, 2],
    ]);
    expect(rows.map((r) => r.sortOrder)).toEqual([0, 1, 2]);
  });

  it("ignores names beyond the quantity rather than inventing boxes", () => {
    const rows = orderItemRows([line({ quantity: 2 })], { "p1:c1": ["Ana", "Ben", "Cy"] });
    expect(rows.map((r) => r.recipientName)).toEqual(["Ana", "Ben"]);
  });

  it("never changes the order's totals or servings", () => {
    const lines = [line(), line({ key: "p2:", packageId: "p2", choiceId: null, choiceName: null, mode: "platter", unitPriceCents: 9_000, quantity: 3, serves: 10 })];
    const rows = orderItemRows(lines, { "p1:c1": ["Ana"], "p2:": ["Board room", "Kitchen"] });
    const priced = priceOrder({ lines, fulfilment: "pickup", rules: { deliveryEnabled: true, deliveryFeeCents: 1_500, deliveryFreeOverCents: 20_000 } });
    expect(rows.reduce((s, r) => s + r.lineTotalCents, 0)).toBe(priced.subtotalCents);
    expect(rows.reduce((s, r) => s + r.serves, 0)).toBe(priced.totalServes);
  });
});

describe("parseRecipientNames", () => {
  it("takes one name per line and drops blanks", () => {
    expect(parseRecipientNames(" Ana \n\n Ben\r\n")).toEqual(["Ana", "Ben"]);
    expect(parseRecipientNames(undefined)).toEqual([]);
  });
});

describe("matchDeliverySuburb", () => {
  const suburbs = ["Bangholme", "Dandenong South"];
  it("returns the cafe's own spelling, ignoring case and spacing", () => {
    expect(matchDeliverySuburb("  dandenong   SOUTH ", suburbs)).toBe("Dandenong South");
  });
  it("refuses a suburb the cafe does not deliver to", () => {
    expect(matchDeliverySuburb("Dandenong", suburbs)).toBeNull();
    expect(matchDeliverySuburb("", suburbs)).toBeNull();
  });
});

describe("order references", () => {
  it("uses the cafe's own prefix when its branding sets one", () => {
    expect(orderReferencePrefix({ slug: "mad-shaks", branding: { orderPrefix: "msk" } })).toBe("MSK");
  });
  it("falls back to the slug's initials", () => {
    expect(orderReferencePrefix({ slug: "mad-shaks", branding: {} })).toBe("MS");
  });
  it("formats as prefix-number", () => {
    expect(formatOrderReference("MS", 1001)).toBe("MS-1001");
  });
});

describe("CheckoutInput", () => {
  const valid = {
    cart: [{ packageId: crypto.randomUUID(), choiceId: null, quantity: 2 }],
    slotId: crypto.randomUUID(),
    fulfilment: "pickup",
    delivery: null,
    contact: { name: "Ana", email: "ana@example.com", phone: "0400 000 000" },
    notes: "",
    recipients: {},
  };

  it("accepts a pickup order and turns empty notes into null", () => {
    const parsed = CheckoutInput.parse(valid);
    expect(parsed.notes).toBeNull();
  });

  it("needs an address, suburb and postcode for delivery", () => {
    const result = CheckoutInput.safeParse({ ...valid, fulfilment: "delivery", delivery: { addressLine1: "", suburb: "", postcode: "31", instructions: "" } });
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((i) => i.path.join("."))).toEqual([
      "delivery.addressLine1",
      "delivery.suburb",
      "delivery.postcode",
    ]);
  });

  it("refuses an empty cart and a missing email", () => {
    expect(CheckoutInput.safeParse({ ...valid, cart: [] }).success).toBe(false);
    expect(CheckoutInput.safeParse({ ...valid, contact: { ...valid.contact, email: "nope" } }).success).toBe(false);
  });
});
