import { describe, expect, it } from "vitest";
import {
  type CartEntry,
  type MenuPackage,
  addToCart,
  entryKey,
  parseStoredCart,
  removeFromCart,
  resolveCart,
  setQuantity,
} from "./cart";

const sandwich: MenuPackage = {
  id: "sw",
  name: "Sandwich",
  description: null,
  category: "Lunch",
  mode: "per_head",
  priceCents: 1300,
  leadTimeDays: 1,
  minQuantity: 10,
  serves: null,
  allergens: null,
  choices: [
    { id: "ch-reg", groupName: "Bread", name: "Sourdough", priceDeltaCents: 0 },
    { id: "ch-gf", groupName: "Bread", name: "Gluten free", priceDeltaCents: 250 },
  ],
};
const lamb: MenuPackage = {
  id: "lamb",
  name: "Lamb platter",
  description: null,
  category: "Platters",
  mode: "platter",
  priceCents: 9000,
  leadTimeDays: 3,
  minQuantity: 1,
  serves: 10,
  allergens: null,
  choices: [],
};
const menu = [sandwich, lamb];

describe("addToCart", () => {
  it("lifts a first add up to the minimum quantity", () => {
    const cart = addToCart([], { packageId: "sw", choiceId: "ch-reg", quantity: 2 }, menu);
    expect(cart[0].quantity).toBe(10);
  });

  it("merges the same Package and Choice, but keeps different Choices apart", () => {
    let cart: CartEntry[] = [];
    cart = addToCart(cart, { packageId: "sw", choiceId: "ch-reg", quantity: 10 }, menu);
    cart = addToCart(cart, { packageId: "sw", choiceId: "ch-reg", quantity: 5 }, menu);
    cart = addToCart(cart, { packageId: "sw", choiceId: "ch-gf", quantity: 10 }, menu);
    expect(cart.map((e) => e.quantity)).toEqual([15, 10]);
  });

  it("ignores a Package that is not on the menu", () => {
    expect(addToCart([], { packageId: "gone", choiceId: null, quantity: 5 }, menu)).toEqual([]);
  });
});

describe("setQuantity", () => {
  const cart: CartEntry[] = [{ packageId: "sw", choiceId: "ch-reg", quantity: 12 }];
  const key = entryKey(cart[0]);

  it("changes the quantity", () => {
    expect(setQuantity(cart, key, 20, menu)[0].quantity).toBe(20);
  });

  it("removes the line rather than going under the minimum", () => {
    expect(setQuantity(cart, key, 9, menu)).toEqual([]);
  });

  it("refuses nonsense quantities", () => {
    expect(setQuantity(cart, key, Number.NaN, menu)).toEqual([]);
  });
});

describe("resolveCart", () => {
  it("prices a Choice's difference into the unit price", () => {
    const { lines } = resolveCart([{ packageId: "sw", choiceId: "ch-gf", quantity: 10 }], menu);
    expect(lines[0].unitPriceCents).toBe(1550);
    expect(lines[0].serves).toBe(1);
  });

  it("drops retired Packages and unknown Choices, and says so", () => {
    const { lines, dropped } = resolveCart(
      [
        { packageId: "gone", choiceId: null, quantity: 3 },
        { packageId: "sw", choiceId: "nope", quantity: 10 },
        { packageId: "sw", choiceId: null, quantity: 10 },
        { packageId: "lamb", choiceId: "ch-reg", quantity: 1 },
        { packageId: "lamb", choiceId: null, quantity: 1 },
      ],
      menu,
    );
    expect(lines.map((l) => l.packageId)).toEqual(["lamb"]);
    expect(dropped).toHaveLength(4);
  });

  it("lifts a stored quantity to a minimum the cafe has since raised", () => {
    const { lines } = resolveCart([{ packageId: "sw", choiceId: "ch-reg", quantity: 4 }], menu);
    expect(lines[0].quantity).toBe(10);
  });
});

describe("removeFromCart", () => {
  it("removes by key", () => {
    const cart: CartEntry[] = [{ packageId: "lamb", choiceId: null, quantity: 1 }];
    expect(removeFromCart(cart, entryKey(cart[0]))).toEqual([]);
  });
});

describe("parseStoredCart", () => {
  it("round-trips a valid cart", () => {
    const cart: CartEntry[] = [{ packageId: "lamb", choiceId: null, quantity: 2 }];
    expect(parseStoredCart(JSON.stringify(cart))).toEqual(cart);
  });

  it("survives garbage", () => {
    expect(parseStoredCart(null)).toEqual([]);
    expect(parseStoredCart("{not json")).toEqual([]);
    expect(parseStoredCart('{"a":1}')).toEqual([]);
    expect(
      parseStoredCart(
        JSON.stringify([
          { packageId: "x", choiceId: null, quantity: 0 },
          { packageId: "x", choiceId: null, quantity: 1.5 },
          { packageId: 7, choiceId: null, quantity: 1 },
          null,
          { packageId: "ok", choiceId: null, quantity: 3 },
        ]),
      ),
    ).toEqual([{ packageId: "ok", choiceId: null, quantity: 3 }]);
  });
});
