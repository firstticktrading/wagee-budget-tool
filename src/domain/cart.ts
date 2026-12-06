import { type CartLine, type PricingMode, unitPriceCents } from "./pricing";

/** A Package as the shop shows it: plain data, safe to hand to a client component. */
export type MenuChoice = {
  id: string;
  groupName: string;
  name: string;
  priceDeltaCents: number;
};

export type MenuPackage = {
  id: string;
  name: string;
  description: string | null;
  category: string | null;
  mode: PricingMode;
  priceCents: number;
  leadTimeDays: number;
  minQuantity: number;
  serves: number | null;
  allergens: string | null;
  choices: MenuChoice[];
};

/**
 * What the cart remembers between visits. Deliberately no names or prices:
 * those are read from the live menu every time, so a price the cafe has changed
 * is never shown from a stale cart. The order itself snapshots them later.
 */
export type CartEntry = {
  packageId: string;
  choiceId: string | null;
  quantity: number;
};

/** A cart entry joined to the live menu, ready for priceOrder. */
export type ResolvedLine = CartLine & {
  key: string;
  packageId: string;
  choiceId: string | null;
  name: string;
  choiceName: string | null;
  leadTimeDays: number;
  minQuantity: number;
};

export function entryKey(entry: Pick<CartEntry, "packageId" | "choiceId">): string {
  return `${entry.packageId}:${entry.choiceId ?? ""}`;
}

function wholeQuantity(quantity: number, minQuantity: number): number {
  const whole = Number.isFinite(quantity) ? Math.floor(quantity) : 0;
  return Math.max(minQuantity, whole);
}

/** Adds to an existing line with the same Package and Choice, or starts one. */
export function addToCart(cart: CartEntry[], entry: CartEntry, menu: MenuPackage[]): CartEntry[] {
  const pkg = menu.find((p) => p.id === entry.packageId);
  if (!pkg) return cart;

  const key = entryKey(entry);
  const existing = cart.find((e) => entryKey(e) === key);
  if (existing) {
    return cart.map((e) =>
      entryKey(e) === key
        ? { ...e, quantity: wholeQuantity(e.quantity + entry.quantity, pkg.minQuantity) }
        : e,
    );
  }
  return [...cart, { ...entry, quantity: wholeQuantity(entry.quantity, pkg.minQuantity) }];
}

/**
 * Sets a line's quantity. Going below the Package's minimum removes the line
 * rather than clamping, so the minimum can never be got round by stepping down.
 */
export function setQuantity(
  cart: CartEntry[],
  key: string,
  quantity: number,
  menu: MenuPackage[],
): CartEntry[] {
  return cart.flatMap((e) => {
    if (entryKey(e) !== key) return [e];
    const pkg = menu.find((p) => p.id === e.packageId);
    if (!pkg || !Number.isFinite(quantity) || Math.floor(quantity) < pkg.minQuantity) return [];
    return [{ ...e, quantity: Math.floor(quantity) }];
  });
}

export function removeFromCart(cart: CartEntry[], key: string): CartEntry[] {
  return cart.filter((e) => entryKey(e) !== key);
}

/**
 * Joins the cart to the live menu. Lines whose Package has been retired, or
 * whose Choice no longer exists, are dropped and reported; quantities below a
 * minimum the cafe has since raised are lifted to it.
 */
export function resolveCart(
  cart: CartEntry[],
  menu: MenuPackage[],
): { lines: ResolvedLine[]; dropped: CartEntry[] } {
  const lines: ResolvedLine[] = [];
  const dropped: CartEntry[] = [];

  for (const entry of cart) {
    const pkg = menu.find((p) => p.id === entry.packageId);
    const choice = pkg?.choices.find((c) => c.id === entry.choiceId) ?? null;
    // A Package that offers Choices needs one; one that does not must not have one.
    const choiceOk = pkg && (pkg.choices.length > 0 ? choice !== null : entry.choiceId === null);
    if (!pkg || !choiceOk) {
      dropped.push(entry);
      continue;
    }
    lines.push({
      key: entryKey(entry),
      packageId: pkg.id,
      choiceId: choice?.id ?? null,
      name: pkg.name,
      choiceName: choice?.name ?? null,
      mode: pkg.mode,
      unitPriceCents: unitPriceCents(pkg.priceCents, choice?.priceDeltaCents ?? 0),
      quantity: wholeQuantity(entry.quantity, pkg.minQuantity),
      serves: pkg.mode === "per_head" ? 1 : pkg.serves,
      leadTimeDays: pkg.leadTimeDays,
      minQuantity: pkg.minQuantity,
    });
  }
  return { lines, dropped };
}

/** Reads a stored cart defensively: anything malformed is ignored, never thrown. */
export function parseStoredCart(raw: string | null): CartEntry[] {
  if (!raw) return [];
  try {
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    return data.flatMap((item): CartEntry[] => {
      if (typeof item !== "object" || item === null) return [];
      const { packageId, choiceId, quantity } = item as Record<string, unknown>;
      if (typeof packageId !== "string" || typeof quantity !== "number") return [];
      if (choiceId !== null && typeof choiceId !== "string") return [];
      if (!Number.isInteger(quantity) || quantity < 1) return [];
      return [{ packageId, choiceId, quantity }];
    });
  } catch {
    return [];
  }
}
