import { describe, expect, it } from "vitest";
import {
  checkSpendLimit,
  mayMoveAccount,
  mayOrderOnInvoice,
  spendPeriodStart,
} from "./accounts";

const MELB = "Australia/Melbourne";

describe("mayOrderOnInvoice", () => {
  it("needs an approved Invoiced Account and an Authorised Orderer", () => {
    const ok = { accountStatus: "approved", invoicingEnabled: true, ordererAuthorised: true } as const;
    expect(mayOrderOnInvoice(ok)).toBe(true);
    expect(mayOrderOnInvoice({ ...ok, accountStatus: "pending" })).toBe(false);
    expect(mayOrderOnInvoice({ ...ok, accountStatus: "suspended" })).toBe(false);
    expect(mayOrderOnInvoice({ ...ok, invoicingEnabled: false })).toBe(false);
    expect(mayOrderOnInvoice({ ...ok, ordererAuthorised: false })).toBe(false);
  });
});

describe("checkSpendLimit", () => {
  it("has no cap without a limit", () => {
    expect(
      checkSpendLimit({ limitCents: null, period: null, spentCents: 99_999, amountCents: 5_000 }),
    ).toEqual({ within: true, remainingCents: null });
  });

  it("allows spending up to the limit exactly", () => {
    expect(
      checkSpendLimit({ limitCents: 5_000, period: "per_week", spentCents: 3_000, amountCents: 2_000 }),
    ).toEqual({ within: true, remainingCents: 0 });
  });

  it("refuses a cent over, saying by how much", () => {
    expect(
      checkSpendLimit({ limitCents: 5_000, period: "per_week", spentCents: 3_000, amountCents: 2_001 }),
    ).toEqual({ within: false, limitCents: 5_000, overByCents: 1 });
  });

  it("judges a per-order limit on the order alone", () => {
    expect(
      checkSpendLimit({ limitCents: 2_500, period: "per_order", spentCents: 90_000, amountCents: 2_500 }),
    ).toEqual({ within: true, remainingCents: 0 });
    expect(
      checkSpendLimit({ limitCents: 2_500, period: "per_order", spentCents: 0, amountCents: 2_600 }).within,
    ).toBe(false);
  });
});

describe("spendPeriodStart", () => {
  // Thursday 10 December 2026, 9:30 am in Melbourne (AEDT, UTC+11).
  const now = new Date("2026-12-09T22:30:00Z");

  it("has no period for a per-order limit", () => {
    expect(spendPeriodStart("per_order", now, MELB)).toBeNull();
  });

  it("starts the day at local midnight, not UTC midnight", () => {
    expect(spendPeriodStart("per_day", now, MELB)?.toISOString()).toBe("2026-12-09T13:00:00.000Z");
  });

  it("starts the week at midnight on Monday", () => {
    // Monday 7 December, midnight local, is 1 pm on the 6th in UTC.
    expect(spendPeriodStart("per_week", now, MELB)?.toISOString()).toBe("2026-12-06T13:00:00.000Z");
  });

  it("treats Sunday as the end of the week, not the start", () => {
    const sunday = new Date("2026-12-13T01:00:00Z"); // Sunday 13th, noon local
    expect(spendPeriodStart("per_week", sunday, MELB)?.toISOString()).toBe(
      "2026-12-06T13:00:00.000Z",
    );
  });

  it("starts the month on the 1st, across a daylight-saving change", () => {
    // 1 April 2026 is still daylight time (UTC+11); 10 April is standard (UTC+10).
    const april = new Date("2026-04-10T02:00:00Z");
    expect(spendPeriodStart("per_month", april, MELB)?.toISOString()).toBe(
      "2026-03-31T13:00:00.000Z",
    );
  });
});

describe("mayMoveAccount", () => {
  it("lets the cafe approve or decline an application", () => {
    expect(mayMoveAccount("pending", "approved")).toBe(true);
    expect(mayMoveAccount("pending", "rejected")).toBe(true);
  });

  it("never sends an Account back to pending", () => {
    expect(mayMoveAccount("approved", "pending")).toBe(false);
    expect(mayMoveAccount("suspended", "pending")).toBe(false);
  });

  it("suspends and reinstates", () => {
    expect(mayMoveAccount("approved", "suspended")).toBe(true);
    expect(mayMoveAccount("suspended", "approved")).toBe(true);
    expect(mayMoveAccount("pending", "suspended")).toBe(false);
  });
});
