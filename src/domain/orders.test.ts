import { describe, expect, it } from "vitest";
import {
  awaitingPayment,
  mayCancelOrder,
  mayMoveOrder,
  parseOrderFilters,
  paymentStatusAfterRefund,
  refundableCents,
  statusLabel,
  statusMoves,
  statusesFor,
} from "./orders";

describe("statusMoves", () => {
  it("goes forward to any later step, or back one", () => {
    expect(statusMoves("pending")).toEqual(["confirmed", "in_production", "ready", "fulfilled"]);
    expect(statusMoves("ready")).toEqual(["fulfilled", "in_production"]);
  });

  it("lets a handed-over order be put back to ready, and nothing else", () => {
    expect(statusMoves("fulfilled")).toEqual(["ready"]);
  });

  it("offers nothing on a cancelled order or a draft", () => {
    expect(statusMoves("cancelled")).toEqual([]);
    expect(statusMoves("draft")).toEqual([]);
  });

  it("never moves to cancelled: that needs a reason", () => {
    expect(mayMoveOrder("pending", "cancelled")).toBe(false);
    expect(mayMoveOrder("confirmed", "pending")).toBe(true);
    expect(mayMoveOrder("ready", "pending")).toBe(false);
  });
});

describe("mayCancelOrder", () => {
  it("allows anything not yet handed over", () => {
    expect(["pending", "confirmed", "in_production", "ready"].every((s) => mayCancelOrder(s as never))).toBe(true);
  });
  it("refuses handed-over, cancelled and draft orders", () => {
    expect(mayCancelOrder("fulfilled")).toBe(false);
    expect(mayCancelOrder("cancelled")).toBe(false);
    expect(mayCancelOrder("draft")).toBe(false);
  });
});

describe("statusLabel", () => {
  it("says collected or delivered for a handed-over order", () => {
    expect(statusLabel("fulfilled", "pickup")).toBe("Collected");
    expect(statusLabel("fulfilled", "delivery")).toBe("Delivered");
    expect(statusLabel("pending")).toBe("New");
  });
});

describe("refundableCents", () => {
  const card = { paymentMethod: "card" as const, totalCents: 10_000, depositCents: 3_000, refundedCents: 0 };

  it("is what was taken by card, less what has gone back", () => {
    expect(refundableCents({ ...card, paymentStatus: "paid" })).toBe(10_000);
    expect(refundableCents({ ...card, paymentStatus: "paid", refundedCents: 2_500 })).toBe(7_500);
    expect(refundableCents({ ...card, paymentStatus: "deposit_paid" })).toBe(3_000);
  });

  it("is nothing when unpaid, fully refunded or invoiced", () => {
    expect(refundableCents({ ...card, paymentStatus: "unpaid" })).toBe(0);
    expect(refundableCents({ ...card, paymentStatus: "refunded", refundedCents: 3_000 })).toBe(0);
    expect(refundableCents({ ...card, paymentMethod: "invoice", paymentStatus: "paid" })).toBe(0);
  });

  it("marks refunded only once every cent is back", () => {
    expect(paymentStatusAfterRefund("paid", 10_000, 2_500)).toBe("paid");
    expect(paymentStatusAfterRefund("paid", 10_000, 10_000)).toBe("refunded");
    expect(paymentStatusAfterRefund("deposit_paid", 3_000, 3_000)).toBe("refunded");
  });
});

describe("parseOrderFilters", () => {
  it("defaults to upcoming orders that are still in play", () => {
    expect(parseOrderFilters({})).toEqual({ when: "upcoming", status: "open" });
  });

  it("reads good values and drops bad ones rather than erroring", () => {
    expect(
      parseOrderFilters({
        when: "past",
        date: "2026-12-08",
        slot: "not-a-uuid",
        status: "ready",
        payment: "",
      }),
    ).toEqual({ when: "past", date: "2026-12-08", status: "ready" });
    expect(parseOrderFilters({ status: "nonsense", date: "8/12/2026" })).toEqual({
      when: "upcoming",
      status: "open",
    });
  });

  it("maps status filters to statuses", () => {
    expect(statusesFor("open")).not.toContain("cancelled");
    expect(statusesFor("all")).toContain("cancelled");
    expect(statusesFor("all")).not.toContain("draft");
    expect(statusesFor("ready")).toEqual(["ready"]);
  });
});

describe("awaitingPayment", () => {
  it("is a pending order still in its Payment Hold", () => {
    const hold = new Date();
    expect(awaitingPayment({ status: "pending", paymentHoldExpiresAt: hold })).toBe(true);
    expect(awaitingPayment({ status: "pending", paymentHoldExpiresAt: null })).toBe(false);
    expect(awaitingPayment({ status: "cancelled", paymentHoldExpiresAt: hold })).toBe(false);
  });
});
