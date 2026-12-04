import { describe, expect, it } from "vitest";
import { addDays, earliestServiceDate, localDateString, requiredLeadTimeDays } from "./lead-time";

const MELBOURNE = "Australia/Melbourne";

describe("localDateString", () => {
  it("uses the cafe's date, not UTC's", () => {
    // 13:30 UTC in December is already tomorrow in Melbourne (UTC+11).
    expect(localDateString(new Date("2026-12-04T13:30:00Z"), MELBOURNE)).toBe("2026-12-05");
  });

  it("handles the winter offset too", () => {
    // June is UTC+10, so 13:30 UTC is 23:30 the same day.
    expect(localDateString(new Date("2026-06-04T13:30:00Z"), MELBOURNE)).toBe("2026-06-04");
  });
});

describe("addDays", () => {
  it("crosses a month boundary", () => {
    expect(addDays("2026-12-30", 3)).toBe("2027-01-02");
  });

  it("crosses a leap day", () => {
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
  });

  it("adds nothing for zero", () => {
    expect(addDays("2026-12-04", 0)).toBe("2026-12-04");
  });
});

describe("requiredLeadTimeDays", () => {
  it("takes the longest lead time in the cart", () => {
    expect(requiredLeadTimeDays([{ leadTimeDays: 1 }, { leadTimeDays: 3 }, { leadTimeDays: 2 }])).toBe(3);
  });

  it("is zero for an empty cart", () => {
    expect(requiredLeadTimeDays([])).toBe(0);
  });
});

describe("earliestServiceDate", () => {
  const now = new Date("2026-12-04T02:00:00Z"); // 1pm Friday in Melbourne

  it("never offers same day, even for a package needing no notice", () => {
    expect(earliestServiceDate([{ leadTimeDays: 0 }], now, MELBOURNE)).toBe("2026-12-05");
  });

  it("respects the longest lead time in the cart", () => {
    expect(
      earliestServiceDate([{ leadTimeDays: 1 }, { leadTimeDays: 3 }], now, MELBOURNE),
    ).toBe("2026-12-07");
  });

  it("counts from the cafe's today, not UTC's", () => {
    // 14:00 UTC is already Saturday in Melbourne, so next day is Sunday.
    const lateUtc = new Date("2026-12-04T14:00:00Z");
    expect(earliestServiceDate([{ leadTimeDays: 1 }], lateUtc, MELBOURNE)).toBe("2026-12-06");
  });
});
