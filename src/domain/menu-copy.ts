import type { IsoDate } from "./lead-time";
import { formatCents } from "./money";
import type { PricingMode } from "./pricing";

type Sellable = { mode: PricingMode; priceCents: number; serves: number | null };

/** The unit a quantity is counted in, for the stepper and cart. */
export const QUANTITY_UNITS: Record<PricingMode, { one: string; many: string }> = {
  per_head: { one: "person", many: "people" },
  platter: { one: "platter", many: "platters" },
  per_kg: { one: "kg", many: "kg" },
};

export function quantityLabel(mode: PricingMode, quantity: number): string {
  const unit = QUANTITY_UNITS[mode];
  return `${quantity} ${quantity === 1 ? unit.one : unit.many}`;
}

/** "$13.00 per person", "$90.00 per platter", "$48.00 per kg". */
export function priceLabel(p: Sellable): string {
  const price = formatCents(p.priceCents);
  if (p.mode === "per_head") return `${price} per person`;
  if (p.mode === "platter") return `${price} per platter`;
  return `${price} per kg`;
}

/**
 * How much food one unit is, which reads differently for each mode: a per-head
 * item is one person by definition, so it says nothing; a platter "serves", a
 * kilo "feeds about". Null when nobody has recorded it, rather than a guess.
 */
export function servesLabel(p: Sellable): string | null {
  if (p.mode === "per_head" || p.serves === null) return null;
  return p.mode === "platter" ? `serves ${p.serves}` : `feeds about ${p.serves}`;
}

/** "Tuesday 8 December". Noon UTC keeps the weekday right in every time zone; only a calendar date is shown. */
export function formatServiceDate(date: IsoDate): string {
  return new Intl.DateTimeFormat("en-AU", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(new Date(`${date}T12:00:00Z`));
}

/** "12pm–1pm" from a Slot's "12:00:00" and "13:00:00". */
export function formatSlotTime(startTime: string, endTime: string): string {
  const one = (t: string) => {
    const [h, m] = t.split(":").map(Number);
    const hour = h % 12 === 0 ? 12 : h % 12;
    const suffix = h < 12 ? "am" : "pm";
    return m === 0 ? `${hour}${suffix}` : `${hour}:${String(m).padStart(2, "0")}${suffix}`;
  };
  return `${one(startTime)}–${one(endTime)}`;
}
