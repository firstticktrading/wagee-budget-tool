import { z } from "zod";
import type { ResolvedLine } from "./cart";
import { PAYMENT_METHODS } from "./orders";
import { lineServes, lineTotalCents, FULFILMENT_METHODS, type PricingMode } from "./pricing";

/**
 * Catering Order statuses that hold a Slot's Capacity. A draft has not been
 * committed and a cancelled order has given its room back; everything else is
 * food the kitchen has to make in that Slot.
 */
export const CAPACITY_HOLDING_STATUSES = [
  "pending",
  "confirmed",
  "in_production",
  "ready",
  "fulfilled",
] as const;

/** Longest free text the form accepts, so a pasted essay cannot bloat a row. */
const MAX_TEXT = 2_000;

const trimmed = (max: number) => z.string().trim().max(max);
const optionalText = (max: number) =>
  trimmed(max).transform((v) => (v === "" ? null : v));

/**
 * What the checkout form sends. The Cart travels as ids and quantities only;
 * names and prices are read from the live menu on the server, never trusted
 * from the browser.
 */
export const CheckoutInput = z
  .object({
    cart: z
      .array(
        z.object({
          packageId: z.uuid(),
          choiceId: z.uuid().nullable(),
          quantity: z.number().int().min(1).max(10_000),
        }),
      )
      .min(1, "Your cart is empty")
      .max(100),
    slotId: z.uuid("Choose a time"),
    fulfilment: z.enum(FULFILMENT_METHODS),
    delivery: z
      .object({
        addressLine1: trimmed(200),
        suburb: trimmed(100),
        postcode: trimmed(10),
        instructions: optionalText(MAX_TEXT),
      })
      .nullable(),
    contact: z.object({
      name: trimmed(200).min(1, "Tell us your name"),
      email: z.email("Enter an email address we can send the confirmation to"),
      phone: trimmed(40).min(6, "Enter a phone number for the day"),
    }),
    notes: optionalText(MAX_TEXT),
    /** What the customer asked for. The server decides whether invoice is allowed. */
    paymentMethod: z.enum(PAYMENT_METHODS).default("card"),
    /** The business's own purchase order number, kept for an order on invoice. */
    purchaseOrderRef: optionalText(100).default(null),
    /** Recipient names per cart line, keyed by the line's entry key, one name per line of text. */
    recipients: z.record(z.string(), z.string().max(MAX_TEXT)).default({}),
  })
  .superRefine((input, ctx) => {
    if (input.fulfilment !== "delivery") return;
    const d = input.delivery;
    if (!d || d.addressLine1 === "") {
      ctx.addIssue({ code: "custom", path: ["delivery", "addressLine1"], message: "Enter the delivery address" });
    }
    if (!d || d.suburb === "") {
      ctx.addIssue({ code: "custom", path: ["delivery", "suburb"], message: "Choose the delivery suburb" });
    }
    if (!d || !/^\d{4}$/.test(d.postcode)) {
      ctx.addIssue({ code: "custom", path: ["delivery", "postcode"], message: "Enter a four-digit postcode" });
    }
  });

export type CheckoutInput = z.infer<typeof CheckoutInput>;

/**
 * The cafe's own spelling of a suburb it delivers to, or null when it does not
 * deliver there. Matching ignores case and stray spaces, because people type
 * "dandenong  south" as often as "Dandenong South".
 */
export function matchDeliverySuburb(suburb: string, deliverySuburbs: string[]): string | null {
  const norm = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
  const wanted = norm(suburb);
  if (wanted === "") return null;
  return deliverySuburbs.find((s) => norm(s) === wanted) ?? null;
}

/** One name per line of text, blanks dropped. */
export function parseRecipientNames(text: string | undefined): string[] {
  if (!text) return [];
  return text
    .split(/\r?\n/)
    .map((n) => n.trim().slice(0, 100))
    .filter((n) => n !== "");
}

export type OrderItemRow = {
  packageId: string;
  nameSnapshot: string;
  modeSnapshot: PricingMode;
  choiceSnapshot: string | null;
  unitPriceCents: number;
  quantity: number;
  serves: number;
  lineTotalCents: number;
  recipientName: string | null;
  sortOrder: number;
};

/**
 * Turns priced Cart lines into Catering Order item rows, snapshotting name,
 * mode, Choice and unit price.
 *
 * A Recipient is a name on one box, so a line that names Recipients is split:
 * one row of quantity 1 for each name, and a row for whatever is left unnamed.
 * Names beyond the line's quantity are ignored rather than inventing boxes.
 * Splitting never changes the order's totals.
 */
export function orderItemRows(
  lines: ResolvedLine[],
  recipientsByKey: Record<string, string[]>,
): OrderItemRow[] {
  const rows: OrderItemRow[] = [];

  for (const line of lines) {
    const names = (recipientsByKey[line.key] ?? []).slice(0, line.quantity);
    const base = {
      packageId: line.packageId,
      nameSnapshot: line.name,
      modeSnapshot: line.mode,
      choiceSnapshot: line.choiceName,
      unitPriceCents: line.unitPriceCents,
    };
    const row = (quantity: number, recipientName: string | null): OrderItemRow => {
      const part = { ...line, quantity };
      return {
        ...base,
        quantity,
        serves: lineServes(part),
        lineTotalCents: lineTotalCents(part),
        recipientName,
        sortOrder: rows.length,
      };
    };

    for (const name of names) rows.push(row(1, name));
    const rest = line.quantity - names.length;
    if (rest > 0) rows.push(row(rest, null));
  }
  return rows;
}

/**
 * The short code an order is known by on the phone, e.g. "MS-1001".
 *
 * The prefix is the cafe's own if its branding sets `orderPrefix`, otherwise
 * the initials of its slug, so nothing about one cafe is written into code.
 */
export function orderReferencePrefix(cafe: {
  slug: string;
  branding: Record<string, string>;
}): string {
  const own = cafe.branding.orderPrefix?.trim().toUpperCase();
  if (own && /^[A-Z0-9]{1,6}$/.test(own)) return own;
  const initials = cafe.slug
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase())
    .join("")
    .slice(0, 4);
  return initials || "CO";
}

/** Order numbers start at 1001 so the first customer is not told they are number one. */
export const FIRST_ORDER_NUMBER = 1001;

export function formatOrderReference(prefix: string, orderNumber: number): string {
  return `${prefix}-${orderNumber}`;
}

