import { describe, expect, it } from "vitest";
import {
  formatChoiceLine,
  formatChoiceLines,
  parseChoiceLine,
  parseChoiceLines,
} from "./choices";

describe("parseChoiceLine", () => {
  it("reads a plain choice as costing no more", () => {
    expect(parseChoiceLine("Sourdough")).toEqual({ name: "Sourdough", priceDeltaCents: 0 });
  });

  it("reads a surcharge", () => {
    expect(parseChoiceLine("Gluten free +2.50")).toEqual({
      name: "Gluten free",
      priceDeltaCents: 250,
    });
  });

  it("reads a discount", () => {
    expect(parseChoiceLine("No cheese -1.00")).toEqual({
      name: "No cheese",
      priceDeltaCents: -100,
    });
  });

  it("accepts a dollar sign and loose spacing", () => {
    expect(parseChoiceLine("Halloumi  +  $3")).toEqual({
      name: "Halloumi",
      priceDeltaCents: 300,
    });
  });

  it("leaves an unsigned number in the name", () => {
    // Requiring the sign is what stops "Serves 2.50" becoming a surcharge.
    expect(parseChoiceLine("Serves 2.50")).toEqual({ name: "Serves 2.50", priceDeltaCents: 0 });
  });

  it("keeps a hyphen that is part of a name", () => {
    expect(parseChoiceLine("Sun-dried tomato")).toEqual({
      name: "Sun-dried tomato",
      priceDeltaCents: 0,
    });
  });

  it("ignores a blank line", () => {
    expect(parseChoiceLine("   ")).toBeNull();
  });

  it("ignores a line that is only a price", () => {
    expect(parseChoiceLine("+2.50")).toBeNull();
  });

  it("does not use floating point", () => {
    // 9.95 * 100 is 994.9999999999999 in IEEE 754.
    expect(parseChoiceLine("Extra +9.95")?.priceDeltaCents).toBe(995);
  });

  it("rejects more than two decimal places by leaving the line alone", () => {
    expect(parseChoiceLine("Odd +1.234")).toEqual({ name: "Odd +1.234", priceDeltaCents: 0 });
  });
});

describe("parseChoiceLines", () => {
  it("keeps the cafe's order and drops the blanks", () => {
    expect(parseChoiceLines("Sourdough\n\nTurkish\nGluten free +2.50\n")).toEqual([
      { name: "Sourdough", priceDeltaCents: 0 },
      { name: "Turkish", priceDeltaCents: 0 },
      { name: "Gluten free", priceDeltaCents: 250 },
    ]);
  });
});

describe("formatChoiceLine", () => {
  it("leaves a choice with no price difference alone", () => {
    expect(formatChoiceLine({ name: "Sourdough", priceDeltaCents: 0 })).toBe("Sourdough");
  });

  it("writes a surcharge the way the cafe types it", () => {
    expect(formatChoiceLine({ name: "Gluten free", priceDeltaCents: 250 })).toBe(
      "Gluten free +2.50",
    );
  });

  it("writes a discount", () => {
    expect(formatChoiceLine({ name: "No cheese", priceDeltaCents: -100 })).toBe("No cheese -1.00");
  });

  it("pads the cents", () => {
    expect(formatChoiceLine({ name: "Extra", priceDeltaCents: 305 })).toBe("Extra +3.05");
  });

  it("survives a round trip, so editing an item never loses a surcharge", () => {
    const text = "Sourdough\nGluten free +2.50\nNo cheese -1.00\nSun-dried tomato";
    expect(formatChoiceLines(parseChoiceLines(text))).toBe(text);
  });
});
