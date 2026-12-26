import { addDays, type IsoDate, localDateString, zonedWallTimeToUtc } from "./lead-time";
import { quantityLabel } from "./menu-copy";
import { formatCents } from "./money";
import { esc, page, type RenderedEmail } from "./order-emails";
import type { PricingMode } from "./pricing";

/**
 * Rules and words for Invoices: what a line says, when one falls due, what must
 * be filled in before one is issued, and the email that carries it. Nothing here
 * touches the database.
 */

/** "overdue" is never stored: it is an issued Invoice past its due date. See invoiceState. */
export const INVOICE_STATUSES = ["draft", "issued", "paid", "overdue", "void"] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

export const INVOICE_STATUS_LABELS: Record<InvoiceStatus, string> = {
  draft: "Not sent yet",
  issued: "Waiting for payment",
  paid: "Paid",
  overdue: "Overdue",
  void: "Void",
};

/** The status to show: an issued Invoice becomes overdue once its due date has passed. */
export function invoiceState(
  invoice: { status: InvoiceStatus; dueAt: Date | null },
  now: Date,
): InvoiceStatus {
  return invoice.status === "issued" && invoice.dueAt && invoice.dueAt < now ? "overdue" : invoice.status;
}

/** Who an Invoice is from, who it is to, and how to pay it. */
export type InvoiceParties = {
  from: { name: string; abn: string | null; address: string | null; email: string | null; phone: string | null };
  to: { businessName: string; abn: string | null; contactName: string | null; address: string | null };
  paymentDetails: string | null;
};

/** Everything printed on an Invoice. */
export type InvoiceDocument = {
  reference: string;
  /** Null while it is a draft. */
  issuedOn: IsoDate | null;
  dueOn: IsoDate | null;
  parties: InvoiceParties;
  lines: { description: string; amountCents: number }[];
  subtotalCents: number;
  gstCents: number;
  totalCents: number;
};

/** What the cafe must fill in under Settings first, or null when it is ready. */
export function missingToIssue(parties: InvoiceParties): string | null {
  const missing = [
    parties.from.abn ? null : "your ABN",
    parties.paymentDetails ? null : "how to pay",
  ].filter(Boolean);
  return missing.length ? `Add ${missing.join(" and ")} in Settings before you send an invoice.` : null;
}

/** Due at the end of the last day of the terms, where the cafe is. */
export function invoiceDueAt(issuedAt: Date, termsDays: number, timeZone: string): Date {
  return zonedWallTimeToUtc(addDays(localDateString(issuedAt, timeZone), termsDays), "23:59:59", timeZone);
}

/** "28 December 2026". */
export function formatInvoiceDate(date: IsoDate): string {
  return new Intl.DateTimeFormat("en-AU", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T12:00:00Z`));
}

/**
 * What a Catering Order's line says: its Reference and day, then the food and
 * how much of it, which a tax invoice has to show. An order that names
 * Recipients is stored as many rows of one, so the same food is added up again.
 */
export function orderLineDescription(
  order: {
    reference: string;
    serviceDate: IsoDate;
    purchaseOrderRef: string | null;
    deliveryFeeCents: number;
    discountCents: number;
  },
  items: { nameSnapshot: string; choiceSnapshot: string | null; modeSnapshot: PricingMode; quantity: number }[],
): string {
  const food = new Map<string, { name: string; mode: PricingMode; quantity: number }>();
  for (const i of items) {
    const name = [i.nameSnapshot, i.choiceSnapshot].filter(Boolean).join(", ");
    const key = `${i.modeSnapshot}:${name}`;
    const seen = food.get(key);
    if (seen) seen.quantity += i.quantity;
    else food.set(key, { name, mode: i.modeSnapshot, quantity: i.quantity });
  }
  return [
    `Catering order ${order.reference}, ${formatInvoiceDate(order.serviceDate)}`,
    ...(order.purchaseOrderRef ? [`Purchase order: ${order.purchaseOrderRef}`] : []),
    ...[...food.values()].map((f) => `${f.name} (${quantityLabel(f.mode, f.quantity)})`),
    ...(order.deliveryFeeCents > 0 ? [`Delivery ${formatCents(order.deliveryFeeCents)}`] : []),
    ...(order.discountCents > 0 ? [`Discount -${formatCents(order.discountCents)}`] : []),
  ].join("\n");
}

/** The email an Invoice is attached to. */
export function invoiceEmail(doc: InvoiceDocument): RenderedEmail {
  const { from, to } = doc.parties;
  const due = doc.dueOn ? formatInvoiceDate(doc.dueOn) : null;
  const total = formatCents(doc.totalCents);
  const greeting = to.contactName ? `Hi ${to.contactName},` : "Hello,";
  const intro = `Invoice ${doc.reference} for ${to.businessName} is attached. The total is ${total} including GST${due ? `, due by ${due}` : ""}.`;
  const pay = (doc.parties.paymentDetails ?? "").split(/\r?\n/);
  const quote = `Please quote ${doc.reference} when you pay.`;
  const contact = [from.phone, from.email].filter(Boolean).join(" or ");
  const help = contact ? `Any questions? Contact ${from.name}: ${contact}.` : "";

  return {
    subject: `Invoice ${doc.reference} from ${from.name}, ${total}${due ? ` due ${due}` : ""}`,
    text: [greeting, "", intro, "", "How to pay:", ...pay, quote, ...(help ? ["", help] : [])].join("\n"),
    html: page(
      from.name,
      [
        `<p>${esc(greeting)}</p>`,
        `<p>${esc(intro)}</p>`,
        `<p style="background:#f5f5f5;padding:12px;border-radius:8px"><strong>How to pay</strong><br>${pay.map(esc).join("<br>")}<br>${esc(quote)}</p>`,
        help ? `<p>${esc(help)}</p>` : "",
      ].join("\n"),
    ),
  };
}
