import { describe, expect, it } from "vitest";
import {
  DEFAULT_GST_BASIS_POINTS,
  centsToDollarInput,
  formatCents,
  gstContainedIn,
  parseDollarsToCents,
} from "./money";

describe("gstContainedIn", () => {
  it("extracts GST from a tax-inclusive total rather than adding it", () => {
    // $11.00 inclusive contains $1.00 of GST, not $1.10.
    expect(gstContainedIn(1100)).toBe(100);
  });

  it("handles a realistic catering order", () => {
    // $265.00, the cafe's average order.
    expect(gstContainedIn(26_500)).toBe(2409);
  });

  it("rounds to the nearest cent", () => {
    expect(gstContainedIn(1)).toBe(0);
    expect(gstContainedIn(6)).toBe(1);
  });

  it("is zero for empty or nonsense totals", () => {
    expect(gstContainedIn(0)).toBe(0);
    expect(gstContainedIn(-500)).toBe(0);
    expect(gstContainedIn(1100, 0)).toBe(0);
  });

  it("defaults to ten percent", () => {
    expect(DEFAULT_GST_BASIS_POINTS).toBe(1000);
  });
});

describe("formatCents", () => {
  it("formats Australian currency", () => {
    expect(formatCents(26_500)).toBe("$265.00");
    expect(formatCents(0)).toBe("$0.00");
  });
});

describe("parseDollarsToCents", () => {
  it("reads ordinary prices off the menu", () => {
    expect(parseDollarsToCents("9.50")).toBe(950);
    expect(parseDollarsToCents("12.50")).toBe(1250);
    expect(parseDollarsToCents("180")).toBe(18_000);
  });

  it("does not lose a cent to floating point", () => {
    // 9.95 * 100 is 994.9999999999999 as a float.
    expect(parseDollarsToCents("9.95")).toBe(995);
    expect(parseDollarsToCents("0.29")).toBe(29);
    expect(parseDollarsToCents("1.15")).toBe(115);
  });

  it("tolerates what people actually type", () => {
    expect(parseDollarsToCents("$40")).toBe(4_000);
    expect(parseDollarsToCents(" 1,250.00 ")).toBe(125_000);
    expect(parseDollarsToCents("7.5")).toBe(750);
    expect(parseDollarsToCents(".5")).toBe(50);
  });

  it("rejects what is not a price", () => {
    expect(parseDollarsToCents("")).toBeNull();
    expect(parseDollarsToCents("free")).toBeNull();
    expect(parseDollarsToCents("-5")).toBeNull();
    expect(parseDollarsToCents("9.999")).toBeNull();
  });

  it("round-trips through the input format", () => {
    for (const cents of [0, 5, 50, 950, 1250, 18_000]) {
      expect(parseDollarsToCents(centsToDollarInput(cents))).toBe(cents);
    }
  });
});
