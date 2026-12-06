import { describe, expect, it } from "vitest";
import { slotAvailability, type SlotLike, type SlotUsage } from "./slots";

const now = new Date("2026-12-04T02:00:00Z"); // 1pm Friday in Melbourne
const earliest = "2026-12-05";

const slot = (overrides: Partial<SlotLike> = {}): SlotLike => ({
  serviceDate: "2026-12-08",
  capacityServes: 120,
  maxOrders: 4,
  cutoffAt: new Date("2026-12-07T07:00:00Z"),
  closed: false,
  ...overrides,
});

const usage = (overrides: Partial<SlotUsage> = {}): SlotUsage => ({
  servesBooked: 0,
  orderCount: 0,
  ...overrides,
});

const check = (s: SlotLike, u: SlotUsage, requiredServes = 20) =>
  slotAvailability({ slot: s, usage: u, requiredServes, earliestServiceDate: earliest, now });

describe("slotAvailability", () => {
  it("accepts an order that fits", () => {
    expect(check(slot(), usage())).toEqual({
      available: true,
      reason: null,
      servesRemaining: 120,
      ordersRemaining: 4,
    });
  });

  it("refuses a slot closed by hand, whatever capacity remains", () => {
    expect(check(slot({ closed: true }), usage()).reason).toBe("closed");
  });

  it("refuses a date inside the lead time", () => {
    expect(check(slot({ serviceDate: "2026-12-04" }), usage()).reason).toBe("too_soon");
  });

  it("refuses once the cutoff has passed", () => {
    const past = slot({ cutoffAt: new Date("2026-12-04T01:00:00Z") });
    expect(check(past, usage()).reason).toBe("past_cutoff");
  });

  it("refuses when the order count is used up, even with servings spare", () => {
    expect(check(slot(), usage({ orderCount: 4 })).reason).toBe("order_limit_reached");
  });

  it("refuses when the order is bigger than the servings left", () => {
    const result = check(slot(), usage({ servesBooked: 110 }), 20);
    expect(result.reason).toBe("not_enough_capacity");
    expect(result.servesRemaining).toBe(10);
  });

  it("accepts an order that exactly fills the remaining servings", () => {
    expect(check(slot(), usage({ servesBooked: 100 }), 20).available).toBe(true);
  });

  it("reports closed ahead of any other problem", () => {
    const hopeless = slot({
      closed: true,
      serviceDate: "2026-12-04",
      cutoffAt: new Date("2026-12-01T00:00:00Z"),
    });
    expect(check(hopeless, usage({ orderCount: 9, servesBooked: 999 })).reason).toBe("closed");
  });

  it("never reports negative remaining capacity", () => {
    const result = check(slot(), usage({ servesBooked: 500, orderCount: 50 }));
    expect(result.servesRemaining).toBe(0);
    expect(result.ordersRemaining).toBe(0);
  });
});
