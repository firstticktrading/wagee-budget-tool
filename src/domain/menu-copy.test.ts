import { describe, expect, it } from "vitest";
import { priceLabel, quantityLabel, servesLabel } from "./menu-copy";

describe("menu copy", () => {
  it("reads each pricing mode differently", () => {
    const head = { mode: "per_head", priceCents: 1300, serves: null } as const;
    const platter = { mode: "platter", priceCents: 9000, serves: 12 } as const;
    const kilo = { mode: "per_kg", priceCents: 4800, serves: 6 } as const;

    expect(priceLabel(head)).toBe("$13.00 per person");
    expect(priceLabel(platter)).toBe("$90.00 per platter");
    expect(priceLabel(kilo)).toBe("$48.00 per kg");

    expect(servesLabel(head)).toBeNull();
    expect(servesLabel(platter)).toBe("serves 12");
    expect(servesLabel(kilo)).toBe("feeds about 6");
  });

  it("says nothing rather than guessing when serves is unrecorded", () => {
    expect(servesLabel({ mode: "platter", priceCents: 9000, serves: null })).toBeNull();
  });

  it("counts in the right unit", () => {
    expect(quantityLabel("per_head", 1)).toBe("1 person");
    expect(quantityLabel("per_head", 20)).toBe("20 people");
    expect(quantityLabel("platter", 2)).toBe("2 platters");
    expect(quantityLabel("per_kg", 3)).toBe("3 kg");
  });
});
