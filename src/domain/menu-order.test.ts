import { describe, expect, it } from "vitest";
import { groupByCategory, moveCategoryPast, movePackageWithin } from "./menu-order";

// "a3" was added last, so it sits after the salads until it is grouped.
const rows = [
  { id: "a1", category: "Breakfast" },
  { id: "a2", category: "Breakfast" },
  { id: "b1", category: "Salads" },
  { id: "a3", category: "Breakfast" },
  { id: "c1", category: null },
];

describe("menu order", () => {
  it("keeps a category together where its first item falls", () => {
    expect(groupByCategory(rows).map((g) => [g.category, g.items.map((i) => i.id)])).toEqual([
      ["Breakfast", ["a1", "a2", "a3"]],
      ["Salads", ["b1"]],
      [null, ["c1"]],
    ]);
  });

  it("moves an item past its neighbour in the same category", () => {
    expect(movePackageWithin(rows, "a3", "up")).toEqual(["a1", "a3", "a2", "b1", "c1"]);
    expect(movePackageWithin(rows, "a1", "down")).toEqual(["a2", "a1", "a3", "b1", "c1"]);
  });

  it("never moves an item out of its category, or off the ends", () => {
    const unchanged = ["a1", "a2", "a3", "b1", "c1"];
    expect(movePackageWithin(rows, "a1", "up")).toEqual(unchanged);
    expect(movePackageWithin(rows, "a3", "down")).toEqual(unchanged);
    expect(movePackageWithin(rows, "nope", "up")).toEqual(unchanged);
  });

  it("moves a whole category", () => {
    expect(moveCategoryPast(rows, "Salads", "up")).toEqual(["b1", "a1", "a2", "a3", "c1"]);
    expect(moveCategoryPast(rows, null, "up")).toEqual(["a1", "a2", "a3", "c1", "b1"]);
    expect(moveCategoryPast(rows, "Breakfast", "up")).toEqual(["a1", "a2", "a3", "b1", "c1"]);
  });
});
