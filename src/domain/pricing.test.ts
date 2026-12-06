import { describe, expect, it } from "vitest";
import { fulfilmentMethod, pricingMode } from "@/db/schema";
import {
  FULFILMENT_METHODS,
  PRICING_MODES,
  type CartLine,
  type DeliveryRules,
  discountFor,
  lineServes,
  lineTotalCents,
  priceOrder,
  unitPriceCents,
} from "./pricing";

const rules: DeliveryRules = {
  deliveryEnabled: true,
  deliveryFeeCents: 1500,
  deliveryFreeOverCents: 20_000,
};

const perHead = (quantity: number, unitPriceCents = 1300): CartLine => ({
  mode: "per_head",
  unitPriceCents,
  quantity,
  serves: null,
});

const platter = (quantity: number, serves: number, unitPriceCents = 9000): CartLine => ({
  mode: "platter",
  unitPriceCents,
  quantity,
  serves,
});

describe("the database enums stay in step with the domain", () => {
  it("uses the same pricing modes", () => {
    expect(pricingMode.enumValues).toEqual([...PRICING_MODES]);
  });

  it("uses the same fulfilment methods", () => {
    expect(fulfilmentMethod.enumValues).toEqual([...FULFILMENT_METHODS]);
  });
});

describe("lineServes", () => {
  it("counts a per-head line as one serving each", () => {
    expect(lineServes(perHead(20))).toBe(20);
  });

  it("multiplies a platter by what it serves", () => {
    expect(lineServes(platter(3, 10))).toBe(30);
  });

  it("treats a platter with no stated serves as feeding nobody", () => {
    expect(lineServes({ ...platter(2, 0), serves: null })).toBe(0);
  });
});

describe("lineTotalCents", () => {
  it("multiplies the price it was sold at by the quantity", () => {
    expect(lineTotalCents(perHead(20, 1300))).toBe(26_000);
  });
});

describe("discountFor", () => {
  it("takes a percentage off", () => {
    expect(discountFor(26_500, { discountType: "percent", discountValue: 25, minSpendCents: 0 })).toBe(6625);
  });

  it("takes a fixed amount off", () => {
    expect(discountFor(26_500, { discountType: "fixed", discountValue: 5000, minSpendCents: 0 })).toBe(5000);
  });

  it("does nothing below the minimum spend", () => {
    expect(discountFor(9_900, { discountType: "percent", discountValue: 25, minSpendCents: 10_000 })).toBe(0);
  });

  it("never discounts past zero", () => {
    expect(discountFor(4_000, { discountType: "fixed", discountValue: 9_000, minSpendCents: 0 })).toBe(4_000);
  });

  it("is nothing without a code", () => {
    expect(discountFor(26_500, null)).toBe(0);
  });
});

describe("priceOrder", () => {
  it("never charges delivery on a pickup order", () => {
    const priced = priceOrder({ lines: [perHead(5)], fulfilment: "pickup", rules });
    expect(priced.deliveryFeeCents).toBe(0);
    expect(priced.totalCents).toBe(6_500);
  });

  it("charges delivery below the free threshold", () => {
    const priced = priceOrder({ lines: [perHead(5)], fulfilment: "delivery", rules });
    expect(priced.deliveryFeeCents).toBe(1_500);
    expect(priced.totalCents).toBe(8_000);
  });

  it("delivers free at the threshold", () => {
    const priced = priceOrder({
      lines: [perHead(20, 10_000)],
      fulfilment: "delivery",
      rules,
    });
    expect(priced.deliveryFeeCents).toBe(0);
  });

  it("does not let a promo code buy its way to free delivery", () => {
    // $210 of food clears the $200 threshold, but 25% off leaves $157.50.
    const priced = priceOrder({
      lines: [perHead(21, 1_000)],
      fulfilment: "delivery",
      rules,
      discount: { discountType: "percent", discountValue: 25, minSpendCents: 0 },
    });
    expect(priced.subtotalCents).toBe(21_000);
    expect(priced.discountCents).toBe(5_250);
    expect(priced.deliveryFeeCents).toBe(1_500);
    expect(priced.totalCents).toBe(17_250);
  });

  it("charges nothing for delivery when the cafe has it switched off", () => {
    const priced = priceOrder({
      lines: [perHead(5)],
      fulfilment: "delivery",
      rules: { ...rules, deliveryEnabled: false },
    });
    expect(priced.deliveryFeeCents).toBe(0);
  });

  it("totals servings across mixed lines, which is what capacity is measured in", () => {
    const priced = priceOrder({
      lines: [perHead(20), platter(2, 10)],
      fulfilment: "pickup",
      rules,
    });
    expect(priced.totalServes).toBe(40);
    expect(priced.subtotalCents).toBe(26_000 + 18_000);
  });

  it("reports the GST contained in the total", () => {
    const priced = priceOrder({ lines: [perHead(20, 1_100)], fulfilment: "pickup", rules });
    expect(priced.totalCents).toBe(22_000);
    expect(priced.gstCents).toBe(2_000);
  });

  it("prices an empty cart at nothing", () => {
    const priced = priceOrder({ lines: [], fulfilment: "pickup", rules });
    expect(priced).toMatchObject({
      subtotalCents: 0,
      totalCents: 0,
      gstCents: 0,
      totalServes: 0,
    });
  });
});

describe("unitPriceCents", () => {
  it("adds a Choice's signed difference to the Package price", () => {
    expect(unitPriceCents(1300, 250)).toBe(1550);
    expect(unitPriceCents(1300, -100)).toBe(1200);
    expect(unitPriceCents(1300)).toBe(1300);
  });

  it("never goes below zero", () => {
    expect(unitPriceCents(100, -500)).toBe(0);
  });
});
