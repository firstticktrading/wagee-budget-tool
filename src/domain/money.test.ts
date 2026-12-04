import { describe, expect, it } from "vitest";
import { DEFAULT_GST_BASIS_POINTS, formatCents, gstContainedIn } from "./money";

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
