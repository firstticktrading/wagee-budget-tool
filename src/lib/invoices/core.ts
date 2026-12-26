import { and, asc, desc, eq, inArray, lt, lte, ne, notExists, notInArray, sql } from "drizzle-orm";
import {
  accountCharges,
  accounts,
  cafes,
  cateringOrderItems,
  cateringOrders,
  invoiceLines,
  invoices,
  orderers,
  slots,
} from "@/db/schema";
import {
  type InvoiceDocument,
  type InvoiceParties,
  formatInvoiceDate,
  invoiceDueAt,
  invoiceEmail,
  missingToIssue,
  orderLineDescription,
} from "@/domain/invoices";
import { addDays, type IsoDate, localDateString, zonedWallTimeToUtc } from "@/domain/lead-time";
import type { AuthDb } from "@/lib/auth/core";
import type { Mailer } from "@/lib/email";
import { renderInvoicePdf } from "./pdf";

/**
 * Invoices, free of Next.js so they can be tested against a real Postgres.
 *
 * An Invoice is made as a draft, checked by staff, then issued. Everything here
 * is scoped by the cafe of the signed-in staff member, never by the form.
 */

export type InvoicesDb = AuthDb;
type Tx = Parameters<Parameters<InvoicesDb["transaction"]>[0]>[0];
type Reader = Pick<InvoicesDb, "select">;

export type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

const NOT_FOUND = "That invoice wasn't found.";
const FIRST_INVOICE_NUMBER = 1001;

// ---------------------------------------------------------------------------
// What is waiting to be billed
// ---------------------------------------------------------------------------

/**
 * Catering Orders on invoice for food due on or before `upTo` and not on an
 * Invoice yet. The day is the Slot's, not the day it was ordered: a business is
 * billed for food it has had. Anything missed earlier is still picked up.
 */
function unbilledOrders(db: Reader, cafeId: string, upTo: IsoDate) {
  return and(
    eq(cateringOrders.cafeId, cafeId),
    eq(cateringOrders.paymentMethod, "invoice"),
    ne(cateringOrders.paymentStatus, "paid"),
    notInArray(cateringOrders.status, ["draft", "cancelled"]),
    lte(slots.serviceDate, upTo),
    notExists(
      db.select({ id: invoiceLines.id }).from(invoiceLines).where(eq(invoiceLines.cateringOrderId, cateringOrders.id)),
    ),
  );
}

function unbilledCharges(db: Reader, cafeId: string, upTo: IsoDate, timeZone: string) {
  return and(
    eq(accountCharges.cafeId, cafeId),
    lt(accountCharges.occurredAt, zonedWallTimeToUtc(addDays(upTo, 1), "00:00:00", timeZone)),
    notExists(
      db.select({ id: invoiceLines.id }).from(invoiceLines).where(eq(invoiceLines.accountChargeId, accountCharges.id)),
    ),
  );
}

/** Each Account with something to bill up to a day, and how much. */
export async function accountsToInvoice(db: InvoicesDb, cafeId: string, upTo: IsoDate, timeZone: string) {
  const [orders, charges] = await Promise.all([
    db
      .select({
        accountId: accounts.id,
        businessName: accounts.businessName,
        count: sql<number>`count(*)::int`,
        cents: sql<number>`sum(${cateringOrders.totalCents})::int`,
      })
      .from(cateringOrders)
      .innerJoin(slots, eq(slots.id, cateringOrders.slotId))
      .innerJoin(accounts, eq(accounts.id, cateringOrders.accountId))
      .where(unbilledOrders(db, cafeId, upTo))
      .groupBy(accounts.id),
    db
      .select({
        accountId: accounts.id,
        businessName: accounts.businessName,
        count: sql<number>`count(*)::int`,
        cents: sql<number>`sum(${accountCharges.amountCents})::int`,
      })
      .from(accountCharges)
      .innerJoin(accounts, eq(accounts.id, accountCharges.accountId))
      .where(unbilledCharges(db, cafeId, upTo, timeZone))
      .groupBy(accounts.id),
  ]);

  const byAccount = new Map<string, { accountId: string; businessName: string; count: number; cents: number }>();
  for (const row of [...orders, ...charges]) {
    const seen = byAccount.get(row.accountId);
    if (seen) {
      seen.count += row.count;
      seen.cents += row.cents;
    } else byAccount.set(row.accountId, { ...row });
  }
  return [...byAccount.values()].sort((a, b) => a.businessName.localeCompare(b.businessName));
}

// ---------------------------------------------------------------------------
// Making one
// ---------------------------------------------------------------------------

/**
 * Makes a draft Invoice of everything unbilled for one Account up to a day.
 *
 * The Account row is locked first, so pressing the button twice makes one
 * Invoice: the second press waits, then finds nothing left to bill. The orders
 * are locked too, so one cannot be cancelled while it is being billed. The
 * unique indexes on invoice_lines are the last word on billing once.
 */
export async function createInvoice(
  db: InvoicesDb,
  cafeId: string,
  accountId: string,
  upTo: IsoDate,
  now: Date = new Date(),
): Promise<Result<{ invoiceId: string }>> {
  return db.transaction(async (tx) => {
    const [cafe] = await tx.select({ timezone: cafes.timezone }).from(cafes).where(eq(cafes.id, cafeId)).limit(1);
    if (!cafe) return { ok: false, error: "No such cafe." };
    if (upTo > localDateString(now, cafe.timezone)) {
      return { ok: false, error: "Choose today or an earlier day. Food still to come goes on a later invoice." };
    }
    const [account] = await tx
      .select({ id: accounts.id })
      .from(accounts)
      .where(and(eq(accounts.id, accountId), eq(accounts.cafeId, cafeId)))
      .for("no key update");
    if (!account) return { ok: false, error: "No such Account" };

    const orders = await tx
      .select({ order: cateringOrders, serviceDate: slots.serviceDate })
      .from(cateringOrders)
      .innerJoin(slots, eq(slots.id, cateringOrders.slotId))
      .where(and(eq(cateringOrders.accountId, accountId), unbilledOrders(tx, cafeId, upTo)))
      .orderBy(asc(slots.serviceDate), asc(cateringOrders.reference))
      .for("update", { of: cateringOrders });
    const charges = await tx
      .select({ charge: accountCharges, ordererName: orderers.name })
      .from(accountCharges)
      .leftJoin(orderers, eq(orderers.id, accountCharges.ordererId))
      .where(and(eq(accountCharges.accountId, accountId), unbilledCharges(tx, cafeId, upTo, cafe.timezone)))
      .orderBy(asc(accountCharges.occurredAt));
    if (orders.length + charges.length === 0) {
      return { ok: false, error: "There's nothing left to invoice up to that day." };
    }

    const items = orders.length
      ? await tx
          .select()
          .from(cateringOrderItems)
          .where(inArray(cateringOrderItems.orderId, orders.map((o) => o.order.id)))
          .orderBy(asc(cateringOrderItems.sortOrder))
      : [];

    const lines = [
      ...orders.map(({ order, serviceDate }) => ({
        date: serviceDate,
        occurredAt: zonedWallTimeToUtc(serviceDate, "12:00:00", cafe.timezone),
        description: orderLineDescription(
          { ...order, serviceDate },
          items.filter((i) => i.orderId === order.id),
        ),
        amountCents: order.totalCents,
        gstCents: order.gstCents,
        cateringOrderId: order.id,
      })),
      ...charges.map(({ charge, ordererName }) => {
        const date = localDateString(charge.occurredAt, cafe.timezone);
        return {
          date,
          occurredAt: charge.occurredAt,
          description: `Bought at the counter, ${formatInvoiceDate(date)}${ordererName ? `, by ${ordererName}` : ""}`,
          amountCents: charge.amountCents,
          gstCents: charge.gstCents,
          accountChargeId: charge.id,
        };
      }),
    ].sort((a, b) => a.date.localeCompare(b.date));

    const totalCents = lines.reduce((sum, l) => sum + l.amountCents, 0);
    const gstCents = lines.reduce((sum, l) => sum + l.gstCents, 0);

    const [invoice] = await tx
      .insert(invoices)
      .values({
        cafeId,
        accountId,
        reference: await nextInvoiceReference(tx, cafeId),
        periodStart: lines[0].date,
        periodEnd: upTo,
        subtotalCents: totalCents - gstCents,
        gstCents,
        totalCents,
        createdAt: now,
      })
      .returning({ id: invoices.id });
    await tx.insert(invoiceLines).values(
      lines.map(({ date: _date, ...line }, sortOrder) => ({ ...line, cafeId, invoiceId: invoice.id, sortOrder })),
    );
    return { ok: true, invoiceId: invoice.id };
  });
}

/** Counts up per cafe. The advisory lock makes the read-then-write safe. */
async function nextInvoiceReference(tx: Tx, cafeId: string): Promise<string> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"invoice_reference:" + cafeId}))`);
  const [row] = await tx
    .select({ last: sql<number | null>`max(substring(${invoices.reference} from '-([0-9]+)$')::int)` })
    .from(invoices)
    .where(eq(invoices.cafeId, cafeId));
  return `INV-${Math.max(FIRST_INVOICE_NUMBER, (row?.last ?? 0) + 1)}`;
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

export async function listInvoices(db: InvoicesDb, cafeId: string) {
  return db
    .select({ invoice: invoices, businessName: accounts.businessName })
    .from(invoices)
    .innerJoin(accounts, eq(accounts.id, invoices.accountId))
    .where(eq(invoices.cafeId, cafeId))
    .orderBy(desc(invoices.createdAt))
    .limit(200);
}

/** What a business sees of its own: Invoices that were sent, never a draft or a void one. */
export async function listAccountInvoices(db: InvoicesDb, accountId: string) {
  return db
    .select()
    .from(invoices)
    .where(and(eq(invoices.accountId, accountId), inArray(invoices.status, ["issued", "paid"])))
    .orderBy(desc(invoices.issuedAt));
}

const address = (parts: (string | null)[]) => parts.filter(Boolean).join(", ") || null;

/** One Invoice with everything printed on it, or null. */
export async function getInvoice(db: Reader, cafeId: string, invoiceId: string) {
  const [row] = await db
    .select({ invoice: invoices, account: accounts, cafe: cafes })
    .from(invoices)
    .innerJoin(accounts, eq(accounts.id, invoices.accountId))
    .innerJoin(cafes, eq(cafes.id, invoices.cafeId))
    .where(and(eq(invoices.id, invoiceId), eq(invoices.cafeId, cafeId)))
    .limit(1);
  if (!row) return null;
  const { invoice, account, cafe } = row;
  const lines = await db
    .select()
    .from(invoiceLines)
    .where(eq(invoiceLines.invoiceId, invoiceId))
    .orderBy(asc(invoiceLines.sortOrder));

  // A draft follows Settings; once issued it keeps what it was sent with.
  const parties: InvoiceParties = invoice.parties ?? {
    from: {
      name: cafe.name,
      abn: cafe.abn,
      address: address([cafe.addressLine1, cafe.suburb, cafe.state, cafe.postcode]),
      email: cafe.email,
      phone: cafe.phone,
    },
    to: {
      businessName: account.businessName,
      abn: account.abn,
      contactName: account.contactName,
      address: address([account.addressLine1, account.addressLine2, account.suburb, account.state, account.postcode]),
    },
    paymentDetails: cafe.invoicePaymentDetails,
  };
  const document: InvoiceDocument = {
    reference: invoice.reference,
    issuedOn: invoice.issuedAt && localDateString(invoice.issuedAt, cafe.timezone),
    dueOn: invoice.dueAt && localDateString(invoice.dueAt, cafe.timezone),
    parties,
    lines: lines.map((l) => ({ description: l.description, amountCents: l.amountCents })),
    subtotalCents: invoice.subtotalCents,
    gstCents: invoice.gstCents,
    totalCents: invoice.totalCents,
  };
  return { invoice, account, lines, document, timeZone: cafe.timezone };
}

// ---------------------------------------------------------------------------
// Sending, paying, undoing
// ---------------------------------------------------------------------------

/** The Invoice row, locked for the rest of the transaction. */
async function lockInvoice(tx: Tx, cafeId: string, invoiceId: string) {
  const [invoice] = await tx
    .select()
    .from(invoices)
    .where(and(eq(invoices.id, invoiceId), eq(invoices.cafeId, cafeId)))
    .for("update");
  return invoice ?? null;
}

/**
 * Issues a draft: dates it, sets when it is due, and fixes who it is from and
 * to. Does not send it. Issuing one already issued changes nothing.
 */
export async function issueInvoice(
  db: InvoicesDb,
  cafeId: string,
  invoiceId: string,
  now: Date = new Date(),
): Promise<Result> {
  return db.transaction(async (tx) => {
    const locked = await lockInvoice(tx, cafeId, invoiceId);
    if (!locked) return { ok: false, error: NOT_FOUND };
    if (locked.status === "issued") return { ok: true };
    if (locked.status !== "draft") return { ok: false, error: `This invoice is already ${locked.status}.` };

    const found = await getInvoice(tx, cafeId, invoiceId);
    if (!found) return { ok: false, error: NOT_FOUND };
    const missing = missingToIssue(found.document.parties);
    if (missing) return { ok: false, error: missing };

    await tx
      .update(invoices)
      .set({
        status: "issued",
        issuedAt: now,
        dueAt: invoiceDueAt(now, found.account.paymentTermsDays, found.timeZone),
        parties: found.document.parties,
      })
      .where(eq(invoices.id, invoiceId));
    return { ok: true };
  });
}

/**
 * Emails an Invoice to the business with its PDF attached, issuing it first if
 * it is a draft. Can be repeated, to send it again. If the email fails the
 * Invoice stays issued and says it was not emailed, so staff can retry or send
 * the PDF themselves.
 */
export async function emailInvoice(
  db: InvoicesDb,
  mailer: Mailer,
  cafeId: string,
  invoiceId: string,
  now: Date = new Date(),
): Promise<Result<{ to: string }>> {
  const before = await getInvoice(db, cafeId, invoiceId);
  if (!before) return { ok: false, error: NOT_FOUND };
  const to = before.account.contactEmail;
  if (!to) return { ok: false, error: "This business has no email address. Download the PDF and send it yourself." };

  const issued = await issueInvoice(db, cafeId, invoiceId, now);
  if (!issued.ok) return issued;
  const found = await getInvoice(db, cafeId, invoiceId);
  if (!found) return { ok: false, error: NOT_FOUND };

  try {
    const pdf = await renderInvoicePdf(found.document);
    await mailer.send({
      to,
      ...invoiceEmail(found.document),
      attachments: [{ filename: `${found.invoice.reference}.pdf`, content: Buffer.from(pdf) }],
    });
  } catch (err) {
    console.error(`[email] Could not send invoice ${found.invoice.reference}.`, err);
    return {
      ok: false,
      error: "The email didn't go. The invoice is saved, so try again, or download the PDF and send it yourself.",
    };
  }
  await db.update(invoices).set({ emailedAt: now }).where(eq(invoices.id, invoiceId));
  return { ok: true, to };
}

/**
 * Records that the business has paid, or takes that back after a mis-tap. The
 * orders on it follow, which is what frees up the Account's credit limit.
 */
export async function setInvoicePaid(
  db: InvoicesDb,
  cafeId: string,
  invoiceId: string,
  paid: boolean,
  now: Date = new Date(),
): Promise<Result> {
  return db.transaction(async (tx) => {
    const invoice = await lockInvoice(tx, cafeId, invoiceId);
    if (!invoice) return { ok: false, error: NOT_FOUND };
    if (invoice.status !== (paid ? "issued" : "paid")) {
      return { ok: false, error: "This invoice has changed. Reload to see the latest." };
    }
    await tx
      .update(invoices)
      .set({ status: paid ? "paid" : "issued", paidAt: paid ? now : null })
      .where(eq(invoices.id, invoiceId));
    await tx
      .update(cateringOrders)
      .set({ paymentStatus: paid ? "paid" : "unpaid", updatedAt: now })
      .where(
        inArray(
          cateringOrders.id,
          tx
            .select({ id: sql<string>`${invoiceLines.cateringOrderId}` })
            .from(invoiceLines)
            .where(and(eq(invoiceLines.invoiceId, invoiceId), sql`${invoiceLines.cateringOrderId} is not null`)),
        ),
      );
    return { ok: true };
  });
}

/**
 * Takes back an Invoice that is wrong, so what was on it can be billed again. A
 * draft nobody has seen is deleted. One that was issued is kept, marked void,
 * because the business may hold a copy of it.
 */
export async function withdrawInvoice(
  db: InvoicesDb,
  cafeId: string,
  invoiceId: string,
): Promise<Result<{ deleted: boolean }>> {
  return db.transaction(async (tx) => {
    const invoice = await lockInvoice(tx, cafeId, invoiceId);
    if (!invoice) return { ok: false, error: NOT_FOUND };
    if (invoice.status === "draft") {
      await tx.delete(invoices).where(eq(invoices.id, invoiceId));
      return { ok: true, deleted: true };
    }
    if (invoice.status !== "issued") {
      return { ok: false, error: `This invoice is ${invoice.status}, so it can't be voided.` };
    }
    await tx.update(invoices).set({ status: "void" }).where(eq(invoices.id, invoiceId));
    await tx
      .update(invoiceLines)
      .set({ cateringOrderId: null, accountChargeId: null })
      .where(eq(invoiceLines.invoiceId, invoiceId));
    return { ok: true, deleted: false };
  });
}
