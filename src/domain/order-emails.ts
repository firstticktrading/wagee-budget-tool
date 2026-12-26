import { formatServiceDate, formatSlotTime, quantityLabel } from "./menu-copy";
import { formatCents } from "./money";
import type { PaymentMethod } from "./orders";
import type { PricingMode } from "./pricing";

/**
 * The words of the two emails a confirmed Catering Order sends: the Order
 * Confirmation to the customer and the New Order Alert to the cafe. Pure, so
 * the copy is tested without a database or an email provider.
 */

export type EmailCafe = {
  name: string;
  email: string | null;
  phone: string | null;
  addressLine1: string | null;
  suburb: string | null;
};

export type EmailOrder = {
  id: string;
  reference: string;
  fulfilment: "pickup" | "delivery";
  customerName: string | null;
  customerEmail: string | null;
  customerPhone: string | null;
  deliveryAddressLine1: string | null;
  deliverySuburb: string | null;
  deliveryPostcode: string | null;
  deliveryInstructions: string | null;
  subtotalCents: number;
  deliveryFeeCents: number;
  discountCents: number;
  totalCents: number;
  gstCents: number;
  totalServes: number;
  notes: string | null;
  paymentMethod: PaymentMethod;
  purchaseOrderRef: string | null;
};

export type EmailItem = {
  nameSnapshot: string;
  modeSnapshot: PricingMode;
  choiceSnapshot: string | null;
  quantity: number;
  lineTotalCents: number;
  recipientName: string | null;
  dietaryNote: string | null;
};

export type EmailSlot = { serviceDate: string; startTime: string; endTime: string };

export type OrderEmailInput = {
  cafe: EmailCafe;
  order: EmailOrder;
  items: EmailItem[];
  slot: EmailSlot;
  /** The Account the order belongs to, if any. */
  businessName: string | null;
  /** The site's own address, for links. No trailing slash. */
  baseUrl: string;
};

export type RenderedEmail = { subject: string; text: string; html: string };

/** The Order Confirmation: what the customer bought, when and where. */
export function orderConfirmationEmail(input: OrderEmailInput): RenderedEmail {
  const { cafe, order } = input;
  const call = cafe.phone ? `call ${cafe.name} on ${cafe.phone}` : `contact ${cafe.name}`;
  const link = `${input.baseUrl}/orders/${order.id}`;
  const greeting = order.customerName ? `Thanks, ${order.customerName}.` : "Thanks for your order.";
  const intro =
    order.paymentMethod === "invoice"
      ? `Your catering order ${order.reference} is confirmed. It will go on ${input.businessName ?? "your business"}'s invoice, so there is nothing to pay now.`
      : `Your catering order ${order.reference} is confirmed and paid for by card.`;
  const help = `Quote ${order.reference} if you need to change anything: ${call}.`;

  const text = [
    greeting,
    intro,
    "",
    whenAndWhere(input),
    "",
    ...itemLines(input.items),
    "",
    ...totalLines(order),
    ...poLines(order),
    ...(order.notes ? ["", `Your notes: ${order.notes}`] : []),
    "",
    help,
    `See your order online: ${link}`,
  ].join("\n");

  const html = page(
    cafe.name,
    [
      `<p>${esc(greeting)}</p>`,
      `<p>${esc(intro)}</p>`,
      `<p style="background:#f5f5f5;padding:12px;border-radius:8px"><strong>${esc(whenLine(input))}</strong><br>${esc(whereLine(input))}</p>`,
      itemTable(input.items),
      totalTable(order),
      ...poLines(order).map((line) => `<p>${esc(line)}</p>`),
      order.notes ? `<p>Your notes: ${esc(order.notes)}</p>` : "",
      `<p>${esc(help)}</p>`,
      `<p><a href="${esc(link)}">See your order online</a></p>`,
    ].join("\n"),
  );

  return { subject: `Your catering order ${order.reference} is confirmed`, text, html };
}

/** The New Order Alert: tells the cafe a confirmed Catering Order has come in. */
export function newOrderAlertEmail(input: OrderEmailInput): RenderedEmail {
  const { order } = input;
  const link = `${input.baseUrl}/admin/orders/${order.id}`;
  const who = [input.businessName, order.customerName, order.customerEmail, order.customerPhone].filter(Boolean).join(" · ");
  const how = order.paymentMethod === "invoice" ? "to go on invoice" : "paid by card";
  const intro = `New catering order ${order.reference}, ${how}: ${formatCents(order.totalCents)}.`;

  const text = [
    intro,
    "",
    whenAndWhere(input),
    ...(order.deliveryInstructions ? [`Delivery instructions: ${order.deliveryInstructions}`] : []),
    `Customer: ${who || "not given"}`,
    "",
    ...itemLines(input.items),
    "",
    ...totalLines(order),
    ...poLines(order),
    ...(order.notes ? ["", `Customer's notes: ${order.notes}`] : []),
    "",
    `Open it in the admin: ${link}`,
  ].join("\n");

  const html = page(
    input.cafe.name,
    [
      `<p><strong>${esc(intro)}</strong></p>`,
      `<p style="background:#f5f5f5;padding:12px;border-radius:8px"><strong>${esc(whenLine(input))}</strong><br>${esc(whereLine(input))}${
        order.deliveryInstructions ? `<br>Delivery instructions: ${esc(order.deliveryInstructions)}` : ""
      }</p>`,
      `<p>Customer: ${esc(who || "not given")}</p>`,
      itemTable(input.items),
      totalTable(order),
      ...poLines(order).map((line) => `<p>${esc(line)}</p>`),
      order.notes ? `<p>Customer's notes: ${esc(order.notes)}</p>` : "",
      `<p><a href="${esc(link)}">Open it in the admin</a></p>`,
    ].join("\n"),
  );

  const serviceDay = formatServiceDate(input.slot.serviceDate);
  return { subject: `New catering order ${order.reference} for ${serviceDay}`, text, html };
}

// ---------------------------------------------------------------------------

function poLines(order: EmailOrder) {
  return order.purchaseOrderRef ? [`Purchase order: ${order.purchaseOrderRef}`] : [];
}

function whenLine({ order, slot }: OrderEmailInput) {
  const how = order.fulfilment === "pickup" ? "Pickup" : "Delivery";
  return `${how} ${formatServiceDate(slot.serviceDate)}, ${formatSlotTime(slot.startTime, slot.endTime)}`;
}

function whereLine({ order, cafe }: OrderEmailInput) {
  const parts =
    order.fulfilment === "pickup"
      ? [cafe.name, cafe.addressLine1, cafe.suburb]
      : [order.deliveryAddressLine1, order.deliverySuburb, order.deliveryPostcode];
  return parts.filter(Boolean).join(", ");
}

function whenAndWhere(input: OrderEmailInput) {
  const where = whereLine(input);
  return where ? `${whenLine(input)}\n${where}` : whenLine(input);
}

function itemDetail(item: EmailItem) {
  return [
    quantityLabel(item.modeSnapshot, item.quantity),
    item.choiceSnapshot,
    item.recipientName ? `for ${item.recipientName}` : null,
    item.dietaryNote,
  ]
    .filter(Boolean)
    .join(" · ");
}

function itemLines(items: EmailItem[]) {
  return items.map((i) => `${i.nameSnapshot} (${itemDetail(i)})  ${formatCents(i.lineTotalCents)}`);
}

function totals(order: EmailOrder): [string, string][] {
  const rows: [string, string][] = [["Subtotal", formatCents(order.subtotalCents)]];
  if (order.discountCents > 0) rows.push(["Discount", `-${formatCents(order.discountCents)}`]);
  if (order.fulfilment === "delivery") {
    rows.push(["Delivery", order.deliveryFeeCents === 0 ? "Free" : formatCents(order.deliveryFeeCents)]);
  }
  rows.push(["Total", formatCents(order.totalCents)]);
  rows.push(["Includes GST", formatCents(order.gstCents)]);
  if (order.totalServes > 0) rows.push(["Feeds", `about ${order.totalServes}`]);
  return rows;
}

function totalLines(order: EmailOrder) {
  return totals(order).map(([label, value]) => `${label}: ${value}`);
}

const cell = "padding:6px 0;border-bottom:1px solid #e5e5e5;vertical-align:top";

function itemTable(items: EmailItem[]) {
  const rows = items
    .map(
      (i) =>
        `<tr><td style="${cell}"><strong>${esc(i.nameSnapshot)}</strong><br><span style="color:#525252">${esc(itemDetail(i))}</span></td><td style="${cell};text-align:right;white-space:nowrap">${esc(formatCents(i.lineTotalCents))}</td></tr>`,
    )
    .join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse">${rows}</table>`;
}

function totalTable(order: EmailOrder) {
  const rows = totals(order)
    .map(([label, value]) => {
      const weight = label === "Total" ? "font-weight:bold;" : "";
      return `<tr><td style="${weight}padding:2px 0">${esc(label)}</td><td style="${weight}padding:2px 0;text-align:right">${esc(value)}</td></tr>`;
    })
    .join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:12px">${rows}</table>`;
}

/** The plain frame every email shares. `body` is HTML already escaped. */
export function page(cafeName: string, body: string) {
  return `<!DOCTYPE html><html><body style="margin:0;padding:24px;background:#ffffff;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#171717"><div style="max-width:560px;margin:0 auto"><p style="font-size:13px;color:#737373;margin:0 0 16px">${esc(cafeName)}</p>${body}</div></body></html>`;
}

export function esc(value: string) {
  return value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}
